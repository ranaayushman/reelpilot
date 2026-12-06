import { randomBytes } from "node:crypto";
import type { ContainerStatusCode, CreateReelInput, MetaClient } from "./types";

/**
 * Used in dry-run mode and in tests. Never talks to Instagram.
 * Stateless across instances (each worker tick creates a new one): a container reports
 * IN_PROGRESS for its first minute and FINISHED after that, based on the timestamp in its id.
 * So a dry run goes through the same multi-tick path as a real one.
 */
export class FakeMetaClient implements MetaClient {
  readonly kind = "fake" as const;
  readonly calls: { method: string; args: unknown[] }[] = [];
  private readonly published = new Set<string>();

  constructor(private readonly clock: () => Date = () => new Date()) {}

  /** Tests can force behaviour, e.g. `fake.failNext.publish = new MetaError(...)`. */
  failNext: Partial<Record<keyof MetaClient, Error>> = {};
  statusOverride = new Map<string, ContainerStatusCode>();

  private record(method: keyof MetaClient, args: unknown[]) {
    this.calls.push({ method, args });
    const err = this.failNext[method];
    if (err) {
      delete this.failNext[method];
      throw err;
    }
  }

  private id(prefix: string) {
    return `${prefix}_${randomBytes(6).toString("hex")}`;
  }

  async createReelContainer(input: CreateReelInput) {
    this.record("createReelContainer", [{ ...input, token: "[redacted]" }]);
    return { id: `dry_container_${this.clock().getTime()}_${randomBytes(4).toString("hex")}` };
  }

  async getContainerStatus(containerId: string) {
    this.record("getContainerStatus", [containerId]);
    const forced = this.statusOverride.get(containerId);
    if (forced) return { statusCode: forced };
    if (this.published.has(containerId)) return { statusCode: "PUBLISHED" as const };
    const createdMs = Number(containerId.split("_")[2]);
    const ready = Number.isFinite(createdMs) && this.clock().getTime() - createdMs >= 60_000;
    return { statusCode: (ready ? "FINISHED" : "IN_PROGRESS") as ContainerStatusCode };
  }

  async publish(_igUserId: string, containerId: string) {
    this.record("publish", [containerId]);
    this.published.add(containerId);
    return { id: this.id("dry_media") };
  }

  async getPermalink() {
    this.record("getPermalink", []);
    return null;
  }

  async comment(mediaId: string, message: string) {
    this.record("comment", [mediaId, message]);
    return { id: this.id("dry_comment") };
  }

  async getPublishingLimit() {
    this.record("getPublishingLimit", []);
    return { used: 0, total: 50 };
  }

  async refreshToken() {
    this.record("refreshToken", []);
    return { accessToken: this.id("dry_token"), expiresIn: 5_184_000 };
  }

  /** Simulates "publish reached Meta but our process died before saving the result". */
  markPublished(containerId: string) {
    this.published.add(containerId);
  }
}
