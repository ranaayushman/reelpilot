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
- **The worker** (`src/lib/worker/tick.ts`) runs every 5 minutes, triggered by Supabase pg_cron. It claims due posts with
  `FOR UPDATE SKIP LOCKED` plus a 4-minute lease, saves Instagram's container id before anything else, and never calls
  `media_publish` twice: if a publish response is lost, the next tick asks Instagram for the container status and
  records `PUBLISHED` instead of retrying. Transient errors back off 5/10/20 minutes, then fail.
- **Tokens** are AES-256-GCM encrypted (`src/lib/crypto.ts`) and refreshed daily by a Vercel cron when under 20 days left.
- **Videos** go straight from the browser (or GitHub Action) to a private Supabase Storage bucket via signed URLs
  (50 MB per file on the free plan). Instagram gets a 2-hour signed download URL. The file is deleted after publishing
  (kept in dry runs). Set `STORAGE_DRIVER=r2` to use Cloudflare R2 for bigger files.
- **Dry run** (`DRY_RUN=true`, the default) swaps in a fake Instagram client. Every step and log entry still happens.

## Stack

Next.js 16 (App Router) on Vercel Hobby, Supabase (Postgres, Auth with magic link and an email allowlist, Storage for
videos, pg_cron for the 5-minute worker), Drizzle ORM. Instagram API with Instagram Login (Business Login for Instagram).
Two accounts in total besides Meta: Supabase and Vercel.

## Setup

### 1. Supabase

1. Create a project (region close to you, e.g. Mumbai).
2. **SQL Editor:** paste `supabase/01_schema.sql` and Run. It creates the tables, turns on row-level security, and makes a
   private `videos` bucket.
3. **Project settings, API keys:** you need the project URL, the publishable (anon) key and the secret (service_role) key.
4. **Connect:** copy the **Transaction pooler** string (port 6543) and put your database password in it.
5. **Authentication, URL configuration:** after the Vercel deploy, set Site URL to the app URL and add
   `https://<your-app>/auth/callback` to the redirect URLs.

### 2. Meta app (Instagram)

1. At developers.facebook.com create an app and add the **Instagram** product, choosing **API setup with Instagram login**.
2. Copy the **Instagram app ID** and **Instagram app secret** (not the Facebook app ID).
3. Under Business login settings, add the redirect URI `https://<your-app>/api/auth/instagram/callback`.
   `/api/health` on the deployed app shows the exact value.
4. **App roles, Roles:** add your Instagram account as an **Instagram tester**, then accept the invite in the Instagram
   app (Settings, Website permissions, Apps and websites, Tester invites).
5. The Instagram account must be a professional account (Business or Creator).

Standard Access covers accounts you own or test with. Other people's accounts need Advanced Access (App Review and
Business Verification), which is milestone 3.

### 3. Vercel

1. Import this repo. Add the variables from `.env.example`. Generate the two secrets with:
   ```bash
   openssl rand -base64 32   # TOKEN_ENC_KEY
   openssl rand -hex 32      # CRON_SECRET
   ```
   Back up `TOKEN_ENC_KEY`. If you lose it, every connected account has to reconnect.
2. Deploy, then open `https://<your-app>/api/health`. `"ok": true` means every variable is set and the database answers.
   `vercel.json` registers the daily token-refresh cron.

### 4. The 5-minute worker

In Supabase **SQL Editor**, open `supabase/02_worker_schedule.sql`, replace the app URL and `CRON_SECRET` placeholders,
and Run. Supabase then calls `/api/worker/tick` every 5 minutes; the secret is kept in Supabase Vault.

### 5. First run

1. Sign in with an email from `ALLOWED_EMAILS`.
2. **Accounts:** connect Instagram.
3. **New post:** upload a short test reel, set a time 5 minutes out, save, approve.
4. Watch it move through Processing to Published (dry run). The History section logs each step.
5. When that works, set `DRY_RUN=false`, redeploy, and do one real post. Use **Copy to a new draft** on the dry-run post
   to send the same reel for real.

### 6. GitHub inbox (optional)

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
