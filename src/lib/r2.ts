import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export interface VideoStore {
  presignGet(key: string, expiresInSeconds: number): Promise<string>;
  presignPut(key: string, contentType: string, expiresInSeconds: number): Promise<string>;
  delete(key: string): Promise<void>;
}

let client: S3Client | undefined;

function s3(): S3Client {
  if (client) return client;
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!accountId || !accessKeyId || !secretAccessKey) throw new Error("R2 credentials are not set");
  client = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
  return client;
}

function bucket(): string {
  const b = process.env.R2_BUCKET;
  if (!b) throw new Error("R2_BUCKET is not set");
  return b;
}

export const r2Store: VideoStore = {
  // async so config errors become rejected promises the caller can catch, not synchronous throws.
  presignGet: async (key, expiresIn) => getSignedUrl(s3(), new GetObjectCommand({ Bucket: bucket(), Key: key }), { expiresIn }),
  presignPut: async (key, contentType, expiresIn) =>
    getSignedUrl(s3(), new PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: contentType }), { expiresIn }),
  delete: async (key) => {
    await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
  },
};

/** Keys are namespaced per user so one user's key can never point at another's file. */
export function videoKeyFor(userId: string, fileName: string): string {
  const safe = fileName.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "video.mp4";
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  return `videos/${userId}/${stamp}-${crypto.randomUUID().slice(0, 8)}-${safe}`;
}

export function keyBelongsTo(key: string, userId: string): boolean {
  return key.startsWith(`videos/${userId}/`) && !key.includes("..");
}

export const MAX_VIDEO_BYTES = 300 * 1024 * 1024;
export const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/quicktime"];
