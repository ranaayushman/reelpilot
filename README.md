# Reelpilot

Schedule and auto-publish Instagram reels. Nothing publishes without an explicit human approval.

Upload a reel (or push it to the GitHub inbox), set the caption, first comment and time, approve it, and the worker
publishes it at that time through the official Instagram API, then posts the first comment.

## How it works

```
 Dashboard upload ─┐
                   ├─> draft ──(you approve)──> approved ──(worker, at time)──> uploading ─> processing ─> published
 GitHub inbox ─────┘                               │                                                      └─> first comment
                                                   └──(any edit)──> draft            any step ─> failed (reason saved)
```

- **Approval is enforced three times:** the `transition()` function (only a user can leave draft), a database CHECK
  constraint (no approved/uploading/processing/published row without `approved_at` and `approved_by`), and the worker's
  query. Editing an approved post sends it back to draft.
- **The worker** (`src/lib/worker/tick.ts`) runs every 5 minutes via an Upstash QStash schedule. It claims due posts with
  `FOR UPDATE SKIP LOCKED` plus a 4-minute lease, saves Instagram's container id before anything else, and never calls
  `media_publish` twice: if a publish response is lost, the next tick asks Instagram for the container status and
  records `PUBLISHED` instead of retrying. Transient errors back off 5/10/20 minutes, then fail.
- **Tokens** are AES-256-GCM encrypted (`src/lib/crypto.ts`) and refreshed daily by a Vercel cron when under 20 days left.
- **Videos** go straight from the browser (or GitHub Action) to a private R2 bucket via presigned URLs. Instagram gets a
  2-hour presigned GET. The file is deleted after publishing (kept in dry runs).
- **Dry run** (`DRY_RUN=true`, the default) swaps in a fake Instagram client. Every step and log entry still happens.

## Stack

Next.js 16 (App Router), Supabase Postgres + Auth (magic link, email allowlist), Drizzle ORM, Cloudflare R2,
Upstash QStash, Vercel (Hobby). Instagram API with Instagram Login (Business Login for Instagram).

## Setup

You need: a Vercel account, a Supabase project, a Cloudflare account with R2, an Upstash account, and a Meta developer app.
Copy `.env.example` to see every variable.

### 1. Supabase

1. Create a project. From **Project settings, API** copy the URL and anon key into `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
2. From **Connect** copy the **transaction pooler** connection string (port 6543) into `DATABASE_URL`.
3. **Authentication, URL configuration:** set Site URL to your app URL and add `https://<your-app>/auth/callback` as a
   redirect URL.
4. Run the migrations from your machine:
   ```bash
   npm install
   DATABASE_URL="postgres://..." npm run db:migrate
   ```
   This creates the tables and turns on row-level security, so the public anon key can't read them.

### 2. Cloudflare R2

1. Create a bucket, e.g. `reelpilot-videos`. Keep it private.
2. Create an R2 API token with **Object Read & Write** on that bucket only. Fill the `R2_*` variables.
3. Bucket **Settings, CORS policy** (needed for browser uploads):
   ```json
   [{ "AllowedOrigins": ["https://<your-app>", "http://localhost:3000"], "AllowedMethods": ["PUT", "GET"], "AllowedHeaders": ["Content-Type"], "MaxAgeSeconds": 3600 }]
   ```

### 3. Meta app (Instagram)

1. At developers.facebook.com create an app and add the **Instagram** product, choosing **API setup with Instagram login**.
2. Copy the **Instagram app ID** and **Instagram app secret** (not the Facebook app ID) into `INSTAGRAM_APP_ID` and
   `INSTAGRAM_APP_SECRET`.
3. Under Business login settings, add the redirect URI `https://<your-app>/api/auth/instagram/callback`.
4. **App roles, Roles:** add your Instagram account as an **Instagram tester**, then accept the invite in the Instagram
   app (Settings, Website permissions, Apps and websites, Tester invites).
5. Your Instagram account must be a professional account (Business or Creator).

Standard Access is enough for accounts you own or test with. Other people's accounts need Advanced Access (App Review
and Business Verification), which is milestone 3.

### 4. Vercel

1. Import this repo. Add every variable from `.env.example`. Generate secrets with:
   ```bash
   openssl rand -base64 32   # TOKEN_ENC_KEY
   openssl rand -hex 32      # CRON_SECRET
   ```
   Back up `TOKEN_ENC_KEY` somewhere safe. If you lose it, every connected account has to reconnect.
2. Deploy. `vercel.json` registers the daily token-refresh cron (Hobby allows once a day).

### 5. Upstash QStash (the 5-minute worker)

1. In the QStash console create a **schedule**: destination `https://<your-app>/api/worker/tick`, method POST,
   cron `*/5 * * * *`.
2. Copy the current and next **signing keys** into `QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY`, then redeploy.

288 calls a day, within QStash's free tier of 1,000 messages a day (retries count as messages).

### 6. First run

1. Sign in with an email from `ALLOWED_EMAILS`.
2. **Accounts:** connect Instagram.
3. **New post:** upload a short test reel, set a time 5 minutes out, save, approve.
4. Watch it move through Processing to Published (dry run). The History section logs each step.
5. When that works, set `DRY_RUN=false`, redeploy, and do one real post. Then use **Copy to a new draft** on the dry-run
   post if you want to send the same reel for real.

### 7. GitHub inbox (optional)

See `inbox-template/README.md`. Create an API key on the **API keys** page and set up a private `reelpilot-inbox` repo.
Reels pushed there arrive as drafts; the key can't approve anything.

## Development

```bash
npm install
npm test          # state machine, worker, crypto: runs against in-process Postgres (PGlite)
npm run typecheck
npm run dev
```

For a local look without Supabase, set `DEV_AUTH_EMAIL` and point `DATABASE_URL` at a local Postgres. That bypass only
works under `next dev`; `NODE_ENV` is always `production` in builds and on Vercel.

## Things to know

- **Timing:** a post goes live 0 to 5 minutes after its scheduled time, plus Instagram's processing time.
- **Limits:** Instagram allows 50 API-published posts per account per 24 hours. The worker checks
  `content_publishing_limit` and waits an hour if you hit it.
- **Endpoints and API version:** checked against Meta's docs in December 2026. `META_API_VERSION` defaults to `v25.0`;
  re-check the changelog before bumping it.
- **Inbox repo size:** videos stay in git history there. Prune it every couple of months.

## Not built yet (later milestones)

Onboarding for other users, privacy policy and data-deletion callback, App Review, analytics.
