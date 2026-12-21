#!/usr/bin/env python3
"""Stage one event poster + write-up for the standing publisher (api/discord/publish-event.js).

Usage:
  python3 scripts/stage-discord-post.py --kind piggy --event-id 'piggy|2026-10-23' --clan AVENGERS \
      --png reports/bigpig-2026-10-23-AVENGERS.png --body-file /path/body.txt --template bigpig-poster-v3-...

Flash Sets use --kind flash --event-id 'flash|2026-10-20-A' (the key the Oct 20 post already used).

Weekly recaps use --kind weekly --event-id 'weekly|2026-11-02' (ISO Monday) plus
--week-space-event, --week-flash-set-id and --week-piggy-event, which the publisher
verifies against those three already-approved events/sets instead of one (leader
decision 2026-11-09, see docs/DECISION_LOG.md). It has its own authorization tag,
separate from the 2026-10-26 single-event activation.

Kraken uses --kind kraken --event-id 'kraken|nov'. Kraken is explicitly NOT covered by the
2026-10-26 standing single-event activation (AGENTS.md), so every Kraken post gets its own
one-time, date-stamped authorization tag (AUTH_KRAKEN_ONETIME) instead -- each month's Kraken
send needs its own explicit leader direction, never inherited from a prior one.

COMBINED posts (leader-requested 2026-12-20, Kraken only so far): one write-up, multiple poster
images in the same Discord message, covering both clans. Pass --clan COMBINED, --png with two or
more paths (in the order they should appear as attachments) and a matching --png-clan list (same
length, each AVENGERS/AV-2/COMBINED) naming each image's own filename prefix -- the post's single
--clan is the virtual "COMBINED" value used for authorization/routing/row-matching
(api/discord/publish-event.js's rowInClan()), while each individual image still gets its own
correctly clan-labeled filename. Example:
  python3 scripts/stage-discord-post.py --kind kraken --event-id 'kraken|dec' --clan COMBINED \
      --png combined.png avengers.png av2.png --png-clan COMBINED AVENGERS AV-2 \
      --body-file body.txt --template kraken-poster-v1-20261117-draft

Copies the PNG to assets/reports/<CLAN>_<Event>_<Month>_<D>_<YYYY>.png (commit it with git add -f)
and writes data/discord-posts.json. Refuses to change an existing entry. Never posts anything.

--suffix (Kraken corrections only, added 2026-11-18): a prior Kraken Discord message can't be
edited or deleted, so fixing wrong figures means staging a distinctly-identified follow-up under
a NEW --event-id (e.g. 'kraken|nov-corrected') rather than re-using the one that's already sent
and reserved in Neon. --suffix (e.g. 'Corrected') keeps that follow-up's asset file from colliding
with the original's filename, which would otherwise be identical (same clan/kind/date) and trip
the "exists with different bytes" guard below. Must match middleware.js's allowlist suffix group.
"""
import argparse, datetime as dt, hashlib, json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'data' / 'discord-posts.json'
NAMES = {'space': 'Space_Race', 'piggy': 'Big_Pig', 'flash': 'Piggy_Flashes', 'weekly': 'Weekly_Recap', 'kraken': 'Kraken', 'ratings': 'Player_Ratings'}
AUTH_SINGLE_EVENT = 'leader-standing-auto-discord-2026-10-26'
AUTH_WEEKLY = 'leader-standing-auto-discord-weekly-2026-11-09'
# Kraken is explicitly excluded from the 2026-10-26 standing activation (AGENTS.md), so it never
# gets AUTH_SINGLE_EVENT -- each Kraken send needs its own explicit leader direction and gets its
# own date-stamped one-time tag (must match AUTH_KRAKEN_ONETIME in api/discord/publish-event.js).
AUTH_KRAKEN_ONETIME = 'leader-directed-onetime-kraken-2026-11-18'
AUTH_RATINGS = 'leader-standing-auto-discord-ratings-2026-11-19'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--kind', choices=sorted(NAMES), required=True)
    ap.add_argument('--event-id', required=True)
    ap.add_argument('--clan', choices=['AVENGERS', 'AV-2', 'COMBINED'], required=True)
    ap.add_argument('--png', required=True, nargs='+', help='One PNG path, or several for --clan COMBINED (paired with --png-clan)')
    ap.add_argument('--png-clan', nargs='+', choices=['AVENGERS', 'AV-2', 'COMBINED'],
                     help='--clan COMBINED only: one real-or-virtual clan label per --png path, same order/length, '
                          "naming each image's own filename prefix")
    ap.add_argument('--body-file', required=True)
    ap.add_argument('--template', required=True)
    ap.add_argument('--date', help='Event (or first set) date YYYY-MM-DD for the file name; default from event id')
    ap.add_argument('--suffix', default='',
                     help="Appended to the asset filename before .png (e.g. 'Corrected'), to avoid "
                          'colliding with an already-staged/sent file for the same clan/kind/date. '
                          "Must match middleware.js's allowlist suffix group (currently Corrected or vN).")
    ap.add_argument('--week-space-event', help='weekly only: this week\'s space|<date> event id')
    ap.add_argument('--week-flash-set-id', help='weekly only: this week\'s Flash Set id, e.g. 2026-11-03-A')
    ap.add_argument('--week-piggy-event', help='weekly only: this week\'s piggy|<date> event id')
    a = ap.parse_args()

    if not a.event_id.startswith(a.kind + '|'): raise SystemExit('Event id must start with kind| (Flash Sets: flash|<setId>)')
    body = Path(a.body_file).read_text(encoding='utf-8').strip()
    if not body or len(body) > 2000: raise SystemExit(f'Body must be 1-2000 characters (got {len(body)})')
    if not body.startswith('@everyone'): raise SystemExit('Leader rule: event write-ups start with @everyone')
    date = a.date or re.search(r'\d{4}-\d{2}-\d{2}', a.event_id).group(0)
    d = dt.date.fromisoformat(date)
    if a.suffix and not re.fullmatch(r'Corrected|v\d+', a.suffix):
        raise SystemExit("--suffix must be 'Corrected' or 'vN' to match middleware.js's allowlist")
    suffix = f'_{a.suffix}' if a.suffix else ''

    def make_file(png_path, clan_label):
        src = Path(png_path).read_bytes()
        if src[:8] != b'\x89PNG\r\n\x1a\n': raise SystemExit(f'Not a PNG: {png_path}')
        prefix = clan_label.replace('-', '')
        name = f'{prefix}_{NAMES[a.kind]}_{d.strftime("%B")}_{d.day}_{d.year}{suffix}.png'
        return name, src

    key = f'{a.kind}|{a.event_id}|{a.clan}'
    auth = AUTH_WEEKLY if a.kind == 'weekly' else AUTH_RATINGS if a.kind == 'ratings' else AUTH_KRAKEN_ONETIME if a.kind == 'kraken' else AUTH_SINGLE_EVENT
    description = f'{a.clan} {NAMES[a.kind].replace("_", " ")} {d.strftime("%B")} {d.day} {d.year} results'

    if a.clan == 'COMBINED':
        # One write-up, multiple poster images in the same Discord message (leader-requested
        # 2026-12-20) -- see api/discord/publish-event.js's filesOf()/rowInClan(). Each image keeps
        # its own correctly clan-labeled filename even though the post's own clan is the virtual
        # "COMBINED" value used for authorization/routing/row-matching.
        if not a.png_clan or len(a.png_clan) != len(a.png):
            raise SystemExit('--clan COMBINED requires --png-clan with one label per --png path, same order')
        if len(a.png) < 2:
            raise SystemExit('--clan COMBINED needs at least 2 images (use a single --clan AVENGERS/AV-2 post otherwise)')
        files, assets = [], []
        for png_path, clan_label in zip(a.png, a.png_clan):
            name, src = make_file(png_path, clan_label)
            files.append(dict(file=name, sha256=hashlib.sha256(src).hexdigest(), size=len(src),
                               description=f'{clan_label} {NAMES[a.kind].replace("_", " ")} {d.strftime("%B")} {d.day} {d.year} results'))
            assets.append((name, src))
        entry = dict(kind=a.kind, eventId=a.event_id, clan=a.clan, files=files, template=a.template,
                     body=body, approved=True, authorization=auth, description=description)
    else:
        if len(a.png) != 1: raise SystemExit('Only --clan COMBINED takes more than one --png')
        if a.png_clan: raise SystemExit('--png-clan only applies to --clan COMBINED')
        name, src = make_file(a.png[0], a.clan)
        assets = [(name, src)]
        entry = dict(kind=a.kind, eventId=a.event_id, clan=a.clan, file=name, sha256=hashlib.sha256(src).hexdigest(),
                     size=len(src), template=a.template, body=body, approved=True, authorization=auth,
                     description=description)

    if a.kind == 'weekly':
        if not (a.week_space_event and a.week_flash_set_id and a.week_piggy_event):
            raise SystemExit('weekly kind requires --week-space-event, --week-flash-set-id and --week-piggy-event')
        if not re.fullmatch(r'space\|\d{4}-\d{2}-\d{2}', a.week_space_event): raise SystemExit('Bad --week-space-event')
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}-[A-Za-z]', a.week_flash_set_id): raise SystemExit('Bad --week-flash-set-id')
        if not re.fullmatch(r'piggy\|\d{4}-\d{2}-\d{2}', a.week_piggy_event): raise SystemExit('Bad --week-piggy-event')
        entry['weekRefs'] = dict(space=a.week_space_event, flashSetId=a.week_flash_set_id, piggy=a.week_piggy_event)

    if a.kind == 'ratings':
        snap = ROOT / 'data' / 'ratings-history' / f'ratings-{date}.json'
        if not snap.exists(): raise SystemExit(f'ratings kind requires the committed snapshot {snap.relative_to(ROOT)} (export-ratings-poster.cjs --save-snapshot)')
        entry['ratingsRef'] = dict(snapshot=str(snap.relative_to(ROOT)), snapshotSha256=hashlib.sha256(snap.read_bytes()).hexdigest())
        entry['description'] = f'{a.clan} Player Power Ratings {d.strftime("%B")} {d.day} {d.year}'

    data = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {'schemaVersion': 1, 'posts': {}}
    old = data['posts'].get(key)
    if old and old != entry: raise SystemExit(f'{key} is already staged with different content; never re-stage a post')
    data['posts'][key] = entry
    written = []
    for name, src in assets:
        sha = hashlib.sha256(src).hexdigest()
        dest = ROOT / 'assets' / 'reports' / name
        if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest() != sha:
            raise SystemExit(f'{dest} exists with different bytes')
        dest.parent.mkdir(parents=True, exist_ok=True); dest.write_bytes(src)
        written.append(dict(file=str(dest.relative_to(ROOT)), sha256=sha, size=len(src)))
    MANIFEST.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(json.dumps(dict(key=key, files=written, bodyChars=len(body))))


if __name__ == '__main__':
    main()
