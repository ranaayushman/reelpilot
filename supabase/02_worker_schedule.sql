-- Reelpilot: wake the publishing worker every 5 minutes.
-- Run AFTER the app is deployed on Vercel. Replace the two values in step 1, then Run.
-- The secret is stored in Supabase Vault, not in this script's saved history.

-- 1. Your values (type them yourself; never share them in chat)
select vault.create_secret('https://YOUR-APP.vercel.app', 'reelpilot_app_url');
select vault.create_secret('PASTE_THE_SAME_CRON_SECRET_YOU_SET_IN_VERCEL', 'reelpilot_cron_secret');

-- 2. Extensions (already available on Supabase; this just enables them)
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 3. The schedule. Re-running cron.schedule with the same name replaces it.
select cron.schedule(
  'reelpilot-worker',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'reelpilot_app_url') || '/api/worker/tick',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reelpilot_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $$
);

-- Check it's running (wait 5 minutes):
--   select status_code, created from net._http_response order by created desc limit 5;
-- 200 means the worker answered. 401 means the secret doesn't match CRON_SECRET in Vercel.
