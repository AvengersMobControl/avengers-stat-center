'use strict';
// Guards for the standing event publisher (api/discord/publish-event.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { tokenOkay, validPost, mentions, allowedClans, postKeys, sourceDigest, authFor, filesOf, rowInClan } = require('../api/discord/publish-event.js')._test;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

const good = { kind: 'piggy', eventId: 'piggy|2026-10-23', clan: 'AVENGERS', file: 'AVENGERS_Big_Pig_October_23_2026.png',
  sha256: 'a'.repeat(64), size: 10, body: '@everyone hi', approved: true, template: 't' };

const goodKraken = { kind: 'kraken', eventId: 'kraken|nov', clan: 'AVENGERS', file: 'AVENGERS_Kraken_November_15_2026.png',
  sha256: 'a'.repeat(64), size: 10, body: '@everyone kraken', approved: true, template: 't' };

const goodWeekly = { kind: 'weekly', eventId: 'weekly|2026-11-02', clan: 'AVENGERS',
  file: 'AVENGERS_Weekly_Recap_November_2_2026.png', sha256: 'a'.repeat(64), size: 10,
  body: '@everyone weekly', approved: true, template: 't',
  weekRefs: { space: 'space|2026-11-06', piggy: 'piggy|2026-11-08', flashSetId: '2026-11-03-A' } };

test('token must hash to the configured digest', () => {
  const t = 'b'.repeat(64);
  assert.equal(tokenOkay(t, { AVENGERS_AUTO_PUBLISH_ONCE_SHA256: sha(t) }), true);
  assert.equal(tokenOkay('c'.repeat(64), { AVENGERS_AUTO_PUBLISH_ONCE_SHA256: sha(t) }), false);
  assert.equal(tokenOkay(t, {}), false);
  assert.equal(tokenOkay('short', { AVENGERS_AUTO_PUBLISH_ONCE_SHA256: sha('short') }), false);
});

test('post key, kind, file, pin, body and approval are validated', () => {
  assert.equal(validPost('piggy|piggy|2026-10-23|AVENGERS', good), good);
  assert.throws(() => validPost('piggy|piggy|2026-10-23|AV-2', good));
  assert.equal(validPost('kraken|kraken|nov|AVENGERS', goodKraken), goodKraken);
  assert.throws(() => validPost('kraken|kraken|nov|AVENGERS', { ...goodKraken, approved: false }));
  assert.throws(() => validPost('kraken|kraken|x|AVENGERS', { ...goodKraken, eventId: 'x' }));
  assert.throws(() => validPost('piggy|piggy|2026-10-23|AVENGERS', { ...good, file: '../x.png' }));
  assert.throws(() => validPost('piggy|piggy|2026-10-23|AVENGERS', { ...good, body: 'x'.repeat(2001) }));
  assert.throws(() => validPost('piggy|piggy|2026-10-23|AVENGERS', { ...good, approved: false }));
  assert.throws(() => validPost('piggy|piggy|2026-10-23|AVENGERS', undefined));
});

test('only @everyone may ping, and only when the write-up starts with it', () => {
  assert.deepEqual(mentions('@everyone go'), { parse: ['everyone'] });
  assert.deepEqual(mentions('go @everyone'), { parse: [] });
});

test('AV-2 stays off unless explicitly enabled', () => {
  assert.deepEqual([...allowedClans({})], ['AVENGERS']);
  assert.ok(allowedClans({ AVENGERS_AUTO_PUBLISH_CLANS: 'AVENGERS,AV-2' }).has('AV-2'));
});

test('token is bound to the listed post keys only', () => {
  assert.deepEqual(postKeys({ AVENGERS_AUTO_PUBLISH_POST: 'space|space|2026-11-01|AVENGERS, piggy|piggy|2026-11-01|AVENGERS' }),
    ['space|space|2026-11-01|AVENGERS', 'piggy|piggy|2026-11-01|AVENGERS']);
  assert.deepEqual(postKeys({}), []);
});

test('weekly posts require space/piggy/flashSetId refs in weekRefs', () => {
  assert.equal(validPost('weekly|weekly|2026-11-02|AVENGERS', goodWeekly), goodWeekly);
  assert.throws(() => validPost('weekly|weekly|2026-11-02|AVENGERS', { ...goodWeekly, weekRefs: undefined }));
  assert.throws(() => validPost('weekly|weekly|2026-11-02|AVENGERS', { ...goodWeekly, weekRefs: { ...goodWeekly.weekRefs, space: 'space|bad' } }));
  assert.throws(() => validPost('weekly|weekly|2026-11-02|AVENGERS', { ...goodWeekly, weekRefs: { ...goodWeekly.weekRefs, flashSetId: 'nope' } }));
});

test('kraken uses its own one-time authorization tag, never the standing single-event one', () => {
  assert.notEqual(authFor('kraken'), authFor('piggy'));
  assert.notEqual(authFor('kraken'), authFor('weekly'));
  assert.match(authFor('kraken'), /onetime/);
});

test('weekly sourceDigest verifies all three constituent events against the approved ledger', () => {
  const digest = sourceDigest(goodWeekly);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.throws(() => sourceDigest({ ...goodWeekly, weekRefs: { ...goodWeekly.weekRefs, space: 'space|2099-01-01' } }),
    /Approved source event missing/);
});

