export const ACCESS_COOKIE = "access_token";
export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;

/** What the access token carries and what handlers receive as the current user. */
export type AuthPayload = {
  sub: { id: number; level: number };
};

declare module "express-session" {
  interface SessionData {
    refreshToken?: string;
  }
}

export const ADMIN_COOKIE = "admin_session";
export const ADMIN_IDLE_SECONDS = 30 * 60;
export const ADMIN_ABSOLUTE_SECONDS = 12 * 60 * 60;
export const ADMIN_TRUST_SECONDS = 12 * 60 * 60;
export const ADMIN_TRUST_COOKIE = "admin_trust";
export const ADMIN_MAX_ATTEMPTS = 5;
export const ADMIN_LOCK_SECONDS = 15 * 60;
export * from "./totp";
