# Members-only clips

`https://avengers-stat-center.vercel.app/api/clips` — a filterable library of clips up to 2 minutes long.

## Access
- Uses the existing Discord sign-in. Every data request also needs live server membership (bot lookup, cached for 60 seconds) and refuses guest passes. If Discord can't be reached, access is refused.
- Any member can add clips. The uploader or the roster owner can edit or delete one.
- Nothing about clips is in this public repository or on GitHub Pages except the menu link and the code.

## Where things live
- **Details:** Neon `avengers_clips_private.clips` (migration 015), through the restricted `avengers_clips_runtime` role. It has no DELETE: removing a clip erases its files and keeps a record of who removed it.
- **Video and preview picture:** a **private** Vercel Blob store. Browsers upload and play directly, with links that name one file and expire (upload 30 minutes, video 30, preview 60). Anyone holding a link can use it until it expires.
- **Stats:** never copied. A clip points at one published result (`event_id`, player, AV-2 `pool_slot`), so corrections and renames carry over. If the result isn't published yet, the member gives the event and date, and the clip picks up its stats once exactly one result matches.

## Limits
2 minutes, 200 MB, MP4/MOV/WebM, 40 uploads per member per day. Length is read by the uploader's browser; the server checks size and type after the upload. Abandoned uploads and files that failed to erase are cleaned up when someone next adds a clip.

## Switching it on
1. Create the `avengers_clips_runtime` login role, then apply `015_private_clips.sql` to `avengers-stat-center-private`.
2. Set `AVENGERS_CLIPS_DATABASE_URL` (Production, sensitive) to that role's connection string.
3. Create a Blob store with access **private** and connect it to the project, Production only. This sets `BLOB_STORE_ID`.
4. Merge, then check on the live site: upload from an iPhone and an Android phone, play on both, delete, and confirm a guest pass is refused.

Until steps 1–3 are done the page says clips are not switched on yet.

Tests: `node --test scripts/clips.test.cjs`
