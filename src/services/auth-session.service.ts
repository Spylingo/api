import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { JwtService } from "@nestjs/jwt";
import { Repository } from "typeorm";
import type { CookieOptions, Request, Response } from "express";

import { UserEntity } from "@entities";
import { RedisService } from "./redis.service";
import { canPlay } from "./account.rules";
import {
  ACCESS_COOKIE,
  ACCESS_TTL_SECONDS,
  AuthPayload,
  REFRESH_TTL_SECONDS,
} from "@utils/auth";

export const accessCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.COOKIE_SECURE === "true",
  maxAge: ACCESS_TTL_SECONDS * 1000,
});

/**
 * Login state: a short-lived access JWT in an httpOnly cookie plus a
 * refresh JWT that never leaves the server (it lives in the Redis session).
 */
@Injectable()
export class AuthSessionService {
  constructor(
    private readonly jwtService: JwtService,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly redis: RedisService,
  ) {}

  /**
   * Ends every other login of the user (the session of `keepSessionId` stays).
   * Sessions are Redis keys `sess:<sid>` that hold the refresh token, whose `sub` is the user id.
   */
  async destroyOthers(userId: number, keepSessionId?: string): Promise<number> {
    let destroyed = 0;
    for (const key of await this.redis.scanKeys("sess:*")) {
      if (keepSessionId && key === `sess:${keepSessionId}`) continue;
      const data = await this.redis.get<{ refreshToken?: string }>(key);
      if (!data?.refreshToken) continue;
      let sub: number;
      try {
        sub = Number(
          this.jwtService.verify(data.refreshToken, { secret: process.env.PRIVATE_KEY }).sub,
        );
      } catch {
        continue;
      }
      if (sub === userId) {
        await this.redis.delete(key);
        destroyed++;
      }
    }
    return destroyed;
  }

  signAccess(user: UserEntity): string {
    const payload: AuthPayload = {
      sub: { id: user.id, level: user.type?.level ?? 0 },
    };
    return this.jwtService.sign(payload, {
      secret: process.env.PUBLIC_KEY,
      expiresIn: ACCESS_TTL_SECONDS,
    });
  }

  verifyAccess(token?: string): AuthPayload | null {
    if (!token) {
      return null;
    }
    try {
      const payload = this.jwtService.verify<AuthPayload>(token, {
        secret: process.env.PUBLIC_KEY,
      });
      return Number.isInteger(payload?.sub?.id) ? payload : null;
    } catch {
      return null;
    }
  }

  /** Starts a fresh session (new sid, protects against fixation) for the user. */
  async login(req: Request, res: Response, user: UserEntity): Promise<void> {
    await new Promise<void>((resolve, reject) =>
      req.session.regenerate((err) => (err ? reject(err) : resolve())),
    );
    req.session.refreshToken = this.jwtService.sign(
      { sub: user.id },
      { secret: process.env.PRIVATE_KEY, expiresIn: REFRESH_TTL_SECONDS },
    );
    res.cookie(ACCESS_COOKIE, this.signAccess(user), accessCookieOptions());
  }

  async logout(req: Request, res: Response): Promise<void> {
    await new Promise<void>((resolve) =>
      req.session ? req.session.destroy(() => resolve()) : resolve(),
    );
    res.clearCookie(ACCESS_COOKIE, { ...accessCookieOptions(), maxAge: undefined });
    res.clearCookie("sid");
  }

  /**
   * The current user for a request: the access cookie if it is still valid,
   * otherwise a new access token minted from the session's refresh token.
   */
  async resolve(req: Request, res: Response): Promise<AuthPayload | null> {
    const current = this.verifyAccess(req.cookies?.[ACCESS_COOKIE]);
    if (current) {
      return current;
    }

    const refreshToken = req.session?.refreshToken;
    if (!refreshToken) {
      return null;
    }

    let id: number;
    try {
      id = Number(
        this.jwtService.verify(refreshToken, { secret: process.env.PRIVATE_KEY })
          .sub,
      );
    } catch {
      await this.logout(req, res);
      return null;
    }

    const user = await this.userRepository.findOne({ where: { id } });
    if (!user || !canPlay(user)) {
      // gone, or (an old login) without a confirmed mailbox: back to sign-in, which leads to verify / migrate
      await this.logout(req, res);
      return null;
    }

    const accessToken = this.signAccess(user);
    res.cookie(ACCESS_COOKIE, accessToken, accessCookieOptions());
    return this.verifyAccess(accessToken);
  }
}
