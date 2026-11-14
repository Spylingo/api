import { createHash, randomInt, timingSafeEqual } from "crypto";

/** Pure account rules: normalisation, validation, one-time codes. */

export const NICKNAME_RE = /^[A-Za-z0-9_.]{3,20}$/;

export function normalizeEmail(s: string): string {
  return String(s ?? "").trim().toLowerCase();
}

export function isValidEmail(s: string): boolean {
  const e = normalizeEmail(s);
  return e.length <= 255 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
}

export function isValidNickname(s: string): boolean {
  return NICKNAME_RE.test(String(s ?? ""));
}

/** at least 8 characters, a letter and a digit */
export function isValidPassword(s: string): boolean {
  const p = String(s ?? "");
  return p.length >= 8 && p.length <= 100 && /\p{L}/u.test(p) && /\d/.test(p);
}

/** 0 weak · 1 ok · 2 good · 3 strong (for the strength meter) */
export function passwordStrength(s: string): 0 | 1 | 2 | 3 {
  const p = String(s ?? "");
  if (!isValidPassword(p)) return 0;
  let score = 1;
  if (p.length >= 11 && /[a-z]/.test(p) && /[A-Z]/.test(p)) score++;
  if (p.length >= 12 && /[^\p{L}\d]/u.test(p) && score >= 2) score++;
  return score as 1 | 2 | 3;
}

/** 6 digits, leading zeros kept */
export function generateCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function hashCode(code: string, salt = ""): string {
  return createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

export function codeMatches(code: string, hash: string, salt = ""): boolean {
  const a = Buffer.from(hashCode(String(code ?? ""), salt), "hex");
  const b = Buffer.from(String(hash ?? ""), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Three free-looking variants of a taken nickname (the caller still checks they are free). */
export function nicknameSuggestions(nick: string): string[] {
  const base = String(nick ?? "").replace(/[^A-Za-z0-9_.]/g, "").slice(0, 16) || "agent";
  const out = new Set<string>();
  while (out.size < 3) {
    const s = `${base}${randomInt(10, 1000)}`;
    if (isValidNickname(s) && s.toLowerCase() !== base.toLowerCase()) out.add(s);
  }
  return [...out];
}

export const UNVERIFIED_TTL_MS = 7 * 24 * 3600 * 1000;

/**
 * What the clean-up does with an account whose mailbox is still unconfirmed 7 days after it was attached:
 * a brand-new, never-played account is deleted; an older account (or one with play history) only loses the
 * pending email and goes back to the "add a mailbox" step.
 */
export function unverifiedAction(
  u: {
    type?: string;
    email?: string | null;
    emailVerifiedAt?: Date | null;
    emailSetAt?: Date | null;
    createdAt: Date;
    scores: number;
    wins: number;
    lose: number;
  },
  now: Date,
): "none" | "delete" | "clear" {
  if (u.type === "guest" || !u.email || u.emailVerifiedAt || !u.emailSetAt) return "none";
  if (now.getTime() - u.emailSetAt.getTime() < UNVERIFIED_TTL_MS) return "none";
  const playedOrOld = u.scores > 0 || u.wins > 0 || u.lose > 0 || u.createdAt.getTime() < u.emailSetAt.getTime() - 3600_000;
  return playedOrOld ? "clear" : "delete";
}

/** The gate "no confirmed mailbox, no game": guests (and class students) play without one, accounts need it. */
export function canPlay(u: { type?: { type?: string } | null; emailVerifiedAt?: Date | null }): boolean {
  return u.type?.type === "guest" || !!u.emailVerifiedAt;
}
