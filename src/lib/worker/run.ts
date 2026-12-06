import { getDb } from "@/db";
import { isGlobalDryRun } from "@/lib/env";
import { fakeMeta, realMeta } from "@/lib/meta";
import { r2Store } from "@/lib/r2";
import { runTick } from "./tick";

export function runTickNow() {
  return runTick({
    db: getDb(),
    realMeta: realMeta(),
    fakeMeta: fakeMeta(),
    videos: r2Store,
    globalDryRun: isGlobalDryRun(),
  });
}
