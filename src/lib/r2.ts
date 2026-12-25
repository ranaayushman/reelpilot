import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Where videos live between upload and publishing.
 * Default: a private Supabase Storage bucket (no extra account; 50 MB per file on the free plan).
 * Optional: Cloudflare R2 (STORAGE_DRIVER=r2) if you need larger files.
 */
export interface VideoStore {
  presignGet(key: string, expiresInSeconds: number): Promise<string>;
  /** A URL plus the headers the uploader must send with its PUT. */
  presignPut(key: string, contentType: string, expiresInSeconds: number): Promise<{ url: string; headers: Record<string, string> }>;
  delete(key: string): Promise<void>;
  maxBytes: number;
}

// ---------- Supabase Storage (default) ----------

let sb: SupabaseClient | undefined;

function supabaseAdmin(): SupabaseClient {
  if (sb) return sb;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set for video storage");
  sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return sb;
}

function sbBucket() {
  return process.env.STORAGE_BUCKET || "videos";
}

const supabaseStore: VideoStore = {
  maxBytes: Number(process.env.MAX_VIDEO_MB ?? 50) * 1024 * 1024,
  async presignGet(key, expiresIn) {
    const { data, error } = await supabaseAdmin().storage.from(sbBucket()).createSignedUrl(key, expiresIn);
    if (error || !data) throw new Error(`Storage: could not sign download (${error?.message ?? "no data"})`);
    return data.signedUrl;
  },
  async presignPut(key, contentType) {
    // Supabase signed upload URLs are valid for 2 hours (fixed by Supabase).
    const { data, error } = await supabaseAdmin().storage.from(sbBucket()).createSignedUploadUrl(key);
    if (error || !data) throw new Error(`Storage: could not sign upload (${error?.message ?? "no data"})`);
    return {
      url: data.signedUrl,
      headers: {
        "Content-Type": contentType,
        "x-upsert": "false",
        // The publishable key is public by design; Supabase's API gateway expects it on requests.
        apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
      },
    };
  },
  async delete(key) {
    const { error } = await supabaseAdmin().storage.from(sbBucket()).remove([key]);
    if (error) throw new Error(`Storage: could not delete (${error.message})`);
  },
};

// ---------- Cloudflare R2 (optional, STORAGE_DRIVER=r2) ----------

let s3client: S3Client | undefined;

function s3(): S3Client {
  if (s3client) return s3client;
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!accountId || !accessKeyId || !secretAccessKey) throw new Error("R2 credentials are not set");
  s3client = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
  return s3client;
}

function r2Bucket(): string {
  const b = process.env.R2_BUCKET;
  if (!b) throw new Error("R2_BUCKET is not set");
  return b;
}

const r2: VideoStore = {
  maxBytes: 300 * 1024 * 1024,
  // async so config errors become rejected promises the caller can catch, not synchronous throws.
  presignGet: async (key, expiresIn) => getSignedUrl(s3(), new GetObjectCommand({ Bucket: r2Bucket(), Key: key }), { expiresIn }),
  presignPut: async (key, contentType, expiresIn) => ({
    url: await getSignedUrl(s3(), new PutObjectCommand({ Bucket: r2Bucket(), Key: key, ContentType: contentType }), { expiresIn }),
    headers: { "Content-Type": contentType },
  }),
  delete: async (key) => {
    await s3().send(new DeleteObjectCommand({ Bucket: r2Bucket(), Key: key }));
  },
};

export const r2Store: VideoStore = process.env.STORAGE_DRIVER === "r2" ? r2 : supabaseStore;

/** Keys are namespaced per user so one user's key can never point at another's file. */
export function videoKeyFor(userId: string, fileName: string): string {
  const safe = fileName.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "video.mp4";
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  return `videos/${userId}/${stamp}-${crypto.randomUUID().slice(0, 8)}-${safe}`;
}

export function keyBelongsTo(key: string, userId: string): boolean {
  return key.startsWith(`videos/${userId}/`) && !key.includes("..");
}

export const MAX_VIDEO_BYTES = r2Store.maxBytes;
export const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/quicktime"];
