## 2026-12-04 — Guarded native release handoff (opt-in, pending first live verification)

> **2026-12-22:** the current unattended import is [CLAUDE_RESULTS_IMPORT.md](CLAUDE_RESULTS_IMPORT.md). Where this file holds unknown names for review or names ChatGPT as the runner, that file wins.

Friday/Sunday source discovery and original-image visual review remain in the existing scheduled task. Do not disable that task or alter the collection windows. The new native GitHub workflow is not a substitute for screenshot review. It is an opt-in handoff for independently reviewed, data-only, append-only recent event updates.

- For eligible reviewed result batches, use ONE PR based on the exact current main commit, with one commit on a branch named `results/auto-YYYY-MM-DD-short-label` (date is the local review day). Include only `data/approved-event-updates.json` and, if needed, append-only `data/reviewed-flash-pot-headers.json`. Commit the exact guarded apply output, with standing website-only authorization.
- Record one line `AVENGERS-REVIEW <64-hex approved-review-digest>` in the PR body for EACH appended update, in ledger order. Compute these against the exact successive accepted ledger states and proposed pot file. Do not substitute arbitrary hashes or publish new/uncertain identities automatically.
- The native workflow waits for the exact PR head's Required checks and Test staged event projection jobs; verifies the trusted owner, same repo, current main, original-bound new rows, unchanged accepted history, source-bound pot headers and recomputed review digests using trusted main code; then merges and explicitly requests the existing Pages deployment when necessary. No branch protection bypass, Discord sends, Kraken, new schedules, or changes to the collector.
- Corrections, unknown identities, score-only leader exceptions, missing original proofs, unrelated files, and stale or conflicting bases stay in the existing manual guarded path. Do not use the opt-in branch for those cases. If main moves, restage once against current main; do not open competing ledger PRs.
- **Never report publication based on merge or dispatch.** The existing Pages workflow verifies the exact public SHA, versioned ledger/projection and browser; the scheduled end-window audit independently checks the live event rows and reports any genuine missing coverage. If GitHub's connector omits workflow runs, query the direct read-only GitHub Actions REST endpoint for the exact SHA through the authorized cloud runtime rather than assuming the deployment is absent.
- Do not mark the native handoff operational until a real eligible PR has merged through this workflow and its exact public Pages release has been independently verified. Keep existing schedules in place until complete replacement coverage is demonstrated.

## 2026-11-18 — LATEST: AV-2 Flash weekly pool, four independent entries per member

AV-2 Flash is **one independent unnumbered weekly pool**, not PF1–PF4. The previous November 18 instruction to assign AV-2 Flash to numbered AVENGERS events is superseded. Use one `flash|YYYY-MM-DD|av2pool` event for each source-verified **week ending Friday** (date is a grouping label, not an invented performance timestamp). Each canonical AV-2 member may have up to **four** independent, original-byte-verified result rows in that weekly pool, keyed by a personal `poolSlot` 1–4. The same player's entries must retain their distinct lines, Stars, Sparks, Share and source hashes; repeated screenshots/scroll overlaps count once. `poolSlot` is NOT a PF round. Reject a fifth result, an unverified week, unsupported identity, or a duplicated original image proof across slots. A missing member appearance is not a zero or a no-show. Exactly-one-line Flash placeholders remain excluded for both clans. Count every accepted pool row in Flash history, PB, rating, effort, rewards and clan totals. Historical AVENGERS PF1–PF4 are untouched; monthly Kraken remains manual-only and existing collection windows unchanged.

## 2026-11-18 — AV-2 Piggy Flash must be logged

Leader confirms AV-2 Piggy Flash results are required. Scan the AV-2 mixed results channel during regular Friday/Sunday windows, retaining all eligible late final screenshots, and import verified rows under `AV-2` into existing Flash event IDs matched by supported date/Flash-set evidence. Their Sparks, Stars, lines, PBs, achievements, ratings, participation and clan totals must be included. Preserve original AVENGERS Flash rows in any revision, exclude only exactly-one-line Flash entries for either clan, and hold uncertain date/set or member identity rather than inventing data. The 2026-11-18 manual-only Kraken exception remains in force.

