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
