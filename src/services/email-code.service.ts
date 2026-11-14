import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { IsNull, MoreThan, Repository } from "typeorm";
import { EmailCodeEntity, EmailSendLogEntity } from "@entities";
import { codeMatches, generateCode, hashCode } from "./account.rules";

export const CODE_TTL_MS = 15 * 60_000;
export const MAX_ATTEMPTS = 5;
const RESEND_GAP_S = 60;
const HOUR_S = 3600;
const DAY_S = 86400;
const PER_HOUR = 5;
const PER_DAY = 10;

export type CodePurpose = "verify" | "reset";
export type CodeCheck = "ok" | "invalid" | "expired" | "locked";
export interface SendTarget {
  address?: string | null;
  nickname?: string | null;
  ip?: string | null;
}

/** One-time codes (only the hash is stored) and the limits on sending letters. */
@Injectable()
export class EmailCodeService {
  constructor(
    @InjectRepository(EmailCodeEntity) private readonly codes: Repository<EmailCodeEntity>,
    @InjectRepository(EmailSendLogEntity) private readonly sendLog: Repository<EmailSendLogEntity>,
  ) {}

  /** A fresh 6-digit code; every earlier live code of the same purpose is annulled. Returns the plain code for the letter. */
  async issue(userId: number, purpose: CodePurpose, now = new Date()): Promise<string> {
    await this.codes.update({ userId, purpose, consumedAt: IsNull() }, { consumedAt: now });
    const code = generateCode();
    await this.codes.save(
      this.codes.create({
        userId,
        purpose,
        codeHash: hashCode(code),
        expiresAt: new Date(now.getTime() + CODE_TTL_MS),
        attempts: 0,
        consumedAt: null,
      }),
    );
    return code;
  }

  async check(userId: number, purpose: CodePurpose, code: string, now = new Date()): Promise<CodeCheck> {
    const row = await this.codes.findOne({ where: { userId, purpose }, order: { id: "DESC" } });
    if (!row) return "invalid";
    if (row.attempts >= MAX_ATTEMPTS) return "locked";
    if (row.consumedAt) return "invalid";
    if (row.expiresAt.getTime() <= now.getTime()) return "expired";
    // Reserve the attempt first, atomically: parallel guesses cannot all read "0 tries so far".
    // Only the first MAX_ATTEMPTS reservations ever get compared with the code.
    await this.codes.increment({ id: row.id }, "attempts", 1);
    const fresh = await this.codes.findOne({ where: { userId, purpose }, order: { id: "DESC" } });
    if (!fresh || fresh.id !== row.id) return "invalid";
    if (fresh.attempts > MAX_ATTEMPTS) return "locked";
    if (codeMatches(code, row.codeHash)) {
      fresh.consumedAt = now;
      await this.codes.save(fresh);
      return "ok";
    }
    if (fresh.attempts >= MAX_ATTEMPTS) {
      fresh.consumedAt = now;
      await this.codes.save(fresh);
      return "locked";
    }
    return "invalid";
  }

  /**
   * Throws 429 `{retryAfter, captcha?}` when a letter may not go out yet:
   * once per 60 s, 5 per hour, 10 per day — per address, nickname and IP.
   * Over the IP limit the caller may retry with a solved captcha (`captchaOk`).
   */
  async assertCanSend(target: SendTarget, kind: string, captchaOk = false, now = new Date()): Promise<void> {
    void kind;
    const keys = ["address", "nickname", "ip"] as const;
    for (const key of keys) {
      const value = target[key];
      if (!value) continue;
      const rows = await this.sendLog.find({
        where: { [key]: value, createdAt: MoreThan(new Date(now.getTime() - DAY_S * 1000)) },
        order: { createdAt: "DESC" },
      });
      const retryAfter = this.waitSeconds(rows.map((r) => r.createdAt.getTime()), now.getTime());
      if (retryAfter > 0 && !(key === "ip" && captchaOk)) {
        throw new HttpException(
          { statusCode: 429, code: "TOO_MANY_EMAILS", message: "TOO_MANY_EMAILS", retryAfter, ...(key === "ip" ? { captcha: true } : {}) },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
  }

  async logSend(target: SendTarget, kind: string): Promise<void> {
    await this.sendLog.save(
      this.sendLog.create({
        address: target.address ?? null,
        nickname: target.nickname ?? null,
        ip: target.ip ?? null,
        kind,
      }),
    );
  }

  /** seconds until the next letter is allowed (0 = now); `times` newest first, within the last day */
  private waitSeconds(times: number[], now: number): number {
    let wait = 0;
    if (times.length) wait = Math.max(wait, Math.ceil((times[0] + RESEND_GAP_S * 1000 - now) / 1000));
    const hour = times.filter((t) => t > now - HOUR_S * 1000);
    if (hour.length >= PER_HOUR) wait = Math.max(wait, Math.ceil((hour[PER_HOUR - 1] + HOUR_S * 1000 - now) / 1000));
    if (times.length >= PER_DAY) wait = Math.max(wait, Math.ceil((times[PER_DAY - 1] + DAY_S * 1000 - now) / 1000));
    return Math.max(wait, 0);
  }
}