## 2026-11-18 — Latest leader instruction: Kraken is manual-only

Monthly Kraken results are supplied separately by the leader and are **not** a Friday or Sunday scheduled Discord channel, final-results requirement, publication hold, or watchdog failure condition. Continue to ingest AVENGERS and AV-2 Kraken only when the leader explicitly requests the manual import. Preserve `discord-ingest-config.json` Kraken channel for manual access and all historical Kraken records. Weekly Flash, Space/Piggy fallback and AV-2 results still use the existing Friday 02:00–07:30 and Sunday 16:00–18:30 Central windows.

## 2026-11-18 — Leader-approved bounded collection and publication windows

- STOP 24/7 Discord polling. Vercel source collection is now allowed only
  Friday 02:00–07:30 or Sunday 16:00–18:30 America/Chicago,
  every five minutes INSIDE those windows only. Hard CST/CDT local guard,
  no Discord/Neon access outside them, and no more scans after a verified
  website-publication stop receipt. Native cron remains source-only:
  separate existing ChatGPT jobs own player verification and website apply.
- Friday: Flash1–4 first, ALL screenshots since Monday 06:00; then
  Space screenshots since Wednesday 06:00 (all 6+ lobbies, including solos).
  If no final Space Race, use Friday Piggy instead. Always check AV-2
  late sources since last successful published/fully accounted checkpoint,
  excluding monthly Kraken. AV-2 Flash is included and must be imported.
- Sunday: Big Pig at 16:00 first, Space fallback if no final Piggy;
  inspect AV-2 late posts too. Partial AV-2 is not a blocker to separately
  verified AVENGERS website rows; preserve source-bound private holds.
- User alert: Existing Friday/Sunday automations now start at 02:00/16:00
  and run an explicit end-of-window check at 07:30/18:30. Any failure to get
  expected final results on the live GitHub Pages site must be brought to the
  leader's attention as FAILED PUBLICATION before Claude discovers it.
  Claude alone handles PNG/Discord posting after website release.
- Details and DST/retry/stop logic: docs/RESULTS_SOURCE_INTAKE.md.
  These November 18 rules supersede prior all-day cron, daily review, Friday
  Space-only priority, and AV-2 Kraken exclusion guidance.

## 2026-10-23 — Main Piggy lobby completed; eight-image truncation fixed

The ninth original attachment contained ranks 49 and 50: AV-KNAVEN 2,602 lines and AV#Rafa#Tun 2,477 lines, each 90,217 Stars and 9,022 Sparks. Original PNG SHA-256: eaf276a41012898faf28e61013f30842976b19bcd853b260f4c30f433d9968b8. Final CLAIM independently inspected. This supplements 68 accepted rows with 2 additions, 68 unchanged and no deletions/corrections. Main coverage is now all 50 original ranks: 49 AVENGERS plus the authorized former member. AV-2 coverage remains partial; no unseen scores invented.

The connector had silently sliced a nine-image post to eight and falsely reported the sliced count as the attachment count. It now reports attachmentCountTotal, attachmentOffset and pagination with totalImages, returnedImages, nextImageOffset and repeatBeforeMessageId. Repeat the anchored message window with image_offset until hasMoreImages=false before moving backward. The response image limit stays eight and the connector remains read-only. Regression covers a nine-image post and its ninth-image continuation.

Guarded dry-run remained unapproved; actual apply records the existing standing website authorization with current digest f7101dc65db6c1358cae43b3539af228922563ea3a96863f643b40e1df316783. Adds 180,434 Stars and 18,044 Sparks; updated event totals 94,408,602 Stars / 9,440,859 Sparks. Frozen Unlogged balances, roster and historic league periods are unchanged. Public release verification follows the normal full-site gates.

