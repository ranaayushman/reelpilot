import { drizzle } from "drizzle-orm/postgres-js";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

let cached: Db | undefined;

/** Lazily created so `next build` does not need a database. */
export function getDb(): Db {
  if (cached) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  // prepare:false is required for Supabase's transaction-mode pooler (port 6543).
  const client = postgres(url, { prepare: false, max: Number(process.env.DB_POOL_MAX ?? 5) });
  cached = drizzle(client, { schema }) as unknown as Db;
  return cached;
}

export { schema };
