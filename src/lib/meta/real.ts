import { MetaError, type ContainerStatusCode, type CreateReelInput, type MetaClient } from "./types";

/**
 * Instagram API with Instagram Login (Business Login for Instagram).
 * Endpoints checked against developers.facebook.com, Dec 2026. Re-check before changing anything:
 *   POST /{ig-user-id}/media            media_type=REELS, video_url, caption, is_ai_generated
 *   GET  /{container-id}?fields=status_code,status
 *   POST /{ig-user-id}/media_publish     creation_id
 *   POST /{ig-media-id}/comments         message
 *   GET  /{ig-user-id}/content_publishing_limit
 *   GET  /refresh_access_token           grant_type=ig_refresh_token (unversioned)
 */
const HOST = "https://graph.instagram.com";

const TRANSIENT_CODES = new Set([1, 2, 4, 17, 32, 341, 368, 613, 80002]);
const AUTH_CODES = new Set([102, 190]);

interface GraphErrorBody {
  error?: { message?: string; code?: number; error_subcode?: number; type?: string; is_transient?: boolean };
}

export function classifyGraphError(httpStatus: number, body: GraphErrorBody): MetaError {
  const e = body.error ?? {};
  const code = e.code;
  const msg = e.message ?? `Instagram API returned HTTP ${httpStatus}`;
  if (code !== undefined && AUTH_CODES.has(code)) return new MetaError(msg, "auth", code, e.error_subcode, httpStatus);
  if (e.is_transient || httpStatus >= 500 || httpStatus === 429 || (code !== undefined && TRANSIENT_CODES.has(code))) {
    return new MetaError(msg, "transient", code, e.error_subcode, httpStatus);
  }
  return new MetaError(msg, "permanent", code, e.error_subcode, httpStatus);
}

export class RealMetaClient implements MetaClient {
  readonly kind = "real" as const;
  constructor(private readonly version: string) {}

  private async call<T>(
    method: "GET" | "POST",
    path: string,
    token: string,
    params: Record<string, string> = {},
    versioned = true,
  ): Promise<T> {
    const url = new URL(versioned ? `${HOST}/${this.version}${path}` : `${HOST}${path}`);
    const init: RequestInit = {
      method,
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    };
    if (method === "GET") {
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    } else {
      init.body = new URLSearchParams(params);
    }

    let res: Response;
    try {
      res = await fetch(url, init);
    } catch (err) {
      // Network failure or timeout. The request may or may not have reached Meta,
      // which is why the worker re-checks container status before ever publishing again.
      throw new MetaError(`Network error calling Instagram: ${(err as Error).message}`, "transient");
    }

    const body = (await res.json().catch(() => ({}))) as T & GraphErrorBody;
    if (!res.ok || body.error) throw classifyGraphError(res.status, body);
    return body;
  }

  async createReelContainer(input: CreateReelInput) {
    const params: Record<string, string> = {
      media_type: "REELS",
      video_url: input.videoUrl,
      caption: input.caption,
    };
    if (input.aiGenerated) params.is_ai_generated = "true";
    const res = await this.call<{ id: string }>("POST", `/${input.igUserId}/media`, input.token, params);
    return { id: res.id };
  }

  async getContainerStatus(containerId: string, token: string) {
    const res = await this.call<{ status_code: ContainerStatusCode; status?: string }>("GET", `/${containerId}`, token, {
      fields: "status_code,status",
    });
    return { statusCode: res.status_code, status: res.status };
  }

  async publish(igUserId: string, containerId: string, token: string) {
    const res = await this.call<{ id: string }>("POST", `/${igUserId}/media_publish`, token, { creation_id: containerId });
    return { id: res.id };
  }

  async getPermalink(mediaId: string, token: string) {
    const res = await this.call<{ permalink?: string }>("GET", `/${mediaId}`, token, { fields: "permalink" });
    return res.permalink ?? null;
  }

  async comment(mediaId: string, message: string, token: string) {
    const res = await this.call<{ id: string }>("POST", `/${mediaId}/comments`, token, { message });
    return { id: res.id };
  }

  async getPublishingLimit(igUserId: string, token: string) {
    const res = await this.call<{ data?: { quota_usage?: number; config?: { quota_total?: number } }[] }>(
      "GET",
      `/${igUserId}/content_publishing_limit`,
      token,
      { fields: "quota_usage,config" },
    );
    const row = res.data?.[0];
    return { used: row?.quota_usage ?? 0, total: row?.config?.quota_total ?? 50 };
  }

  async refreshToken(token: string) {
    // Documented with the token as a query parameter.
    const url = new URL(`${HOST}/refresh_access_token`);
    url.searchParams.set("grant_type", "ig_refresh_token");
    url.searchParams.set("access_token", token);
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000) }).catch((err: Error) => {
      throw new MetaError(`Network error refreshing token: ${err.message}`, "transient");
    });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number } & GraphErrorBody;
    if (!res.ok || !body.access_token) throw classifyGraphError(res.status, body);
    return { accessToken: body.access_token, expiresIn: body.expires_in ?? 5_184_000 };
  }
}