## 2026-10-23 — Leader-confirmed roster and this week's Big Pig eligibility

Mickzzz and AV2-Froyo are confirmed AV-2 members; add profile/roster shells without invented lifetime totals or event rows. Animosity is a former AVENGER (current status Inactive), but the leader authorizes logging his actual score for this week's Big Pig. Expected screenshot coverage is 49 AVENGERS plus Animosity, not proof of unseen rows or current membership. Preserve actual source clan, original rank and canonical history when applying the weekly exception. Verify the event date independently; do not use the posting date alone.

Ignore S9 display tags for identity matching where the underlying account is established: AVS9.Saberkong resolves to AV.Saberkong and AVS9-HN to AV-HN. Preserve source spelling; do not merge ambiguous accounts. Current roster is 49 AVENGERS / 53 AV-2. Original-byte proof and full-site publication gates still apply; this clarification does not itself import the event.

## 2026-10-22 — Clan event scope and Flash attribution correction

Track AV-2 only for Space and Big Piggy (space/piggy). Disregard Piggy Flash screenshots in the AV-2 channel; AV-2 Flash and Kraken are outside the ingestion scope. Do not import or retain these as unresolved review exceptions, and do not repeat their notifications. The previously flagged AV-2 Flash is discarded as out of scope. This changes ingestion/review scope, not existing accepted historical records.

For AVENGERS PF1–PF4, use each dedicated channel's most recent established large final-results posting as the event anchor. Attribute later final supplemental screenshots in that channel to that same event; lack of a date/PF label on the supplement alone does not block attribution. Flag contradictory evidence. Website imports remain independent of PNG/message automation.

# Automatic website results

## Authorization and current runner

The leader's October 22, 2026 instruction authorizes automatic **website-only** imports of validated final AVENGERS and AV-2 results. Authorization ID: `leader-standing-website-publication-2026-10-22`. No per-result confirmation is needed. The existing daily ChatGPT scheduled results task runs this workflow. Native GitHub/Vercel discovery is not implemented or independently verified; do not invent that status or disable this runner merely because code/docs mention future native work.

The source connector remains read-only. Website ingestion does not render PNGs, call publication/send endpoints, update dispatch switches, send Discord messages or change the separate reporting automation. No new automation is created by this rollout. Keep SAC separate and UTC synchronization paused.

## Standing source rules (leader, 2026-10-25)

- Lobby Star pots come from individual rewards divided by share %, never the screenshot's lobby header total (it can be out of sync).
- Collapse duplicate posts to one source. Exclude AI-generated or AI-altered images; when a poster later reposts, use their latest genuine final screenshot.

## Each run

