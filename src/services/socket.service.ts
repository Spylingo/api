import { canPlay } from "./account.rules";
import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { parse } from "cookie";
import { Repository } from "typeorm";
import { Server, Socket } from "socket.io";

import { UserEntity } from "@entities";
import { RedisService } from "./redis.service";
import { sessionKey } from "./social.service";
import { ACCESS_COOKIE } from "@utils/auth";
import { AuthSessionService } from "./auth-session.service";
import { SessionUser } from "./game.service";

@Injectable()
export class SocketService {
  constructor(
    private readonly redisService: RedisService,
    private readonly authSession: AuthSessionService,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
  ) {}

  /**
   * socket.io middleware: the access JWT issued by /auth travels in the
   * httpOnly `access_token` cookie of the handshake request and is verified
   * like AuthGuard does. The user id always comes from the token, never from
   * the client. An expired token is rejected; the client then refreshes it
   * over HTTP (GET /auth/me) and reconnects.
   */
  async authenticate(socket: Socket): Promise<SessionUser> {
    const cookies = parse(socket.handshake.headers.cookie ?? "");
    const payload = this.authSession.verifyAccess(cookies[ACCESS_COOKIE]);
    if (!payload) {
      throw new Error("unauthorized");
    }
    const id = payload.sub.id;

    const user = await this.userRepository.findOne({ where: { id } });
    if (!user || !canPlay(user)) {
      throw new Error("unauthorized");
    }

    return {
      id: user.id,
      username: user.username,
      color: user.color,
      avatar: user.avatar?.path ?? null,
      guest: user.type?.type === "guest",
    };
  }

  /** One live connection per user: a newer one replaces the older. */
  async registerSession(socket: Socket, server: Server): Promise<void> {
    const key = sessionKey(socket.data.user.id);
    const previousId = await this.redisService.get<string>(key);
    await this.redisService.set(key, socket.id);

    if (previousId && previousId !== socket.id) {
      const previous = server.sockets.sockets.get(previousId);
      previous?.emit("session:replaced");
      previous?.disconnect(true);
    }
  }

  /** Returns true when the closed socket was still the user's current one. */
  async unregisterSession(socket: Socket): Promise<boolean> {
    const userId = socket.data.user?.id;
    if (!userId) {
      return false;
    }
    const key = sessionKey(userId);
    const current = await this.redisService.get<string>(key);
    if (current !== socket.id) {
      return false;
    }
    await this.redisService.delete(key);
    return true;
  }
}