test('a corrected resend\'s eventId resolves to the real approved event, without touching the live ledger', () => {
  // kraken|nov is the real, approved-source-backed site event. A corrected resend uses
  // kraken|nov-corrected (and, in future, a -vN suffix) purely so its Neon dedup key and asset
  // filename never collide with the original send's already-reserved ones -- see
  // docs/KRAKEN_DISCORD_POSTING.md. sourceDigest must resolve both back to the SAME approved-source
  // lookup and produce the identical digest, with no new entry required under the suffixed id.
  const real = sourceDigest(goodKraken);
  assert.match(real, /^[a-f0-9]{64}$/);
  assert.equal(sourceDigest({ ...goodKraken, eventId: 'kraken|nov-corrected' }), real);
  assert.equal(sourceDigest({ ...goodKraken, eventId: 'kraken|nov-v2' }), real);
  // A bogus suffix, or a genuinely unknown base id, still fails closed.
  assert.throws(() => sourceDigest({ ...goodKraken, eventId: 'kraken|nov-bogus' }), /Approved source event missing/);
  assert.throws(() => sourceDigest({ ...goodKraken, eventId: 'kraken|never-a-real-event-corrected' }), /Approved source event missing/);
});

test('filesOf normalizes legacy single-file posts and validates the new multi-file COMBINED shape', () => {
  assert.deepEqual(filesOf(goodKraken), [{ file: goodKraken.file, sha256: goodKraken.sha256, size: goodKraken.size, description: undefined }]);
  const multi = { ...goodKraken, clan: 'COMBINED', file: undefined, sha256: undefined, size: undefined,
    files: [
      { file: 'COMBINED_Kraken_December_20_2026.png', sha256: 'a'.repeat(64), size: 10 },
      { file: 'AVENGERS_Kraken_December_20_2026.png', sha256: 'b'.repeat(64), size: 11 },
      { file: 'AV2_Kraken_December_20_2026.png', sha256: 'c'.repeat(64), size: 12 },
    ] };
  assert.equal(filesOf(multi).length, 3);
  assert.throws(() => filesOf({ ...multi, files: [] }), /Bad files list/);
  assert.throws(() => filesOf({ ...multi, files: [{ file: '../x.png', sha256: 'a'.repeat(64), size: 1 }] }), /Bad file/);
  assert.throws(() => filesOf({ ...multi, files: [{ file: 'x.png', sha256: 'zz', size: 1 }] }), /Bad image pin/);
});

test('COMBINED is a virtual clan meaning either real clan, for row matching and validPost', () => {
  assert.equal(rowInClan({ clan: 'AVENGERS' }, 'COMBINED'), true);
  assert.equal(rowInClan({ clan: 'AV-2' }, 'COMBINED'), true);
  assert.equal(rowInClan({ clan: 'AVENGERS' }, 'AV-2'), false);
  const combinedKraken = { kind: 'kraken', eventId: 'kraken|nov', clan: 'COMBINED', approved: true, template: 't',
    body: '@everyone combined kraken',
    files: [
      { file: 'COMBINED_Kraken_November_15_2026.png', sha256: 'a'.repeat(64), size: 10 },
      { file: 'AVENGERS_Kraken_November_15_2026.png', sha256: 'b'.repeat(64), size: 11 },
      { file: 'AV2_Kraken_November_15_2026.png', sha256: 'c'.repeat(64), size: 12 },
    ] };
  assert.equal(validPost('kraken|kraken|nov|COMBINED', combinedKraken), combinedKraken);
  // sourceDigest hashes the matched approved-update entries themselves (event id, revision, total
  // row count) -- the clan filter only gates "did we find any rows for this clan at all", so
  // COMBINED and a real clan for the same event legitimately produce the same digest here. What
  // actually differs is that an AV-2-only event would throw for AVENGERS but not for COMBINED.
  const digest = sourceDigest(combinedKraken);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(digest, sourceDigest(goodKraken));
});

test('COMBINED must be explicitly enabled, same as AV-2', () => {
  assert.deepEqual([...allowedClans({})], ['AVENGERS']);
  assert.ok(allowedClans({ AVENGERS_AUTO_PUBLISH_CLANS: 'COMBINED' }).has('COMBINED'));
});

test('ratings posts bind to their committed weekly snapshot', () => {
  const r = { kind: 'ratings', eventId: 'ratings|2026-11-23', clan: 'AVENGERS', file: 'AVENGERS_Player_Ratings_November_23_2026.png',
    sha256: 'a'.repeat(64), size: 10, body: '@everyone ratings', approved: true, template: 't',
    ratingsRef: { snapshot: 'data/ratings-history/ratings-2026-11-23.json', snapshotSha256: 'b'.repeat(64) } };
  assert.equal(validPost('ratings|ratings|2026-11-23|AVENGERS', r), r);
  assert.throws(() => validPost('ratings|ratings|2026-11-23|AVENGERS', { ...r, ratingsRef: undefined }));
  assert.throws(() => validPost('ratings|ratings|2026-11-23|AVENGERS', { ...r, ratingsRef: { ...r.ratingsRef, snapshot: 'data/ratings-history/ratings-2026-11-16.json' } }));
});
