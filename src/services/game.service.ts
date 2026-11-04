import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { Server } from "socket.io";

import {
  RoomEntity,
  RoomWordsEntity,
  UserEntity,
} from "@entities";
import { RoomStatus, WordType } from "@utils/constance";
import { RedisService } from "./redis.service";
import { RoomService } from "./room.service";
import { SocialService } from "./social.service";
import {
  CardState,
  EndReason,
  GameError,
  GameState,
  PlayerState,
  Role,
  RoomSettings,
  RoomView,
  SettingChange,
  TeamColor,
} from "./game.types";
import {
  aliveTeams,
  effectiveKind,
  lastStandingReason,
  maxPlayersFor,
  maxTeamsForWords,
  nextAliveTeam,
  rotateTo,
} from "./game.rules";

const MAX_AGENTS = 5; // plus one leader: a team seats up to 6
const MIN_TEAM_SIZE = 2;
const RECONNECT_GRACE_MS = 30_000;
const MAX_CLUE_LENGTH = 30;
const ROOMS_CHANGED_DEBOUNCE_MS = 500;
const LEGACY_TEAMS: TeamColor[] = ["red", "blue"];

export interface SessionUser {
  id: number;
  username: string;
  color: string;
  avatar: string | null;
  guest?: boolean;
}

@Injectable()
export class GameService {
  private readonly logger = new Logger("GameService");
  private server: Server;

  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly turnTimers = new Map<string, NodeJS.Timeout>();
  private readonly leaveTimers = new Map<string, NodeJS.Timeout>();
  private roomsChangedTimer?: NodeJS.Timeout;

