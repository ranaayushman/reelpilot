import { describe, expect, it } from "vitest";
import "./helpers";
import { decryptToken, encryptToken } from "@/lib/crypto";

describe("token encryption", () => {
  it("round-trips", () => {
    const enc = encryptToken("IGAAT-secret");
    expect(enc.ciphertext).not.toContain("IGAAT");
    expect(decryptToken(enc)).toBe("IGAAT-secret");
  });

  it("uses a fresh IV every time", () => {
    const a = encryptToken("same");
    const b = encryptToken("same");
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it("rejects tampered ciphertext", () => {
    const enc = encryptToken("secret");
    const bytes = Buffer.from(enc.ciphertext, "base64");
    bytes[0] = bytes[0]! ^ 0xff;
    expect(() => decryptToken({ ...enc, ciphertext: bytes.toString("base64") })).toThrow();
  });
});
