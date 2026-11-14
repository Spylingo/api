import { Injectable, Logger } from "@nestjs/common";

/** Cloudflare Turnstile check. Without TURNSTILE_SECRET every token passes in dev, but never in production (a forgotten secret must not switch the IP limit off). */
@Injectable()
export class TurnstileService {
  private readonly logger = new Logger("Turnstile");

  async verify(token: string | undefined, ip?: string): Promise<boolean> {
    const secret = process.env.TURNSTILE_SECRET;
    if (!secret) {
      if (process.env.NODE_ENV === "production") {
        this.logger.error("TURNSTILE_SECRET is not set: every captcha is refused");
        return false;
      }
      return true;
    }
    if (!token) return false;
    try {
      const body = new URLSearchParams({ secret, response: token });
      if (ip) body.set("remoteip", ip);
      const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body,
      });
      const json = (await res.json()) as { success?: boolean };
      return json.success === true;
    } catch (e) {
      this.logger.error("siteverify failed", e as Error);
      return false;
    }
  }
}