  constructor(
    private readonly redis: RedisService,
    private readonly roomService: RoomService,
    private readonly social: SocialService,
    @InjectRepository(RoomEntity)
    private readonly roomRepo: Repository<RoomEntity>,
    @InjectRepository(RoomWordsEntity)
    private readonly roomWordsRepo: Repository<RoomWordsEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  bindServer(server: Server) {
    this.server = server;
  }

  /** Socket.IO room of the clients that have the rooms catalog open. */
  static readonly ROOMS_WATCHERS = "rooms:watchers";

  static socketRoom(code: string) {
    return `room:${code}`;
  }

  // ---------------------------------------------------------------- storage

  private key(code: string) {
    return `game:${code}`;
  }

  /** Serialises every read-modify-write cycle of one room. */
  private async withRoom<T>(code: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(code) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(fn);
    this.locks.set(code, next);
    try {
      return await next;
    } finally {
      if (this.locks.get(code) === next) {
        this.locks.delete(code);
      }
    }
  }

  private async load(code: string): Promise<GameState> {
    const cached = await this.redis.get<GameState>(this.key(code));
    if (cached) {
      cached.requests ??= [];
      cached.banned ??= [];
      cached.paused ??= false;
      cached.pausedLeft ??= null;
      cached.cardVotes ??= {};
      cached.endVotes ??= [];
      // games cached before rooms could have more than two teams
      cached.teams ??= [...LEGACY_TEAMS];
      cached.eliminations ??= [];
      cached.order ??=
        cached.phase === "lobby" || !cached.firstTeam
          ? []
          : rotateTo(cached.teams, cached.firstTeam);
      if (cached.settings) {
        cached.settings.teamsCount ??= cached.teams.length;
      }
      // the room row can be removed behind our back (admin, REST delete)
      const rows = await this.roomRepo.query(
        `SELECT 1 FROM room_entity WHERE id = $1`,
        [cached.roomId],
      );
      if (rows.length === 0) {
        this.clearTimers(code);
        await this.redis.delete(this.key(code));
        this.server
          ?.to(GameService.socketRoom(code))
          .emit("room:closed", { code });
        throw new GameError("ROOM_NOT_FOUND");
      }
      this.ensureTimer(cached);
      return cached;
    }
    const state = await this.buildState(code);
    await this.save(state);
    return state;
  }

  private async save(state: GameState) {
    await this.redis.set(this.key(state.code), state);
    this.notifyRoomsChanged();
  }

  /** Tells the open rooms catalog to refetch; bursts collapse into one event. */
  private notifyRoomsChanged() {
    if (this.roomsChangedTimer) {
      return;
    }
    this.roomsChangedTimer = setTimeout(() => {
      this.roomsChangedTimer = undefined;
      this.server?.to(GameService.ROOMS_WATCHERS).emit("rooms:changed");
    }, ROOMS_CHANGED_DEBOUNCE_MS);
  }

  private async buildState(code: string): Promise<GameState> {
    const room = await this.roomRepo.findOne({
      where: { code },
      relations: [
          "teams",
          "roomWords",
          "roomWords.words.languages",
          "roomWords.team",
        ],
    });
    if (!room) {
      throw new GameError("ROOM_NOT_FOUND");
    }
    const extra = await this.loadExtra(room.id);

    const state: GameState = {
      code,
      roomId: room.id,
      creatorId: extra.creator,
      phase: "lobby",
      turnTeam: null,
      firstTeam: null,
      deadline: null,
      paused: false,
      pausedLeft: null,
      requests: [],
      banned: [],
      players: {},
      cards: [],
      clues: [],
      settings: undefined as unknown as RoomSettings,
      winner: null,
      reason: null,
      endedBy: null,
      endedCardId: null,
      cardVotes: {},
      endVotes: [],
      teams: [],
      order: [],
      eliminations: [],
    };
    this.applyRoom(state, room, extra, true);
    // A room whose game was already finished starts a new lobby.
    if (extra.status === RoomStatus.END) {
      await this.setStatus(room.id, RoomStatus.START);
    }
    return state;
  }

  private async loadExtra(roomId: number) {
    const [row] = await this.roomRepo.query(
      `SELECT r.creator, r.status, r."categoryWords" AS category,
              r."countWords" AS count, r."teamsCount" AS teams
         FROM room_entity r
        WHERE r.id = $1`,
      [roomId],
    );
    const categoryTexts = await this.roomRepo.query(
      `SELECT wl."language" AS l, wl.text AS t
         FROM category_word_entity c
         JOIN words_language_entity wl ON wl."word" = c."word"
        WHERE c.id = $1`,
      [row.category],
    );
    return {
      categoryTexts: categoryTexts.map((r: { l: number; t: string }) => ({
        l: Number(r.l),
        t: r.t,
      })),
      creator: Number(row.creator),
      status: row.status as RoomStatus,
      category: Number(row.category),
      count: Number(row.count),
      teams: Number(row.teams ?? 2),
    };
  }

  private applyRoom(
    state: GameState,
    room: RoomEntity,
    extra: Awaited<ReturnType<GameService["loadExtra"]>>,
    withCards: boolean,
  ) {
    const lang = (l: any) =>
      l ? { id: l.id, lang: l.lang, language: l.language } : null;
    const r: any = room;
    state.settings = {
      countWords: extra.count,
      categoryWords: extra.category,
      categoryTexts: extra.categoryTexts,
      languageWords: lang(r.languageWords),
      translationWords: lang(r.translationWords),
      translationCard: r.translationCard,
      closeRoom: r.closeRoom,
      password: r.password ?? null,
      timeForStart: r.timeForStart,
      timeForBreak: r.timeForBreak,
      timeForRound: r.timeForRound,
      timeForGuess: r.timeForGuess,
      teamsCount: extra.teams,
    };
    const roomTeams = [...(r.teams ?? [])].sort(
      (a: any, b: any) => a.id - b.id,
    );
    state.teams = roomTeams.map((team: any) => team.color as TeamColor);
    if (!withCards) {
      return;
    }
    const colorByTeam = new Map<number, TeamColor>();
    for (const team of roomTeams) {
      colorByTeam.set(team.id, team.color);
    }
    state.cards = [...(r.roomWords ?? [])]
      .sort((a: any, b: any) => a.id - b.id)
      .map((rw: any): CardState => {
        const type = rw.typeWords;
        const kind =
          type === WordType.REMOVE
            ? "assassin"
            : type === WordType.SKIP
              ? "neutral"
              : colorByTeam.get(Number(rw.team?.id ?? rw.team));
        return {
          id: rw.id,
          texts: (rw.words?.languages ?? []).map((wl: any) => ({
            l: wl.language?.id ?? wl.language,
            t: wl.text,
          })),
          kind,
          revealed: !!rw.guessWord,
        };
      });
  }

  // ----------------------------------------------------------------- views

  private remaining(state: GameState, team: TeamColor) {
    return state.cards.filter((c) => c.kind === team && !c.revealed).length;
  }

  private eliminated(state: GameState): TeamColor[] {
    return state.eliminations.map((e) => e.team);
  }

  /** Turn order of the running game; falls back to the room teams. */
  private turnOrder(state: GameState): TeamColor[] {
    return state.order.length ? state.order : state.teams;
  }

  private alive(state: GameState): TeamColor[] {
    return aliveTeams(this.turnOrder(state), this.eliminated(state));
  }

  /** The queued settings for the clients; a new password is never sent, only that it changes. */
  private pendingView(state: GameState): Record<string, unknown> | null {
    const pending = state.pendingSettings;
    if (!pending || !Object.keys(pending).length) {
      return null;
    }
    const { password, ...rest } = pending;
    return "password" in pending ? { ...rest, password: true } : rest;
  }

  private viewFor(state: GameState, userId: number): RoomView {
    const me = state.players[userId];
    // The board is generated before the game starts and players may still change
    // roles in the lobby, so colours are only shown once seats are locked.
    const inRound = state.phase === "clue" || state.phase === "guess";
    const seesAll = state.phase === "ended" || (me?.role === "leader" && inRound);
    const { password, ...settings } = state.settings;
    return {
      code: state.code,
      phase: state.phase,
      turnTeam: state.turnTeam,
      deadline: state.deadline,
      paused: state.paused,
      pausedLeft: state.pausedLeft,
      requests: state.requests,
      serverTime: Date.now(),
      creatorId: state.creatorId,
      me: {
        id: userId,
        team: me?.team ?? null,
        role: me?.role ?? null,
      },
      settings: userId === state.creatorId ? { ...settings, password } : settings,
      pendingSettings: this.pendingView(state),
      players: Object.values(state.players).sort(
        (a, b) => a.joinedAt - b.joinedAt,
      ),
      cards: state.cards.map((c) => ({
        id: c.id,
        texts: c.texts,
        revealed: c.revealed,
        kind: c.revealed || seesAll ? c.kind : null,
      })),
      teams:
        state.phase === "lobby" || !state.order.length
          ? state.teams
          : state.order,
      eliminations: state.eliminations,
      maxPlayers: maxPlayersFor(state.settings.teamsCount),
      score: Object.fromEntries(
        state.teams.map((team) => [team, this.remaining(state, team)]),
      ),
      clues: state.clues,
      winner: state.winner,
      reason: state.reason,
      endedBy: state.endedBy ?? null,
      endedCardId: state.endedCardId ?? null,
      cardVotes: state.cardVotes,
      endVotes: state.endVotes,
    };
  }

  async getView(code: string, userId: number): Promise<RoomView> {
    return this.withRoom(code, async () =>
      this.viewFor(await this.load(code), userId),
    );
  }

  private async broadcast(state: GameState) {
    if (!this.server) {
      return;
    }
    const sockets = await this.server
      .in(GameService.socketRoom(state.code))
      .fetchSockets();
    for (const socket of sockets) {
      const userId = Number(socket.data.user?.id);
      socket.emit("room:state", this.viewFor(state, userId));
    }
  }

  private emitEvent(code: string, type: string, payload: object = {}) {
    this.server
      ?.to(GameService.socketRoom(code))
      .emit("room:event", { type, ...payload });
  }

  /** Loads, mutates, persists and broadcasts one room atomically. */
  private async mutate<T>(
    code: string,
    fn: (state: GameState) => Promise<T> | T,
  ): Promise<T> {
    return this.withRoom(code, async () => {
      const state = await this.load(code);
      const result = await fn(state);
      if (!(await this.redis.get(this.key(code)))) {
        // room was destroyed inside fn
        return result;
      }
      await this.save(state);
      this.ensureTimer(state);
      await this.broadcast(state);
      return result;
    });
  }

  // ---------------------------------------------------------------- timers

  private ensureTimer(state: GameState) {
    const existing = this.turnTimers.get(state.code);
    if (existing) {
      clearTimeout(existing);
      this.turnTimers.delete(state.code);
    }
    if (
      !state.deadline ||
      (state.phase !== "clue" && state.phase !== "guess")
    ) {
      return;
    }
    const deadline = state.deadline;
    const timer = setTimeout(
      () => {
        this.turnTimers.delete(state.code);
        this.onTurnTimeout(state.code, deadline).catch((e) =>
          this.logger.error(`Turn timeout failed: ${e?.message}`),
        );
      },
      Math.max(0, deadline - Date.now()),
    );
    this.turnTimers.set(state.code, timer);
  }

  private async onTurnTimeout(code: string, deadline: number) {
    await this.mutate(code, (state) => {
      if (
        state.deadline !== deadline ||
        (state.phase !== "clue" && state.phase !== "guess")
      ) {
        return;
      }
      this.emitEvent(code, "turn:timeout", {
        team: state.turnTeam,
        phase: state.phase,
      });
      this.switchTurn(state);
    });
  }

  private clearTimers(code: string) {
    clearTimeout(this.turnTimers.get(code));
    this.turnTimers.delete(code);
    for (const [key, timer] of this.leaveTimers) {
      if (key.startsWith(`${code}:`)) {
        clearTimeout(timer);
        this.leaveTimers.delete(key);
      }
    }
  }

  // ---------------------------------------------------------------- helpers

  private player(state: GameState, userId: number): PlayerState {
    const player = state.players[userId];
    if (!player) {
      throw new GameError("NOT_IN_ROOM");
    }
    return player;
  }

  private teamMembers(state: GameState, team: TeamColor) {
    return Object.values(state.players).filter((p) => p.team === team);
  }

  /** Passes the turn to the next team still in the game. */
  private switchTurn(state: GameState) {
    const next = nextAliveTeam(
      this.turnOrder(state),
      this.eliminated(state),
      state.turnTeam,
    );
    if (next) {
      state.turnTeam = next;
    }
    state.cardVotes = {};
    state.endVotes = [];
    state.phase = "clue";
    const left = state.settings.timeForBreak * 1000;
    if (state.paused) {
      // the turn can pass while paused (a team fell apart): keep the clock stopped
      state.pausedLeft = left;
      state.deadline = null;
    } else {
      state.deadline = Date.now() + left;
    }
  }

  /**
   * Knocks `team` out of the running game. Ends the game when at most one team
   * is left, otherwise passes the turn on if it was this team's.
   * Returns true when the game ended.
   */
  private async eliminate(
    state: GameState,
    team: TeamColor,
    cardId: number | null,
    userId: number | null,
  ): Promise<boolean> {
    if (this.eliminated(state).includes(team)) {
      return false;
    }
    state.eliminations.push({ team, cardId, userId });
    state.cardVotes = {};
    state.endVotes = [];
    this.emitEvent(state.code, "team:eliminated", { team, cardId, userId });
    const alive = this.alive(state);
    if (alive.length === 1) {
      await this.endGame(
        state,
        alive[0],
        lastStandingReason(state.teams.length, cardId !== null),
      );
      return true;
    }
    if (alive.length === 0) {
      await this.endGame(state, null, "abandoned");
      return true;
    }
    if (team === state.turnTeam) {
      this.switchTurn(state);
    }
    return false;
  }

  private async setStatus(roomId: number, status: RoomStatus) {
    await this.roomRepo.update(roomId, { status });
  }

  private async endGame(
    state: GameState,
    winner: TeamColor | null,
    reason: EndReason,
  ) {
    state.phase = "ended";
    state.winner = winner;
    state.reason = reason;
    state.deadline = null;
    state.paused = false;
    state.pausedLeft = null;
    await this.setStatus(state.roomId, RoomStatus.END);
    this.emitEvent(state.code, "game:ended", { winner, reason });
    await this.applyPendingSettings(state);

    if (winner) {
      for (const player of Object.values(state.players)) {
        if (!player.team) {
          continue;
        }
        await this.userRepo.increment(
          { id: player.id },
          player.team === winner ? "wins" : "lose",
          1,
        );
      }
    }
  }

  /** Settings the host queued during the game take effect now; a failing set is dropped. */
  private async applyPendingSettings(state: GameState) {
    const pending = state.pendingSettings;
    state.pendingSettings = null;
    if (!pending || !Object.keys(pending).length) {
      return;
    }
    try {
      await this.applySettings(state, state.code, state.creatorId, pending);
    } catch (e) {
      this.emitEvent(state.code, "settings:dropped", { actor: state.creatorId });
    }
  }

  /**
   * A team cannot go on without a leader and a guesser: it is eliminated.
   * When every team still in the game fell apart at once, the game is abandoned.
   */
  private async abortIfBroken(state: GameState) {
    if (state.phase !== "clue" && state.phase !== "guess") {
      return;
    }
    const alive = this.alive(state);
    const broken = alive.filter((team) => {
      const members = this.teamMembers(state, team);
      const hasLeader = members.some((m) => m.role === "leader");
      const hasGuesser = members.some((m) => m.role === "player");
      return !hasLeader || !hasGuesser;
    });
    if (broken.length === 0) {
      return;
    }
    if (broken.length === alive.length) {
      await this.endGame(state, null, "abandoned");
      return;
    }
    for (const team of broken) {
      if (await this.eliminate(state, team, null, null)) {
        return;
      }
    }
  }

  // ------------------------------------------------------------- membership

  async join(user: SessionUser, code: string, password?: string) {
    return this.withRoom(code, async () => {
      const state = await this.load(code);
      if (state.banned.includes(user.id)) {
        throw new GameError("BANNED");
      }
      const existing = state.players[user.id];
      let invitedBy: number | null = null;
      if (!existing) {
        // nobody in the room may have blocked this user, or been blocked by them
        for (const other of Object.values(state.players)) {
          if (await this.social.isBlockedBetween(user.id, other.id)) {
            throw new GameError("BLOCKED");
          }
        }
        if (
          user.id !== state.creatorId &&
          Object.keys(state.players).length >=
            maxPlayersFor(state.settings.teamsCount)
        ) {
          throw new GameError("ROOM_FULL");
        }
        const invited = await this.social.hasInvite(user.id, code);
        if (
          state.settings.closeRoom &&
          user.id !== state.creatorId &&
          !invited &&
          state.settings.password !== password
        ) {
          throw new GameError("WRONG_PASSWORD");
        }
        if (invited) {
          invitedBy = await this.social.consumeInvite(user.id, code);
        }
      }
      clearTimeout(this.leaveTimers.get(`${code}:${user.id}`));
      this.leaveTimers.delete(`${code}:${user.id}`);

      state.players[user.id] = existing
        ? { ...existing, ...user, online: true }
        : {
            ...user,
            team: null,
            role: null,
            online: true,
            ready: false,
            joinedAt: Date.now(),
          };
      await this.save(state);
      this.ensureTimer(state);
      if (invitedBy) {
        this.social.toUser(invitedBy, "invite:accepted", {
          userId: user.id,
          code,
        });
      }
      return { isNew: !existing };
    });
  }

  /** Checks that `userId` may invite `targetId` into the room; returns whether it is closed. */
  async assertCanInvite(code: string, userId: number, targetId: number) {
    return this.withRoom(code, async () => {
      const state = await this.load(code);
      this.player(state, userId);
      if (state.players[targetId]) {
        throw new GameError("ALREADY_IN_ROOM");
      }
      return state.settings.closeRoom;
    });
  }

  /** Called by the gateway after the socket has joined the socket.io room. */
  async announce(code: string, userId: number, isNew: boolean) {
    await this.mutate(code, (state) => {
      if (isNew) {
        this.emitEvent(code, "player:joined", { userId });
      }
      return state;
    });
  }

  /** Live rooms (codes) in which the user currently has a seat. */
  private async roomsOf(userId: number): Promise<string[]> {
    const keys = await this.redis.scanKeys("game:*");
    const found: string[] = [];
    for (const key of keys) {
      const state = await this.redis.get<GameState>(key);
      if (state?.players?.[userId]) {
        found.push(state.code);
      }
    }
    return found;
  }

  /** Whether `toId` already sits in a room that `fromId` is in (a merge has to wait). */
  async mergeBlocked(fromId: number, toId: number): Promise<boolean> {
    for (const code of await this.roomsOf(fromId)) {
      const state = await this.redis.get<GameState>(this.key(code));
      if (state?.players?.[toId]) {
        return true;
      }
    }
    return false;
  }

  /**
   * A guest signed into an existing account: the seat, role, ready flag, votes,
   * clues and host rights in every live room move to the account's id.
   */
  async transferUser(fromId: number, to: SessionUser) {
    if (await this.mergeBlocked(fromId, to.id)) {
      throw new GameError("MERGE_DEFERRED");
    }
    for (const code of await this.roomsOf(fromId)) {
      await this.mutate(code, (state) => {
        const player = state.players[fromId];
        if (!player) {
          return;
        }
        delete state.players[fromId];
        state.players[to.id] = {
          ...player,
          id: to.id,
          username: to.username,
          color: to.color,
          avatar: to.avatar,
        };
        if (state.creatorId === fromId) state.creatorId = to.id;
        state.banned = state.banned.map((id) => (id === fromId ? to.id : id));
        state.endVotes = state.endVotes.map((id) =>
          id === fromId ? to.id : id,
        );
        if (state.cardVotes[fromId] !== undefined) {
          state.cardVotes[to.id] = state.cardVotes[fromId];
          delete state.cardVotes[fromId];
        }
        state.requests = state.requests.map((r) =>
          r.userId === fromId ? { ...r, userId: to.id } : r,
        );
        state.clues = state.clues.map((c) =>
          c.userId === fromId ? { ...c, userId: to.id } : c,
        );
        state.eliminations = state.eliminations.map((e) =>
          e.userId === fromId ? { ...e, userId: to.id } : e,
        );
        if (state.endedBy === fromId) state.endedBy = to.id;
        clearTimeout(this.leaveTimers.get(`${code}:${fromId}`));
        this.leaveTimers.delete(`${code}:${fromId}`);
      });
    }
    // the guest's connections are done; the client reconnects as the account
    for (const socket of this.server?.sockets.sockets.values() ?? []) {
      if (socket.data.user?.id === fromId) {
        socket.disconnect(true);
      }
    }
  }

  /** A guest became an account (same id): refresh what rooms and sockets show. */
  async refreshUser(user: SessionUser) {
    for (const code of await this.roomsOf(user.id)) {
      await this.mutate(code, (state) => {
        const player = state.players[user.id];
        if (player) {
          player.username = user.username;
          player.color = user.color;
          player.avatar = user.avatar;
        }
      });
    }
    for (const socket of this.server?.sockets.sockets.values() ?? []) {
      if (socket.data.user?.id === user.id) {
        socket.data.user = { ...socket.data.user, ...user };
      }
    }
  }

  async markOffline(code: string, userId: number) {
    await this.mutate(code, (state) => {
      const player = state.players[userId];
      if (!player) {
        return;
      }
      player.online = false;
      const key = `${code}:${userId}`;
      clearTimeout(this.leaveTimers.get(key));
      this.leaveTimers.set(
        key,
        setTimeout(() => {
          this.leaveTimers.delete(key);
          this.leave(code, userId).catch(() => undefined);
        }, RECONNECT_GRACE_MS),
      );
    }).catch(() => undefined);
  }

  async leave(code: string, userId: number) {
    await this.mutate(code, async (state) => {
      if (!state.players[userId]) {
        return;
      }
      delete state.players[userId];
      state.requests = state.requests.filter((r) => r.userId !== userId);
      clearTimeout(this.leaveTimers.get(`${code}:${userId}`));
      this.leaveTimers.delete(`${code}:${userId}`);
      this.emitEvent(code, "player:left", { userId });

      const rest = Object.values(state.players);
      if (rest.length === 0) {
        await this.destroy(state);
        return;
      }

      if (state.creatorId === userId) {
        const heir =
          rest
            .filter((p) => p.online)
            .sort((a, b) => a.joinedAt - b.joinedAt)[0] ??
          rest.sort((a, b) => a.joinedAt - b.joinedAt)[0];
        state.creatorId = heir.id;
        await this.roomRepo.query(
          `UPDATE room_entity SET creator = $1 WHERE id = $2`,
          [heir.id, state.roomId],
        );
        this.emitEvent(code, "creator:changed", { userId: heir.id });
      }

      await this.abortIfBroken(state);
    });
  }

  private async destroy(state: GameState) {
    this.clearTimers(state.code);
    await this.redis.delete(this.key(state.code));
    await this.roomRepo.delete(state.roomId);
    this.notifyRoomsChanged();
    this.logger.log(`Room ${state.code} removed: nobody is left`);
  }

  /** Flat, comparable view of the settings, used to report what changed. */
  private describeSettings(settings: RoomSettings): Record<string, unknown> {
    return {
      countWords: settings.countWords,
      categoryWords: settings.categoryWords,
      languageWords: settings.languageWords?.lang,
      translationCard: settings.translationCard,
      translationWords: settings.translationWords?.lang ?? null,
      closeRoom: settings.closeRoom,
      password: settings.password,
      timeForStart: settings.timeForStart,
      timeForBreak: settings.timeForBreak,
      timeForRound: settings.timeForRound,
      timeForGuess: settings.timeForGuess,
      teamsCount: settings.teamsCount,
    };
  }

  // ------------------------------------------------------------------ teams

  /** Puts `target` into a seat after checking the team limits. */
  private seat(
    state: GameState,
    target: PlayerState,
    team: TeamColor | null,
    role: Role | null,
  ) {
    if (team === null || role === null) {
      target.team = null;
      target.role = null;
      return;
    }
    if (!state.teams.includes(team)) {
      throw new GameError("INVALID");
    }
    if (role !== "leader" && role !== "player") {
      throw new GameError("INVALID");
    }
    const others = this.teamMembers(state, team).filter(
      (m) => m.id !== target.id,
    );
    if (role === "leader" && others.some((m) => m.role === "leader")) {
      throw new GameError("LEADER_TAKEN");
    }
    if (
      role === "player" &&
      others.filter((m) => m.role === "player").length >= MAX_AGENTS
    ) {
      throw new GameError("TEAM_FULL");
    }
    target.team = team;
    target.role = role;
    state.requests = state.requests.filter((r) => r.userId !== target.id);
  }

  private assertNotInRound(state: GameState) {
    if (state.phase === "clue" || state.phase === "guess") {
      throw new GameError("WRONG_PHASE");
    }
  }

  async joinTeam(userId: number, code: string, team: TeamColor, role: Role) {
    await this.mutate(code, (state) => {
      const me = this.player(state, userId);
      this.assertNotInRound(state);
      this.seat(state, me, team, role);
    });
  }

  async leaveTeam(userId: number, code: string) {
    await this.mutate(code, (state) => {
      const me = this.player(state, userId);
      if (state.phase === "clue" || state.phase === "guess") {
        throw new GameError("WRONG_PHASE");
      }
      me.team = null;
      me.role = null;
    });
  }

  // --------------------------------------------------------------- settings

  async updateSettings(
    userId: number,
    code: string,
    patch: Record<string, unknown>,
  ) {
    await this.mutate(code, async (state) => {
      this.player(state, userId);
      if (state.creatorId !== userId) {
        throw new GameError("NOT_CREATOR");
      }
      const clean = this.cleanSettingsPatch(patch);
      if (state.phase === "lobby" || state.phase === "ended") {
        await this.applySettings(state, code, userId, clean);
        return;
      }
      // a game is running: the changes wait for its end ("from the next game")
      this.assertTeamsFit(state, clean);
      state.pendingSettings = { ...(state.pendingSettings ?? {}), ...clean };
      this.emitEvent(code, "settings:queued", {
        actor: userId,
        fields: Object.keys(clean),
      });
    });
  }

  /** Drops a queued change set before the game ends (the host changed their mind). */
  async cancelPendingSettings(userId: number, code: string) {
    await this.mutate(code, (state) => {
      this.player(state, userId);
      if (state.creatorId !== userId) {
        throw new GameError("NOT_CREATOR");
      }
      state.pendingSettings = null;
    });
  }

  private cleanSettingsPatch(patch: Record<string, unknown>) {
    const allowed = [
      "countWords",
      "categoryWords",
      "languageWords",
      "translationCard",
      "translationWords",
      "closeRoom",
      "password",
      "timeForStart",
      "timeForBreak",
      "timeForRound",
      "timeForGuess",
      "teamsCount",
    ];
    return Object.fromEntries(
      Object.entries(patch ?? {}).filter(([k]) => allowed.includes(k)),
    );
  }

  /** Fewer teams mean fewer places: refuse when the room would overflow. */
  private assertTeamsFit(state: GameState, clean: Record<string, unknown>) {
    const words =
      typeof clean.countWords === "number"
        ? clean.countWords
        : state.settings.countWords;
    const newTeams = Math.min(
      typeof clean.teamsCount === "number"
        ? clean.teamsCount
        : state.settings.teamsCount,
      maxTeamsForWords(words),
    );
    if (
      newTeams < state.settings.teamsCount &&
      Object.keys(state.players).length > maxPlayersFor(newTeams)
    ) {
      throw new GameError("INVALID_SETTINGS");
    }
  }

  private async applySettings(
    state: GameState,
    code: string,
    userId: number,
    clean: Record<string, unknown>,
  ) {
    this.assertTeamsFit(state, clean);
    const before = this.describeSettings(state.settings);
    let regenerated: boolean;
    try {
      regenerated = await this.roomService.updateSettings(
        state.roomId,
        clean,
      );
    } catch (e) {
      throw new GameError("INVALID_SETTINGS");
    }
    const room = await this.roomRepo.findOne({
      where: { id: state.roomId },
      relations: [
        "teams",
        "roomWords",
        "roomWords.words.languages",
        "roomWords.team",
      ],
    });
    this.applyRoom(
      state,
      room,
      await this.loadExtra(state.roomId),
      // a finished board stays as it is until the next game is dealt
      regenerated && state.phase === "lobby",
    );
    // seated players of a removed team go back to the spectators
    for (const player of Object.values(state.players)) {
      if (player.team && !state.teams.includes(player.team)) {
        player.team = null;
        player.role = null;
      }
    }
    for (const request of state.requests) {
      if (request.team && !state.teams.includes(request.team)) {
        request.team = null;
      }
    }
    if (
      state.order.length &&
      (state.order.length !== state.teams.length ||
        state.order.some((team) => !state.teams.includes(team)))
    ) {
      // a finished game's order no longer matches the room's teams
      state.order = [];
      state.eliminations = [];
    }
    const after = this.describeSettings(state.settings);
    const changes: SettingChange[] = Object.keys(after)
      .filter((field) => after[field] !== before[field])
      .map((field) => ({
        field,
        from: field === "password" ? null : before[field],
        to: field === "password" ? null : after[field],
      }));
    this.emitEvent(code, "settings:updated", {
      regenerated,
      actor: userId,
      changes,
    });
  }

  // ------------------------------------------------------------------- game

  async start(userId: number, code: string) {
    await this.mutate(code, async (state) => {
      this.player(state, userId);
      if (state.creatorId !== userId) {
        throw new GameError("NOT_CREATOR");
      }
      if (state.phase !== "lobby") {
        throw new GameError("WRONG_PHASE");
      }
      this.assertCanBegin(state);
      await this.begin(state, code);
    });
  }

  /** Every team needs a leader and enough members. */
  private assertCanBegin(state: GameState) {
    for (const team of state.teams) {
      const members = this.teamMembers(state, team);
      if (
        members.length < MIN_TEAM_SIZE ||
        !members.some((m) => m.role === "leader")
      ) {
        throw new GameError("NOT_ENOUGH_PLAYERS");
      }
    }
  }

  /** Turns a prepared lobby into a running game. */
  private async begin(state: GameState, code: string) {
    // classic rules: the side with one card more begins
    let first = state.teams[0];
    for (const team of state.teams) {
      if (this.remaining(state, team) > this.remaining(state, first)) {
        first = team;
      }
    }
    state.firstTeam = first;
    state.turnTeam = first;
    state.order = rotateTo(state.teams, first);
    state.eliminations = [];
    state.cardVotes = {};
    state.endVotes = [];
    state.phase = "clue";
    state.clues = [];
    state.paused = false;
    state.pausedLeft = null;
    for (const player of Object.values(state.players)) {
      player.ready = false;
    }
    state.deadline = Date.now() + state.settings.timeForStart * 1000;
    await this.setStatus(state.roomId, RoomStatus.PLAY);
    this.emitEvent(code, "game:started", { team: state.firstTeam });
  }

  async sendClue(userId: number, code: string, text: string, count: number) {
    await this.mutate(code, (state) => {
      const me = this.player(state, userId);
      if (state.phase !== "clue") {
        throw new GameError("WRONG_PHASE");
      }
      if (state.paused) {
        throw new GameError("PAUSED");
      }
      if (me.team !== state.turnTeam || me.role !== "leader") {
        throw new GameError("NOT_YOUR_TURN");
      }
      const clean = typeof text === "string" ? text.trim() : "";
      if (
        !clean ||
        clean.length > MAX_CLUE_LENGTH ||
        !Number.isInteger(count) ||
        count < 0 ||
        count > this.remaining(state, me.team)
      ) {
        throw new GameError("INVALID");
      }
      state.clues.push({
        team: me.team,
        text: clean,
        count,
        userId,
        at: Date.now(),
        guessed: 0,
        miss: false,
      });
      state.phase = "guess";
      state.cardVotes = {};
      state.endVotes = [];
      state.deadline = Date.now() + state.settings.timeForRound * 1000;
    });
  }

  /** Online guessers of the team on turn: all of them must agree on a move. */
  private guessers(state: GameState) {
    return Object.values(state.players).filter(
      (p) => p.team === state.turnTeam && p.role === "player" && p.online,
    );
  }

  async openCard(userId: number, code: string, cardId: number) {
    await this.mutate(code, async (state) => {
      const me = this.player(state, userId);
      if (state.phase !== "guess") {
        throw new GameError("WRONG_PHASE");
      }
      if (state.paused) {
        throw new GameError("PAUSED");
      }
      if (me.team !== state.turnTeam || me.role !== "player") {
        throw new GameError("NOT_YOUR_TURN");
      }
      const card = state.cards.find((c) => c.id === cardId);
      if (!card || card.revealed) {
        throw new GameError("INVALID");
      }
      // pointing at the same card again withdraws the vote
      if (state.cardVotes[userId] === card.id) {
        delete state.cardVotes[userId];
        return;
      }
      state.cardVotes[userId] = card.id;
      const agreed = this.guessers(state).every(
        (p) => state.cardVotes[p.id] === card.id,
      );
      if (!agreed) {
        return;
      }
      state.cardVotes = {};
      state.endVotes = [];
      card.revealed = true;
      await this.roomWordsRepo.update(card.id, { guessWord: true });
      this.emitEvent(code, "card:opened", {
        cardId: card.id,
        kind: card.kind,
        userId,
        team: me.team,
      });

      const turn = state.turnTeam;
      // cards of a team that is out of the game play as neutral ones
      const kind = effectiveKind(card.kind, this.eliminated(state));
      const clue = state.clues[state.clues.length - 1];
      if (clue) {
        if (kind === turn) {
          clue.guessed += 1;
        } else {
          clue.miss = true;
        }
      }
      if (kind === "assassin") {
        // only the team on turn is out; the game ends when one team is left
        if (await this.eliminate(state, turn, card.id, userId)) {
          state.endedBy = userId;
          state.endedCardId = card.id;
        }
      } else if (kind === "neutral") {
        this.switchTurn(state);
      } else if (kind === turn) {
        if (this.remaining(state, turn) === 0) {
          await this.endGame(state, turn, "words");
        } else {
          state.deadline += state.settings.timeForGuess * 1000;
        }
      } else if (this.remaining(state, kind) === 0) {
        await this.endGame(state, kind, "words");
      } else {
        this.switchTurn(state);
      }
    });
  }

  async endTurn(userId: number, code: string) {
    await this.mutate(code, (state) => {
      const me = this.player(state, userId);
      if (state.phase !== "guess") {
        throw new GameError("WRONG_PHASE");
      }
      if (state.paused) {
        throw new GameError("PAUSED");
      }
      if (me.team !== state.turnTeam || me.role !== "player") {
        throw new GameError("NOT_YOUR_TURN");
      }
      if (state.endVotes.includes(userId)) {
        state.endVotes = state.endVotes.filter((id) => id !== userId);
        return;
      }
      state.endVotes.push(userId);
      if (this.guessers(state).every((p) => state.endVotes.includes(p.id))) {
        this.switchTurn(state);
      }
    });
  }

  async restart(userId: number, code: string, start = false) {
    await this.mutate(code, async (state) => {
      this.player(state, userId);
      if (state.creatorId !== userId) {
        throw new GameError("NOT_CREATOR");
      }
      if (state.phase !== "ended") {
        throw new GameError("WRONG_PHASE");
      }
      // every seated player still connected must confirm before a new game;
      // spectators have no ready button, so they are not waited for
      const waiting = Object.values(state.players).some(
        (p) => p.id !== userId && p.team && p.online && !p.ready,
      );
      if (waiting) {
        throw new GameError("NOT_ALL_READY");
      }
      if (start) {
        // check the seats as they will be once the offline players are gone
        const present = Object.values(state.players).filter(
          (p) => p.online || p.id === userId,
        );
        for (const team of state.teams) {
          const members = present.filter((p) => p.team === team);
          if (
            members.length < MIN_TEAM_SIZE ||
            !members.some((m) => m.role === "leader")
          ) {
            throw new GameError("NOT_ENOUGH_PLAYERS");
          }
        }
      }
      await this.roomService.generateCards(state.roomId);
      const room = await this.roomRepo.findOne({
        where: { id: state.roomId },
        relations: [
          "teams",
          "roomWords",
          "roomWords.words.languages",
          "roomWords.team",
        ],
      });
      this.applyRoom(state, room, await this.loadExtra(state.roomId), true);
      state.phase = "lobby";
      state.turnTeam = null;
      state.firstTeam = null;
      state.deadline = null;
      state.clues = [];
      state.winner = null;
      state.reason = null;
      state.endedBy = null;
      state.endedCardId = null;
      state.paused = false;
      state.pausedLeft = null;
      state.order = [];
      state.eliminations = [];
      state.cardVotes = {};
      state.endVotes = [];
      for (const [id, player] of Object.entries(state.players)) {
        if (!player.online) {
          delete state.players[id];
        } else {
          player.ready = false;
        }
      }
      state.requests = state.requests.filter((r) => state.players[r.userId]);
      await this.setStatus(state.roomId, RoomStatus.START);
      this.emitEvent(code, "game:restarted");
      if (start) {
        await this.begin(state, code);
      }
    });
  }

  // ------------------------------------------------------------ pause / ready

  private assertCreator(state: GameState, userId: number) {
    this.player(state, userId);
    if (state.creatorId !== userId) {
      throw new GameError("NOT_CREATOR");
    }
  }

  async pause(userId: number, code: string) {
    await this.mutate(code, (state) => {
      this.assertCreator(state, userId);
      if (
        (state.phase !== "clue" && state.phase !== "guess") ||
        state.paused ||
        state.deadline === null
      ) {
        throw new GameError("WRONG_PHASE");
      }
      state.pausedLeft = Math.max(0, state.deadline - Date.now());
      state.deadline = null;
      state.paused = true;
      this.emitEvent(code, "game:paused", { actor: userId });
    });
  }

  async resume(userId: number, code: string) {
    await this.mutate(code, (state) => {
      this.assertCreator(state, userId);
      if (!state.paused) {
        throw new GameError("WRONG_PHASE");
      }
      state.deadline = Date.now() + (state.pausedLeft ?? 0);
      state.paused = false;
      state.pausedLeft = null;
      this.emitEvent(code, "game:resumed", { actor: userId });
    });
  }

  /** "Ready for another round": shown between games. */
  async setReady(userId: number, code: string, ready: boolean) {
    await this.mutate(code, (state) => {
      const me = this.player(state, userId);
      this.assertNotInRound(state);
      me.ready = !!ready;
    });
  }

  // -------------------------------------------------------- seats and requests

  /** A spectator asks the creator for a seat, optionally in a given team. */
  async requestSeat(userId: number, code: string, team?: TeamColor | null) {
    await this.mutate(code, (state) => {
      const me = this.player(state, userId);
      if (me.team) {
        throw new GameError("INVALID");
      }
      if (team != null && !state.teams.includes(team)) {
        throw new GameError("INVALID");
      }
      state.requests = state.requests.filter((r) => r.userId !== userId);
      state.requests.push({ userId, team: team ?? null, at: Date.now() });
    });
  }

  async cancelSeatRequest(userId: number, code: string) {
    await this.mutate(code, (state) => {
      this.player(state, userId);
      state.requests = state.requests.filter((r) => r.userId !== userId);
    });
  }

  async resolveSeatRequest(
    userId: number,
    code: string,
    targetId: number,
    accept: boolean,
  ) {
    await this.mutate(code, (state) => {
      this.assertCreator(state, userId);
      const request = state.requests.find((r) => r.userId === targetId);
      const target = state.players[targetId];
      if (!request || !target) {
        throw new GameError("INVALID");
      }
      if (accept) {
        const agents = (team: TeamColor) =>
          this.teamMembers(state, team).filter((m) => m.role === "player")
            .length;
        // no preferred team: the one with the fewest agents still in the game
        const eliminated = this.eliminated(state);
        const order: TeamColor[] =
          request.team && state.teams.includes(request.team)
            ? [request.team]
            : state.teams
                .filter((t) => !eliminated.includes(t))
                .sort((a, b) => agents(a) - agents(b));
        const team = order.find((t) => agents(t) < MAX_AGENTS);
        if (!team) {
          throw new GameError("TEAM_FULL");
        }
        this.seat(state, target, team, "player");
      }
      state.requests = state.requests.filter((r) => r.userId !== targetId);
      this.emitEvent(code, "seat:resolved", { userId: targetId, accept });
    });
  }

  /** The creator moves anybody to a seat (or back to spectators with team = null). */
  async assignSeat(
    userId: number,
    code: string,
    targetId: number,
    team: TeamColor | null,
    role: Role | null,
  ) {
    await this.mutate(code, (state) => {
      this.assertCreator(state, userId);
      this.assertNotInRound(state);
      const target = state.players[targetId];
      if (!target) {
        throw new GameError("INVALID");
      }
      this.seat(state, target, team, team ? role : null);
    });
  }

  /** The creator throws a player out of the room, and may forbid coming back. */
  async kick(userId: number, code: string, targetId: number, ban: boolean) {
    await this.mutate(code, (state) => {
      this.assertCreator(state, userId);
      if (targetId === userId || !state.players[targetId]) {
        throw new GameError("INVALID");
      }
      if (ban && !state.banned.includes(targetId)) {
        state.banned.push(targetId);
      }
    });
    await this.leave(code, targetId);
    // every tab of the target stops receiving this room
    this.server
      ?.in(SocialService.userRoom(targetId))
      .socketsLeave(GameService.socketRoom(code));
    this.social.toUser(targetId, "room:kicked", { code, banned: ban });
  }

  /** Every team moves one seat forward (the last one becomes the first); used between games. */
  async swapTeams(userId: number, code: string) {
    await this.mutate(code, (state) => {
      this.assertCreator(state, userId);
      this.assertNotInRound(state);
      const teams = state.teams;
      for (const player of Object.values(state.players)) {
        const idx = player.team ? teams.indexOf(player.team) : -1;
        if (idx >= 0) {
          player.team = teams[(idx + 1) % teams.length];
        }
      }
      this.emitEvent(code, "teams:swapped", { actor: userId });
    });
  }

  /** The creator hands the room over to another player who is here and online. */
  async transferHost(userId: number, code: string, targetId: number) {
    await this.mutate(code, async (state) => {
      this.assertCreator(state, userId);
      const target = state.players[targetId];
      if (!target || targetId === userId || !target.online) {
        throw new GameError("INVALID");
      }
      state.creatorId = targetId;
      await this.roomRepo.query(
        `UPDATE room_entity SET creator = $1 WHERE id = $2`,
        [targetId, state.roomId],
      );
      this.emitEvent(code, "creator:changed", { userId: targetId, by: userId });
    });
  }

  /** The creator stops a game in progress for everybody: nobody wins, no score is counted. */
  async forceEnd(userId: number, code: string) {
    await this.mutate(code, async (state) => {
      this.assertCreator(state, userId);
      if (state.phase !== "clue" && state.phase !== "guess") {
        throw new GameError("WRONG_PHASE");
      }
      await this.endGame(state, null, "abandoned");
    });
  }

  /** Between games the creator deals every seated player to a random seat. */
  async shuffleTeams(userId: number, code: string) {
    await this.mutate(code, (state) => {
      this.assertCreator(state, userId);
      this.assertNotInRound(state);
      const shuffle = <T>(list: T[]): T[] => {
        const a = [...list];
        for (let i = a.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
      };
      const seated = Object.values(state.players).filter((p) => p.team);
      if (seated.length < 2) {
        return;
      }
      const leaders = shuffle(seated.filter((p) => p.role === "leader"));
      const agents = shuffle(seated.filter((p) => p.role !== "leader"));
      for (const p of seated) {
        p.team = null;
        p.role = null;
      }
      const teams = shuffle([...state.teams]);
      leaders.forEach((p, i) => {
        if (i < teams.length) {
          this.seat(state, p, teams[i], "leader");
        } else {
          agents.push(p);
        }
      });
      const count = (team: TeamColor) =>
        this.teamMembers(state, team).filter((m) => m.role === "player").length;
      for (const p of agents) {
        const open = shuffle(teams)
          .filter((t) => count(t) < MAX_AGENTS)
          .sort((a, b) => count(a) - count(b));
        if (open.length) {
          this.seat(state, p, open[0], "player");
        }
      }
      this.emitEvent(code, "teams:shuffled", { actor: userId });
    });
  }

  /** The room (code) this user currently sits in, if any. */
  async currentRoomOf(userId: number): Promise<string | null> {
    return (await this.roomsOf(userId))[0] ?? null;
  }

  /** Where the given friends are right now: only those who are online in a live room. */
  async friendsActivity(friendIds: number[]) {
    const wanted = new Set(friendIds);
    const result: Record<
      number,
      { code: string; phase: string; closeRoom: boolean }
    > = {};
    for (const key of await this.redis.scanKeys("game:*")) {
      const state = await this.redis.get<GameState>(key);
      if (!state?.players) {
        continue;
      }
      for (const player of Object.values(state.players)) {
        if (wanted.has(player.id) && player.online && !result[player.id]) {
          result[player.id] = {
            code: state.code,
            phase: state.phase === "lobby" ? "lobby" : state.phase === "ended" ? "ended" : "game",
            closeRoom: !!state.settings.closeRoom,
          };
        }
      }
    }
    return result;
  }
}
