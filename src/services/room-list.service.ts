import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { RoomEntity } from "@entities";
import { ListRoomDto } from "@dto/room";
import { RedisService } from "./redis.service";
import { SocialService } from "./social.service";
import { GameState } from "./game.types";
import { maxPlayersFor } from "./game.rules";
import {
  freeSeats,
  MAX_FRIENDS_SHOWN,
  RoomListItem,
  RoomListQuery,
  selectRooms,
} from "./room-list.util";

const toNumber = (value?: string) =>
  value === undefined ? undefined : Number(value);

/** Rooms that are still in the lobby, as seen by one signed-in user. */
@Injectable()
export class RoomListService {
  constructor(
    private readonly redis: RedisService,
    private readonly social: SocialService,
    @InjectRepository(RoomEntity)
    private readonly roomRepo: Repository<RoomEntity>,
  ) {}

  static parse(dto: ListRoomDto): RoomListQuery {
    return {
      search: dto.search,
      sort: dto.sort ?? "occupancy",
      order: dto.order ?? "desc",
      onlyOpen: dto.onlyOpen === "true",
      onlyFree: dto.onlyFree === "true",
      onlyFriends: dto.onlyFriends === "true",
      languageId: toNumber(dto.languageId),
      countWords: toNumber(dto.countWords),
      categoryId: toNumber(dto.categoryId),
      page: Math.max(1, toNumber(dto.page) ?? 1),
      limit: toNumber(dto.limit) ?? 10,
    };
  }

  async list(userId: number, dto: ListRoomDto) {
    const query = RoomListService.parse(dto);
    const keys = await this.redis.scanKeys("game:*");
    const states = (await this.redis.getMany<GameState>(keys)).filter(
      (state): state is GameState =>
        !!state && state.phase === "lobby" && !state.classId && !!state.players[state.creatorId],
    );

    // a room only counts while its row still exists; it also gives the age
    const created = new Map<string, string>();
    if (states.length) {
      const rows: { code: string; createdAt: Date }[] =
        await this.roomRepo.query(
          `SELECT code, "createdAt" FROM room_entity WHERE code = ANY($1)`,
          [states.map((state) => state.code)],
        );
      rows.forEach((row) =>
        created.set(row.code, new Date(row.createdAt).toISOString()),
      );
    }

    const [friendIds, blockedIds] = await Promise.all([
      this.social.friendIds(userId),
      this.blockedWith(userId),
    ]);
    const friends = new Set(friendIds);

    const items: RoomListItem[] = [];
    for (const state of states) {
      const createdAt = created.get(state.code);
      if (!createdAt || blockedIds.has(state.creatorId)) {
        continue;
      }
      const players = Object.values(state.players);
      const creator = state.players[state.creatorId];
      const inside = players.filter((p) => friends.has(p.id));
      const toPerson = (p: typeof creator) => ({
        id: p.id,
        username: p.username,
        color: p.color,
        avatar: p.avatar,
      });
      const teamsCount = state.settings.teamsCount ?? 2; // pre-multi-team lobbies
      const maxPlayers = maxPlayersFor(teamsCount);
      items.push({
        code: state.code,
        creator: toPerson(creator),
        teamsCount,
        maxPlayers,
        occupied: Math.min(players.length, maxPlayers),
        free: freeSeats(players.length, maxPlayers),
        full: players.length >= maxPlayers,
        closed: state.settings.closeRoom,
        isMine: !!state.players[userId],
        language: {
          id: state.settings.languageWords.id,
          lang: state.settings.languageWords.lang,
        },
        countWords: state.settings.countWords,
        categoryId: state.settings.categoryWords,
        createdAt,
        friendsInside: inside.slice(0, MAX_FRIENDS_SHOWN).map(toPerson),
        friendsTotal: inside.length,
      });
    }

    const { items: page, total } = selectRooms(items, query);
    return { items: page, total, page: query.page, limit: query.limit };
  }

  /** Users that blocked, or are blocked by, `userId`. */
  private async blockedWith(userId: number): Promise<Set<number>> {
    const rows: { user: number; block: number }[] = await this.roomRepo.query(
      `SELECT "user", "block" FROM block_entity WHERE "user" = $1 OR "block" = $1`,
      [userId],
    );
    return new Set(
      rows.map((row) =>
        Number(row.user) === userId ? Number(row.block) : Number(row.user),
      ),
    );
  }
}
