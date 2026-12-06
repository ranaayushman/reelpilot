-- Supabase exposes the public schema through its REST API using the anon key, which is
-- shipped to the browser. With RLS on and no policies, the anon and authenticated roles
-- can read nothing. The app connects with DATABASE_URL (a role that bypasses RLS), so it is unaffected.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ig_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "posts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "post_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "api_keys" ENABLE ROW LEVEL SECURITY;
