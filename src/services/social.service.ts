import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { Server } from "socket.io";

import { UserEntity } from "@entities";
import { RedisService } from "./redis.service";
import { GameError } from "./game.types";

export const sessionKey = (userId: number) => `client:${userId}`;

export interface UserCard {
  id: number;
  username: string;
  color: string;
  avatar: string | null;
}

const INVITE_TTL_SECONDS = 300;
const INVITE_COOLDOWN_SECONDS = 10;

/**
 * Everything that is about people rather than a game: personal socket rooms,
 * push notifications, friends' presence, blocks and room invites.
 */
@Injectable()
export class SocialService {
  private server: Server;

  constructor(
    private readonly redis: RedisService,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  bindServer(server: Server) {
    this.server = server;
  }

  static userRoom(userId: number) {
    return `user:${userId}`;
  }

  /** Sends an event to every open tab of one user. */
  toUser(userId: number, event: string, payload: object = {}) {
    this.server?.to(SocialService.userRoom(userId)).emit(event, payload);
  }

  async card(userId: number): Promise<UserCard | null> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) {
      return null;
    }
    return {
      id: user.id,
      username: user.username,
      color: user.color,
      avatar: user.avatar?.path ?? null,
    };
  }

  // -------------------------------------------------------------- relations

  /** True when either of the two users has blocked the other. */
  async isBlockedBetween(a: number, b: number): Promise<boolean> {
    const rows = await this.userRepo.query(
      `SELECT 1 FROM block_entity
        WHERE ("user" = $1 AND "block" = $2) OR ("user" = $2 AND "block" = $1)
        LIMIT 1`,
      [a, b],
    );
    return rows.length > 0;
  }

  async areFriends(a: number, b: number): Promise<boolean> {
    const rows = await this.userRepo.query(
      `SELECT 1 FROM friend_entity WHERE "user" = $1 AND "friend" = $2 LIMIT 1`,
      [a, b],
    );
    return rows.length > 0;
  }

  async friendIds(userId: number): Promise<number[]> {
    const rows = await this.userRepo.query(
      `SELECT "friend" FROM friend_entity WHERE "user" = $1`,
      [userId],
    );
    return rows.map((row: { friend: number }) => Number(row.friend));
  }

  // --------------------------------------------------------------- presence

  isOnline(userId: number): Promise<boolean> {
    return this.redis.exists(sessionKey(userId));
  }

  async onlineFriendIds(userId: number): Promise<number[]> {
    const ids = await this.friendIds(userId);
    const online = await Promise.all(ids.map((id) => this.isOnline(id)));
    return ids.filter((_, index) => online[index]);
  }

  async announcePresence(userId: number, online: boolean) {
    for (const friendId of await this.friendIds(userId)) {
      this.toUser(friendId, "friend:presence", { userId, online });
    }
  }

  // ---------------------------------------------------------------- invites

  async invite(
    from: UserCard,
    code: string,
    targetId: number,
    closeRoom: boolean,
  ) {
    if (!Number.isInteger(targetId) || targetId === from.id) {
      throw new GameError("INVALID");
    }
    if (!(await this.areFriends(from.id, targetId))) {
      throw new GameError("NOT_FRIENDS");
    }
    if (await this.isBlockedBetween(from.id, targetId)) {
      throw new GameError("BLOCKED");
    }
    if (!(await this.isOnline(targetId))) {
      throw new GameError("USER_OFFLINE");
    }
    const cooldown = `invite-cd:${from.id}:${targetId}`;
    if (await this.redis.exists(cooldown)) {
      throw new GameError("INVITE_COOLDOWN");
    }
    await this.redis.set(cooldown, 1, INVITE_COOLDOWN_SECONDS);
    await this.redis.set(
      `invite:${targetId}:${code}`,
      { fromId: from.id, at: Date.now() },
      INVITE_TTL_SECONDS,
    );
    this.toUser(targetId, "invite:received", { from, code, closeRoom });
  }

  hasInvite(userId: number, code: string): Promise<boolean> {
    return this.redis.exists(`invite:${userId}:${code}`);
  }

  /** Removes the invite and returns who sent it, if there was one. */
  async consumeInvite(userId: number, code: string): Promise<number | null> {
    const key = `invite:${userId}:${code}`;
    const invite = await this.redis.get<{ fromId: number }>(key);
    if (!invite) {
      return null;
    }
    await this.redis.delete(key);
    return invite.fromId;
  }

  async declineInvite(userId: number, code: string) {
    const fromId = await this.consumeInvite(userId, code);
    if (fromId) {
      this.toUser(fromId, "invite:declined", { userId, code });
    }
  }
}
