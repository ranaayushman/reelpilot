export type ContainerStatusCode = "IN_PROGRESS" | "FINISHED" | "PUBLISHED" | "ERROR" | "EXPIRED";

export interface CreateReelInput {
  igUserId: string;
  token: string;
  videoUrl: string;
  caption: string;
  aiGenerated: boolean;
}

export interface MetaClient {
  readonly kind: "real" | "fake";
  createReelContainer(input: CreateReelInput): Promise<{ id: string }>;
  getContainerStatus(containerId: string, token: string): Promise<{ statusCode: ContainerStatusCode; status?: string }>;
  publish(igUserId: string, containerId: string, token: string): Promise<{ id: string }>;
  getPermalink(mediaId: string, token: string): Promise<string | null>;
  comment(mediaId: string, message: string, token: string): Promise<{ id: string }>;
  getPublishingLimit(igUserId: string, token: string): Promise<{ used: number; total: number }>;
  refreshToken(token: string): Promise<{ accessToken: string; expiresIn: number }>;
}

/**
 * A Graph API error, classified so the worker knows whether to retry.
 * - auth: the token is invalid or revoked. The user must reconnect.
 * - transient: worth retrying later (5xx, rate limits, network).
 * - permanent: retrying the same request won't help (bad video, bad params).
 */
export class MetaError extends Error {
  constructor(
    message: string,
    readonly kind: "auth" | "transient" | "permanent",
    readonly code?: number,
    readonly subcode?: number,
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = "MetaError";
  }
}
