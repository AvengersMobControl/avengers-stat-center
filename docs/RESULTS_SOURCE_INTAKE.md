# AVENGERS website-results collection — bounded Friday/Sunday windows

> **2026-12-22:** the ChatGPT publication tasks described below are retired. Claude imports from the machine reads: see [CLAUDE_RESULTS_IMPORT.md](CLAUDE_RESULTS_IMPORT.md). The collection windows below still apply.

Effective November 18, 2026. Leader-approved website-only pipeline; Claude
alone produces and sends Discord summary PNGs/messages AFTER website publication.
This collector never sends Discord messages, generates posters or updates the
public event ledger. It only captures original screenshots, proves their bytes,
and checks whether a guarded publication run reached the live website.

## November 26 leader override — Friday November 27, 2026

Friday scanning and ChatGPT publication begin at **02:15 Central**, retaining the **07:30 final live-site verification**. On November 27 there will be **no Space Race**. Four AVENGERS numbered Flash sets and Friday **Big Pig** are required; do not scan/await Space or mark it missing. Process all final screenshots including lobbies/supplements and delayed AV-2 independently; send identity/roster exceptions before no-shows. Main goal is to PUBLISH verified eligible rows to the live site, not merely collect screenshots. Other Friday dates retain the ordinary Space/Piggy fallback. These directives supersede prior 02:00 start and Space-first instructions for the named Friday.

## Machine-read rows (2026-11-30, shadow mode)

When `AVENGERS_VISION_PARSE=on`, each tick also reads up to two already-proved originals with a vision model and stores the rows in the private `source_parses` table (see `server/result-vision.cjs`). It re-verifies the original SHA-256 first, skips Kraken, and is advisory only: nothing is published from it. `scripts/compare-vision-to-ledger.cjs` checks those rows against the live site. See the 2026-11-30 decision-log entry.

## Collection windows (America/Chicago; DST-aware)

| Window | Priority, lookbacks and fallback |
| --- | --- |
| Friday **02:15–07:30** | **First all four Piggy Flash channels**: every posted screenshot since prior Monday 06:00. **Then Space Race**: every posted screenshot since prior Wednesday 06:00, including all lobbies (6 typical, 7+ possible). Space usually ends Friday 02:00 but can end earlier. If no final Space result, use Friday Piggy (same Wednesday lookback) instead. **Always check delayed AV-2**, including final AV-2 Piggy Flash posts in the mixed AV-2 channel (monthly Kraken channel excluded; leader provides it manually). |
| Sunday **16:00–18:30** | **Big Piggy first**, usually ending at 16:00, with posted screenshots since prior Friday 02:00. If no final Piggy, check Sunday Space (since prior Wednesday 06:00). **Always check AV-2**, including late Piggy Flash results from earlier in the week; no Kraken-channel scans, even when AV-2 is late/incomplete. |

**Monthly Kraken is manual only**: neither Friday nor Sunday scheduled polling accesses the Kraken channel or treats Kraken as a required website-publication result. When the leader provides the monthly AVENGERS/AV-2 screenshots separately, use the existing manual import and verification process; preserve all Kraken records. The direct authenticated manual Kraken source path remains available.

The first AV-2 source window uses a conservatively extended 21-day lookback,
then the last successfully published and fully accounted AV-2 checkpoint
(where available). A partial AV-2 cycle does NOT advance that cutoff; its
unresolved sources remain eligible for a later collection window.

Vercel's legacy crons are UTC-only. The three narrowly bounded production
cron paths cover the required Central-time hours in both CST and CDT. A hard
America/Chicago time gate in the API executes before any Discord, Neon, or
website calls: out-of-window UTC ticks perform NO source collection. The
underlying Vercel cron receives a few extra UTC invocations around DST edges;
the server returns immediately, without background polling.

The job processes two bounded channel pages per five-minute tick. Each page
contains up to five Discord messages, ALL original image attachments (no
eight-image client cap), with SHA-256 computed over actual Discord original
bytes. Source-only progress is durable in the existing private Neon tables:
channel_checkpoints (scoped by window), source_messages, source_attachments,
collector_lease, and ingest_runs. Pages never advance past a failed original
proof. Other channels continue after one source failure. A failed or partial
AV-2 scan does not block import of verified main-clan rows.


## AV-2 Piggy Flash — one UNNUMBERED weekly pool (leader correction Nov 18)

