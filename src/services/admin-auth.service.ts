import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { compare } from "bcrypt";
import { randomBytes } from "crypto";
import type { CookieOptions, Request, Response } from "express";
import { Repository } from "typeorm";

import {
  AdminAuditLogEntity,
  AdminBackupCodeEntity,
  UserEntity,
} from "@entities";
import {
  ADMIN_ABSOLUTE_SECONDS,
  ADMIN_COOKIE,
  ADMIN_IDLE_SECONDS,
  ADMIN_LOCK_SECONDS,
  ADMIN_MAX_ATTEMPTS,
  ADMIN_TRUST_COOKIE,
  ADMIN_TRUST_SECONDS,
  AuthPayload,
  decryptSecret,
  encryptSecret,
  generateBackupCodes,
  generateTotpSecret,
  hashBackupCode,
  otpauthUrl,
  verifyTotp,
} from "@utils/auth";

import { RedisService } from "./redis.service";

/** Moderators (level 2) and admins (level 10) may use the panel. */
export const ADMIN_MIN_LEVEL = 2;

type Ticket = { userId: number; stage: "mfa" | "setup"; secret?: string };
type AdminSession = { userId: number; createdAt: number };

// a hash that never matches, so an unknown login costs the same time as a wrong password
const DUMMY_HASH = "$2b$10$KXVXAtbO.RNswcgzlbrUJe0KwmoJH.66TcIzL3qYBQV74tpZQWnLa";

export const adminCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.COOKIE_SECURE === "true",
  maxAge: ADMIN_IDLE_SECONDS * 1000,
});

const clientIp = (req: Request): string =>
  (req.ip || req.socket?.remoteAddress || "").slice(0, 64);

/**
 * Admin panel sign-in: password → TOTP (or first-time setup) → an `admin_session`
 * cookie that is separate from the game login. The session lives in Redis with
 * a 30 min idle timeout and a 12 h absolute limit.
 */
