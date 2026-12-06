# reelpilot-inbox

Drop a reel here and it shows up in Reelpilot as a **draft**. You still review and approve it in the dashboard.

## One-time setup

1. Copy this folder's contents into a private repo named `reelpilot-inbox`.
2. Reelpilot, then API keys: create a key.
3. In this repo on GitHub, open Settings, then Secrets and variables, then Actions:
   - **Secret** `REELPILOT_API_KEY`: the key from step 2
   - **Variable** `REELPILOT_URL`: your app URL, e.g. `https://reelpilot.vercel.app`

## Adding a reel

```
inbox/2026-12-08-placement-ep3/
  video.mp4
  post.json
```

See `examples/post.json`. Fields: `title`, `caption`, `firstComment`, `scheduledAt` (ISO with offset, e.g. `2026-12-08T09:00:00+05:30`),
`aiGenerated` (default `true`), `igUsername` (needed only if you connect more than one account), `video` (default `video.mp4`).

Push to `main`. The Action uploads the video and creates the draft. Sending the same folder again doesn't create a duplicate.

## Keeping the repo small

Videos stay in git history. GitHub rejects files over 100 MB and warns above 50 MB. Every couple of months,
delete old folders, or recreate the repo, to keep clones fast.
