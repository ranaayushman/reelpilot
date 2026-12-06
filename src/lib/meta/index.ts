import { FakeMetaClient } from "./fake";
import { RealMetaClient } from "./real";
import type { MetaClient } from "./types";

export function realMeta(): MetaClient {
  return new RealMetaClient(process.env.META_API_VERSION || "v25.0");
}

export function fakeMeta(): MetaClient {
  return new FakeMetaClient();
}
