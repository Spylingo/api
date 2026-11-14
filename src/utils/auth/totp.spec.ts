import {
  base32Decode,
  base32Encode,
  decryptSecret,
  encryptSecret,
  generateBackupCodes,
  hashBackupCode,
  totpCode,
  verifyTotp,
} from "./totp";

// RFC 6238 appendix B: the ASCII secret "12345678901234567890"
const SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("totp", () => {
  it("matches the RFC 6238 test vectors (last 6 digits)", () => {
    expect(totpCode(SECRET, 59_000)).toBe("287082");
    expect(totpCode(SECRET, 1_111_111_109_000)).toBe("081804");
    expect(totpCode(SECRET, 2_000_000_000_000)).toBe("279037");
  });

  it("accepts one step of clock drift, not two", () => {
    const now = 1_700_000_000_000;
    expect(verifyTotp(SECRET, totpCode(SECRET, now - 30_000), now)).toBe(true);
    expect(verifyTotp(SECRET, totpCode(SECRET, now + 30_000), now)).toBe(true);
    expect(verifyTotp(SECRET, totpCode(SECRET, now - 90_000), now)).toBe(false);
    expect(verifyTotp(SECRET, "12345", now)).toBe(false);
    expect(verifyTotp(SECRET, "abcdef", now)).toBe(false);
  });

  it("round-trips base32", () => {
    const buf = Buffer.from([1, 2, 3, 250, 251, 252, 0, 99]);
    expect(base32Decode(base32Encode(buf))).toEqual(buf);
  });

  it("encrypts the secret and refuses a tampered one", () => {
    const enc = encryptSecret(SECRET);
    expect(enc).not.toContain(SECRET);
    expect(decryptSecret(enc)).toBe(SECRET);
    const [iv, tag, data] = enc.split(".");
    const broken = [iv, tag, Buffer.from("x" + data).toString("base64")].join(".");
    expect(() => decryptSecret(broken)).toThrow();
  });

  it("makes 8 distinct backup codes that hash ignoring case and dashes", () => {
    const codes = generateBackupCodes(8);
    expect(new Set(codes).size).toBe(8);
    expect(codes[0]).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{4}$/);
    expect(hashBackupCode(codes[0])).toBe(hashBackupCode(codes[0].toLowerCase().replace("-", " ")));
  });
});
