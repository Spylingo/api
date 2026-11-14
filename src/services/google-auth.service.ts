import { createPublicKey, createVerify, JsonWebKey } from "crypto";
import { Injectable, Optional } from "@nestjs/common";

export interface GoogleProfile {
  sub: string;
  email: string;
  name?: string;
}

type Jwk = JsonWebKey & { kid?: string };
const CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

/** Verifies a Google ID token (Sign in with Google) locally against Google's public keys: no SDK needed. */
@Injectable()
export class GoogleAuthService {
  private cache?: { keys: Jwk[]; until: number };

  private readonly loadKeys: () => Promise<Jwk[]>;

  constructor(@Optional() loadKeys?: () => Promise<Jwk[]>) {
    this.loadKeys = loadKeys ?? (() => this.fetchKeys());
  }

  get enabled(): boolean {
    return !!process.env.GOOGLE_CLIENT_ID;
  }

  async verifyIdToken(idToken: string): Promise<GoogleProfile> {
    const audience = process.env.GOOGLE_CLIENT_ID;
    if (!audience) throw new Error("Google sign-in is not configured");

    const parts = String(idToken ?? "").split(".");
    if (parts.length !== 3 || !parts[2]) throw new Error("Malformed token");
    const [h, p, s] = parts;
    const header = JSON.parse(Buffer.from(h, "base64url").toString());
    if (header.alg !== "RS256") throw new Error("Unsupported algorithm");

    const jwk = (await this.loadKeys()).find((k) => k.kid === header.kid);
    if (!jwk) throw new Error("Unknown signing key");
    const ok = createVerify("RSA-SHA256")
      .update(`${h}.${p}`)
      .verify(createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(s, "base64url"));
    if (!ok) throw new Error("Bad signature");

    const c = JSON.parse(Buffer.from(p, "base64url").toString());
    if (!ISSUERS.has(c.iss)) throw new Error("Wrong issuer");
    if (c.aud !== audience) throw new Error("Wrong audience");
    if (typeof c.exp !== "number" || c.exp * 1000 <= Date.now()) throw new Error("Token expired");
    if (!c.sub || !c.email) throw new Error("Missing claims");
    if (c.email_verified !== true) throw new Error("Email is not verified by Google");
    return { sub: String(c.sub), email: String(c.email).trim().toLowerCase(), name: c.name ? String(c.name) : undefined };
  }

  private async fetchKeys(): Promise<Jwk[]> {
    if (this.cache && this.cache.until > Date.now()) return this.cache.keys;
    const res = await fetch(CERTS_URL);
    if (!res.ok) throw new Error(`Google keys responded ${res.status}`);
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1] ?? 3600);
    const keys = ((await res.json()) as { keys: Jwk[] }).keys;
    this.cache = { keys, until: Date.now() + maxAge * 1000 };
    return keys;
  }
}