@Injectable()
export class AdminAuthService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(AdminBackupCodeEntity)
    private readonly backupCodes: Repository<AdminBackupCodeEntity>,
    @InjectRepository(AdminAuditLogEntity)
    private readonly audit: Repository<AdminAuditLogEntity>,
    private readonly redis: RedisService,
  ) {}

  async log(req: Request, action: string, userId?: number | null, resource?: string) {
    try {
      await this.audit.insert({
        userId: userId ?? null,
        action,
        resource: resource?.slice(0, 255) ?? null,
        ip: clientIp(req),
        userAgent: String(req.headers["user-agent"] ?? "").slice(0, 255),
      });
    } catch {
      // the audit trail must never break the request itself
    }
  }

  // ---- rate limit: 5 failures per 15 min for an IP + login -------------------

  private failKey(req: Request, login: string) {
    return `admin:fail:${clientIp(req)}:${login.toLowerCase()}`;
  }

  private async assertNotLocked(req: Request, login: string) {
    const key = this.failKey(req, login);
    const failures = (await this.redis.get<number>(key)) ?? 0;
    if (failures >= ADMIN_MAX_ATTEMPTS) {
      const left = Math.max(await this.redis.ttl(key), 0);
      throw new HttpException(
        { message: "Too many attempts", code: "LOCKED", retryAfter: left },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async fail(req: Request, login: string, userId?: number) {
    const key = this.failKey(req, login);
    const n = await this.redis.incr(key, ADMIN_LOCK_SECONDS);
    // the redis wrapper stores JSON; a counter written by incr is a plain number string
    await this.log(req, "login:fail", userId, login);
    return n;
  }

  private async clearFailures(req: Request, login: string) {
    await this.redis.delete(this.failKey(req, login));
  }

  // ---- step 1: password -------------------------------------------------------

  async login(req: Request, res: Response, username: string, password: string) {
    await this.assertNotLocked(req, username);

    const user = await this.users
      .createQueryBuilder("u")
      .addSelect("u.totpSecret")
      .leftJoinAndSelect("u.type", "type")
      .where("u.username = :username", { username })
      .getOne();

    const ok = await compare(password, user?.password ?? DUMMY_HASH);
    if (!user || !ok) {
      const n = await this.fail(req, username, user?.id);
      throw new HttpException(
        {
          message: "Invalid login or password",
          code: "INVALID_CREDENTIALS",
          attemptsLeft: Math.max(ADMIN_MAX_ATTEMPTS - n, 0),
        },
        HttpStatus.UNAUTHORIZED,
      );
    }

    if ((user.type?.level ?? 0) < ADMIN_MIN_LEVEL) {
      await this.log(req, "login:denied", user.id, username);
      throw new HttpException(
        { message: "No access", code: "NO_ACCESS", level: user.type?.level ?? 0 },
        HttpStatus.FORBIDDEN,
      );
    }

    const enabled = user.totpEnabled && !!user.totpSecret;

    // "trust this device": a recent 2FA on this browser skips the code
    const trusted = req.cookies?.[ADMIN_TRUST_COOKIE];
    if (enabled && typeof trusted === "string") {
      const owner = await this.redis.get<number>(`admin:trust:${trusted}`);
      if (owner === user.id) {
        await this.clearFailures(req, username);
        return { mfa: "trusted" as const, ...(await this.openSession(req, res, user)) };
      }
    }

    const ticket = randomBytes(24).toString("hex");
    await this.redis.set(
      `admin:ticket:${ticket}`,
      { userId: user.id, stage: enabled ? "mfa" : "setup" } as Ticket,
      5 * 60,
    );
    return { mfa: enabled ? ("required" as const) : ("setup" as const), ticket };
  }

  private async takeTicket(ticket: string, stage: Ticket["stage"]) {
    const data = await this.redis.get<Ticket>(`admin:ticket:${ticket}`);
    if (!data || data.stage !== stage) {
      throw new HttpException(
        { message: "The sign-in step has expired", code: "TICKET_EXPIRED" },
        HttpStatus.UNAUTHORIZED,
      );
    }
    return data;
  }

  // ---- step 2: TOTP or a backup code -------------------------------------------

  async totp(
    req: Request,
    res: Response,
    dto: { ticket: string; code?: string; backupCode?: string; trust?: boolean },
  ) {
    const data = await this.takeTicket(dto.ticket, "mfa");
    const user = await this.users
      .createQueryBuilder("u")
      .addSelect("u.totpSecret")
      .leftJoinAndSelect("u.type", "type")
      .where("u.id = :id", { id: data.userId })
      .getOne();
    await this.assertNotLocked(req, user?.username ?? String(data.userId));

    let valid = false;
    if (user?.totpSecret && dto.code) {
      valid = verifyTotp(decryptSecret(user.totpSecret), dto.code);
    } else if (dto.backupCode) {
      const row = await this.backupCodes.findOne({
        where: { userId: data.userId, codeHash: hashBackupCode(dto.backupCode) },
      });
      if (row && !row.usedAt) {
        await this.backupCodes.update(row.id, { usedAt: new Date() });
        valid = true;
      }
    }

    if (!valid) {
      const n = await this.fail(req, user?.username ?? String(data.userId), data.userId);
      throw new HttpException(
        {
          message: "Invalid code",
          code: "INVALID_CODE",
          attemptsLeft: Math.max(ADMIN_MAX_ATTEMPTS - n, 0),
        },
        HttpStatus.UNAUTHORIZED,
      );
    }

    await this.redis.delete(`admin:ticket:${dto.ticket}`);
    await this.clearFailures(req, user.username);
    if (dto.trust) {
      const token = randomBytes(32).toString("hex");
      await this.redis.set(`admin:trust:${token}`, user.id, ADMIN_TRUST_SECONDS);
      res.cookie(ADMIN_TRUST_COOKIE, token, {
        ...adminCookieOptions(),
        maxAge: ADMIN_TRUST_SECONDS * 1000,
      });
    }
    return this.openSession(req, res, user);
  }

  // ---- first sign-in: set up the authenticator -----------------------------------

  async setupStart(ticket: string) {
    const data = await this.takeTicket(ticket, "setup");
    const user = await this.users.findOne({ where: { id: data.userId } });
    const secret = generateTotpSecret();
    await this.redis.set(
      `admin:ticket:${ticket}`,
      { ...data, secret } as Ticket,
      5 * 60,
    );
    return { secret, otpauthUrl: otpauthUrl(user?.username ?? "admin", secret) };
  }

  async setupConfirm(req: Request, res: Response, ticket: string, code: string) {
    const data = await this.takeTicket(ticket, "setup");
    if (!data.secret || !verifyTotp(data.secret, code)) {
      throw new HttpException(
        { message: "Invalid code", code: "INVALID_CODE" },
        HttpStatus.UNAUTHORIZED,
      );
    }
    await this.users.update(data.userId, {
      totpSecret: encryptSecret(data.secret),
      totpEnabled: true,
    });
    await this.backupCodes.delete({ userId: data.userId });
    const codes = generateBackupCodes(8);
    await this.backupCodes.insert(
      codes.map((c) => ({ userId: data.userId, codeHash: hashBackupCode(c) })),
    );
    await this.redis.delete(`admin:ticket:${ticket}`);
    await this.log(req, "2fa:enabled", data.userId);

    // the session opens right away; the codes are shown once on the next screen
    const user = await this.users.findOne({ where: { id: data.userId } });
    await this.openSession(req, res, user);
    return { backupCodes: codes };
  }

  // ---- session --------------------------------------------------------------------

  private async openSession(req: Request, res: Response, user: UserEntity) {
    const sid = randomBytes(32).toString("hex");
    await this.redis.set(
      `admin:sess:${sid}`,
      { userId: user.id, createdAt: Date.now() } as AdminSession,
      ADMIN_IDLE_SECONDS,
    );
    // a session cookie: it ends with the browser; the server enforces 30 min idle / 12 h total
    res.cookie(ADMIN_COOKIE, sid, { ...adminCookieOptions(), maxAge: undefined });
    await this.log(req, "login", user.id);
    return { statusCode: 200, data: { user: this.publicUser(user) } };
  }

  private publicUser(user: UserEntity) {
    const { password, totpSecret, ...rest } = user as UserEntity & { password?: string };
    void password;
    void totpSecret;
    return rest;
  }

  /** The signed-in admin of a request, or null. Slides the idle timeout. */
  async resolve(req: Request): Promise<AuthPayload | null> {
    const sid = req.cookies?.[ADMIN_COOKIE];
    if (!sid || typeof sid !== "string") return null;
    const key = `admin:sess:${sid}`;
    const session = await this.redis.get<AdminSession>(key);
    if (!session) return null;
    if (Date.now() - session.createdAt > ADMIN_ABSOLUTE_SECONDS * 1000) {
      await this.redis.delete(key);
      return null;
    }
    const user = await this.users.findOne({ where: { id: session.userId } });
    if (!user || (user.type?.level ?? 0) < ADMIN_MIN_LEVEL) {
      await this.redis.delete(key);
      return null;
    }
    await this.redis.expire(key, ADMIN_IDLE_SECONDS);
    return { sub: { id: user.id, level: user.type?.level ?? 0 } };
  }

  async me(userId: number) {
    const user = await this.users.findOne({ where: { id: userId } });
    return { statusCode: 200, data: { user: this.publicUser(user) } };
  }

  async logout(req: Request, res: Response) {
    const sid = req.cookies?.[ADMIN_COOKIE];
    if (sid) {
      const session = await this.redis.get<AdminSession>(`admin:sess:${sid}`);
      await this.redis.delete(`admin:sess:${sid}`);
      await this.log(req, "logout", session?.userId);
    }
    res.clearCookie(ADMIN_COOKIE, { ...adminCookieOptions(), maxAge: undefined });
    return { statusCode: 200 };
  }
}