AV-2 Flash results ARE collected from the mixed AV-2 channel, but no result can be reliably identified as PF1/PF2/PF3/PF4. Therefore the weekly AV-2 results are kept in ONE separate `flash|YYYY-MM-DD|av2pool` event per verified week-ending Friday. Do **not** insert AV-2 rows into the AVENGERS numbered Flash events. Each member may have up to **four** separately verified results in the weekly pool, each carrying a personal `poolSlot` (1–4) and original image SHA-256. The personal slot is simply an independent result key, not a PF set number or a shared chronology across members. Multiple screenshot crops of the same result must deduplicate; missing or unposted results are not zeroes. Preserve exact source score, Stars, Sparks, Share, source spelling and canonical identity. Exactly-one-line Flash is excluded in both clans. Late AV-2 evidence may revise an earlier weekly pool when the source-supported week is known, with guarded revision and no overwrite of prior distinct entries. A genuinely unsupported week/identity is held privately without blocking separately verified others. Each accepted row must participate independently in website Flash history, PBs, rating, rewards and recaps. Monthly Kraken remains manual-only.

## Stop condition: real website publication, not screenshot download

Every collection tick independently requests the public GitHub Pages release
manifest and immutable versioned event ledger. It may record private
website-published state and stop future Discord requests only when:
1. Required channel source windows have been fully scanned and original images
   verified (AV-2 needs at least one scan attempt; known AV-2 images must be published or held before stopping. Monthly Kraken is intentionally excluded).
2. All four Friday Flash result sources appear in the appropriate four live
   Flash events after the Monday cutoff.
3. Every already-retrieved AV-2 original source is accounted for in the public ledger (any unresolved source remains pending; unposted late AV-2 lobbies cannot be invented). The actual primary Space/Piggy event (or verified fallback) appears in the
   public ledger with every required verified final source hash.
4. The manifest's exact Git commit, export version, and returned ledger version
   agree. A Vercel READY deployment, successful scan, GitHub PR or job-complete
   flag does NOT satisfy this condition.

This is intentionally conservative: an unrelated or progress image may require
manual classification before the stop condition can pass. A verified screenshot
hash by itself NEVER proves that all player rows were imported. Final CLAIM
review, canonical historical identity matching, per-lobby/rank row-completeness
proof, guarded digest staging/apply, CI/Pages/browser checks remain the
separate ChatGPT Friday/Sunday website-publication tasks.

## Failure alert to the leader

The TWO existing ChatGPT automations were rescheduled, not duplicated:
Friday 02:15 and 07:30 Central; Sunday 16:00 and 18:30 Central. The early run
is responsible for final screenshots and website publication. The window-end
run checks the live Pages manifest, event ledger/projection, Flash channel
coverage and AV-2 source holds. If any required result did not reach the site,
it must report FAILED PUBLICATION to the leader, naming the blocker, source
coverage and live SHA. It must not report success just because cron or PR
succeeded. Claude sees results only after they reach the website.

Manual authenticated POST /api/discord/result-intake retains existing operator
access for explicitly directed recovery, including action=status. The cron
never uses manual POST. Private tokens, Discord source URLs, message IDs and
raw images must never enter public checkpoints, release manifests, PR
summaries, or user-facing failure alerts.

## Stitched screenshot advisory reading (2026-12-04)
Tall PNG originals are split in memory into overlapping full-width tiles (bounded pixels, tile count and bytes), with one gateway request per original. No additional images are retained. The original-byte SHA is still checked before any model input; tile bytes never serve as evidence. The reader records printed score text, deterministic absolute Space units/integer lines, model discrepancies, and displayed rounded Star-pot headers. Exact duplicate overlap rows are removed; conflicting rank reads fail into private review. The read-only shadow comparison normalizes Space to the ledger's billion-lightyear unit, filters unrelated clans, counts unique matched rows and only labels a missing read where its accepted image was actually parsed. This is still advisory: visual finality, source proof, event-time clan, alias resolution and guarded apply remain mandatory. Other formats continue using the single original image; no new polling or model requests are added.

## December 20 — continuation for cached connector schemas
The read-only result connector retains a safe eight-image response cap. When `pagination.hasMoreImages` is true, repeat the same channel with `before_message_id` set to the exact `pagination.nextBeforeMessageId` returned by the preceding call. This is compatible with old connector schemas that omit `image_offset`. Continue until `hasMoreImages` is false; compare unique attachment IDs with `attachmentCountTotal`, and treat any `unembeddedImages` as an incomplete visual scan requiring authorized remote original retrieval. The continuation pins the message window and attachment-ID digest, so a changed window fails closed instead of silently skipping a screenshot. No additional scheduled channels or sends are authorized.