1. Read live AGENTS.md, continuity, decision log, roadmap and issues #13/#4/#8/#42, current hold policy, published release manifest and versioned projection. Read the latest sanitized review checkpoint before pulling source. Do not repeat old review notifications.
2. Pull all eight configured channels using the authorized Discord Results connector. It silently caps images at eight. Page backward with before_message_id through each new event window and all lobbies. At a cap, repeat the boundary post with a cursor newer than it so no attachments are lost. Inspect JPEG, PNG, WebP, tall/stitched and other formats, including attachment fallback when embedding fails. Use scripts/audit-result-pagination.cjs where feasible. Check actual source timestamps before retrieving older material.
3. Visually classify each new screenshot: final CLAIM/finished only. Reject progress, preliminary, ongoing and current standings regardless of message wording. Preserve original rank, event-time clan, lobby and canonical account. AV-Frenchie2 and AV-Frenchie(-4) remain distinct; AV-FrankAbagnale routes to AV-Addicted. No automatic roster changes. Do not resurrect missing Oct13 PF1.
4. Determine exact event date, kind and PF/month identity from evidence or an existing independently established event mapping. Posting date or filename capture date alone is insufficient. Unresolved attribution stays pending; do not fabricate an event ID. Reject outside-clan rows. Filter exactly one-line **Flash only** nonparticipants retrospectively/prospectively; a one-line **Big Piggy is valid and must appear in participant counts, event tables, history, PB/average calculations and reports** (leader correction Nov 8). Do not apply the Flash exclusion to Piggy, Space or Kraken. Preserve missing scores/rewards as null, complete/partial coverage and all known lobbies.
5. If the current execution environment gets HTTP 403, use the demonstrated remote Vercel session and the existing retrieveOriginal function; original PNG/JPEG retrieval there succeeded with HTTP 200 on October 23. Keep signed URLs and receipt manifests private. Obtain original authorized Discord CDN image bytes and SHA-256 using scripts/fetch-original-discord-image.cjs or the verified server-side original-byte route. Bind private receipts with scripts/verify-result-image-proofs.cjs. Never substitute a resized connector preview hash for original proof. HTTP 403/expired URLs or other proof errors are actual pending conditions: use an available authorized refresh/server-side path; otherwise report the exact blocker, do not publish unproven data. Do not repeatedly retry a failing path.
6. Deduplicate by source hash and event/player/date/lobby/clan/values against accepted history AND pending reviewed results. New non-conflicting supplements can publish while remaining partial. Conflicting accepted scores/clans/identities, deletions and revocations stay for explicit correction review. Do not infer absence as deletion. Original fixed 28 Unlogged Sparks amounts must stay unchanged.
7. Preserve directly visible integer Stars/Sparks and screenshot Share %. For rounded/missing Stars derive exact Sparks x10 with provenance; never replace conflicting directly visible Stars. Record ratio discrepancies using event-reward-metrics.js. Report Sparks/lines for Piggy/Flash and Sparks/billion-lightyears for Space; unknown/zero effort gives dash. Do not import approximate lobby pot as exact clan rewards.
8. Build a normalized parsed review plus private original-byte receipts. Use scripts/assemble-result-review.cjs and scripts/stage-event-update.cjs in dry-run mode first; dry-run approved remains false. Inspect inserted/changed/rejected/unknown records, PB previous/new/percent, records, all dependent totals and private report-ingest-candidate packet. Exact event/identity/source checks, policy holds and optimistic revision checks must pass. Do not wait for another commissioner approval for eligible NEW records: the standing authorization covers them.
9. Only at actual apply, set the candidate approved=true and add an outer authorization object {kind:"standing-website-only",id:"leader-standing-website-publication-2026-10-22",date:"2026-10-22"}. This records existing leader authorization, not a fresh human parsed approval. Obtain proposedReviewDigest against CURRENT approved updates, then use stage-event-update.cjs --apply --approved-review-digest=... . If source moved, recompute review/diff; never bypass revision/digest gates. Preserve accepted raw evidence and canonical account history. No direct page patches.
10. Commit only sanitized canonical updates/proof references, release through GitHub with required tests/full-site projection, CI/browser checks and complete immutable publication. Check exact public source commit, projection/export version and rendered pages, and Vercel status. Do not claim published merely because a PR was opened or a preview is READY. No successful website change triggers Discord delivery.
11. Checkpoint issue #4 with dates, counts and hashes only; no raw Discord identities, message payloads, attachment URLs, tokens or private IDs in public files/comments. Reuse existing accepted histories for PBs; first tracked appearance is not a PB. Notify only meaningful publication, a NEW unresolved source needing attention, or a real access/pipeline failure. If nothing changed, stay silent. Keep the task enabled until an independently live-verified replacement covers source discovery, automatic website publication, exceptions and notification delivery.

## Previously flagged source

The AV-2 Flash screenshot reviewed October 22 is excluded under the leader's AV-2 Space/Big Piggy-only scope. It is not a pending import or an attribution exception.
