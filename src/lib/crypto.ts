import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

export interface EncryptedToken {
  ciphertext: string;
  iv: string;
  tag: string;
  keyVersion: number;
}

const CURRENT_KEY_VERSION = 1;

/**
 * Keys come from env: TOKEN_ENC_KEY is version 1 (32 random bytes, base64).
 * To rotate later, add TOKEN_ENC_KEY_V2, bump CURRENT_KEY_VERSION and re-encrypt rows.
 */
function loadKey(version: number): Buffer {
  const raw = version === 1 ? process.env.TOKEN_ENC_KEY : process.env[`TOKEN_ENC_KEY_V${version}`];
  if (!raw) throw new Error(`Encryption key for version ${version} is not set`);
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("TOKEN_ENC_KEY must be 32 bytes, base64-encoded");
  return key;
}

export function encryptToken(plaintext: string): EncryptedToken {
  const key = loadKey(CURRENT_KEY_VERSION);
  // A fresh 96-bit IV per encryption. Reusing an IV with the same key breaks GCM completely.
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    keyVersion: CURRENT_KEY_VERSION,
  };
}

export function decryptToken(enc: EncryptedToken): string {
  const key = loadKey(enc.keyVersion);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(enc.iv, "base64"));
  decipher.setAuthTag(Buffer.from(enc.tag, "base64"));
  // Throws if ciphertext or tag were tampered with.
  return Buffer.concat([decipher.update(Buffer.from(enc.ciphertext, "base64")), decipher.final()]).toString("utf8");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
