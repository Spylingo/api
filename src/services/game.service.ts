import { Injectable, Logger, Optional } from "@nestjs/common";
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
import { EmoteLimiter, isEmoteId } from "./emotes";
import {
  CardState,
  Clue,
  EndReason,
  GameError,
  CardKind,
  GameState,
  PlayerState,
  Role,
  RoomSettings,
  RoomView,
  SettingChange,
  TeamColor,
} from "./game.types";
import { gameEndRecords, gameKeyOf, guessersOf, missedWords, newbieRecords } from "./progress.hooks";
import { ProgressService } from "./progress.service";
import { EconomyService } from "./economy.service";
import { rankFor } from "./progress.rules";
import { AcademyReportService } from "./academy-report.service";
import { CompanyService } from "./company.service";
import type { ProgressEvent } from "./progress.rules";
import {
  aliveTeams,
  betDelta,
  clueProblem,
  clueTries,
  freshClueTypesLeft,
  INTERCEPT_WINDOW_MS,
  isClueType,
  LEGACY_MECHANICS,
  coopTurns,
  maxAgentsFor,
  maxPlayersFor,
  maxTeamsForWords,
  nextAliveTeam,
  normalizeMechanics,
  pickShadowCards,
  placePoints,
  rankRound,
  rotateTo,
  shadowSpeed,
  tournamentRounds,
  tournamentWinner,
} from "./game.rules";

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
  private readonly emotes = new EmoteLimiter();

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
    @Optional() private readonly progress?: ProgressService,
    @Optional() private readonly academyReports?: AcademyReportService,
    @Optional() private readonly company?: CompanyService,
    @Optional() private readonly economy?: EconomyService,
  ) {}

  /** Rank and supporter badge of a player; never blocks joining. */
  private async badgesOf(userId: number): Promise<PlayerState["badges"]> {
    try {
      const [xp, supporter] = await Promise.all([
        this.progress?.totalXp(userId) ?? 0,
        this.economy?.isSupporter(userId) ?? false,
      ]);
      return { rank: rankFor(xp).id, supporter };
    } catch {
      return undefined;
    }
  }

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
      // squads are no longer eliminated: a game saved with eliminations plays on with everyone
      cached.eliminations = [];
      cached.bonusTries ??= {};
      cached.clueTypesLeft ??= {};
      for (const card of cached.cards ?? []) {
        const legacy = card.kind as string;
        if (legacy === "neutral") card.kind = "witness";
        if (legacy === "assassin") card.kind = "trap";
      }
      cached.order ??=
        cached.phase === "lobby" || !cached.firstTeam
          ? []
          : rotateTo(cached.teams, cached.firstTeam);
      if (cached.settings) {
        cached.settings.teamsCount ??= cached.teams.length;
        cached.settings.mode ??= "classic";
        cached.settings.modeParams ??= {};
        cached.settings.mechanics = normalizeMechanics(
          cached.settings.mechanics,
          LEGACY_MECHANICS,
        );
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
      bonusTries: {},
      clueTypesLeft: {},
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
              r."countWords" AS count, r."teamsCount" AS teams,
              r.mode, r."modeParams" AS "modeParams", r.mechanics, r."classId" AS "classId", r."companyId" AS "companyId"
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
    const languages = await this.roomRepo.query(
      `SELECT id, lang FROM language_entity`,
    );
    return {
      languageCodes: Object.fromEntries(
        languages.map((l: { id: number; lang: string }) => [
          Number(l.id),
          String(l.lang).toUpperCase(),
        ]),
      ) as Record<number, string>,
      categoryTexts: categoryTexts.map((r: { l: number; t: string }) => ({
        l: Number(r.l),
        t: r.t,
      })),
      creator: Number(row.creator),
      status: row.status as RoomStatus,
      category: Number(row.category),
      count: Number(row.count),
      teams: Number(row.teams ?? 2),
      mode: (row.mode ?? "classic") as RoomSettings["mode"],
      modeParams: (row.modeParams ?? {}) as Record<string, unknown>,
      mechanics: normalizeMechanics(row.mechanics),
      classId: row.classId === null || row.classId === undefined ? null : Number(row.classId),
      companyId: row.companyId === null || row.companyId === undefined ? null : Number(row.companyId),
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
      mode: extra.mode,
      modeParams: extra.modeParams,
      mechanics: extra.mechanics,
    };
    const roomTeams = [...(r.teams ?? [])].sort(
      (a: any, b: any) => a.id - b.id,
    );
    state.classId = extra.classId;
    state.companyId = extra.companyId;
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
            ? "trap"
            : type === WordType.SKIP
              ? "witness"
              : type === WordType.DOUBLE
                ? "double"
                : colorByTeam.get(Number(rw.team?.id ?? rw.team));
        return {
          id: rw.id,
          texts: (rw.words?.languages ?? []).map((wl: any) => ({
            l: wl.language?.id ?? wl.language,
            t: wl.text,
          })),
          kind,
          revealed: !!rw.guessWord,
          ...(type === WordType.SAFE ? { safe: true } : {}),
          ...(rw.cipherLang
            ? {
                cipher: {
                  lang: Number(rw.cipherLang),
                  code: extra.languageCodes[Number(rw.cipherLang)] ?? "",
                },
              }
            : {}),
        };
      });
  }

  // ----------------------------------------------------------------- views

  private remaining(state: GameState, team: TeamColor) {
    const unopened = state.cards.filter(
      (c) => c.kind === team && !c.revealed,
    ).length;
    // a turned Double agent counts as a word the squad has already found
    const turned = state.cards.filter((c) => c.claimedBy === team).length;
    return Math.max(0, unopened - turned);
  }

  private eliminated(state: GameState): TeamColor[] {
    // Traps no longer knock a squad out; kept so the turn helpers stay generic
    return [];
  }

  /** Turn order of the running game; falls back to the room teams. */
  private turnOrder(state: GameState): TeamColor[] {
    return state.order.length ? state.order : state.teams;
  }

  private alive(state: GameState): TeamColor[] {
    return aliveTeams(this.turnOrder(state), this.eliminated(state));
  }

  /** The bot squad of the Solo handler mode (the room's second squad); null in the other modes. */
  private shadowTeam(state: GameState): TeamColor | null {
    return state.settings.mode === "solo" ? (state.teams[1] ?? null) : null;
  }

  /** The squads people sit in. */
  private humanTeams(state: GameState): TeamColor[] {
    const shadow = this.shadowTeam(state);
    return state.teams.filter((team) => team !== shadow);
  }

  /**
   * The Shadow plays its turn at once: it opens `speed` of its own closed
   * words. Saving them and the win check happen after the action (`settleShadow`).
   */
  private playShadow(state: GameState) {
    const shadow = this.shadowTeam(state);
    if (!shadow) {
      return;
    }
    const closed = state.cards
      .filter((c) => c.kind === shadow && !c.revealed)
      .map((c) => c.id);
    const opened = pickShadowCards(closed, shadowSpeed(state.settings.modeParams));
    for (const id of opened) {
      state.cards.find((c) => c.id === id)!.revealed = true;
    }
    state.pendingShadow = [...(state.pendingShadow ?? []), ...opened];
  }

  /** Saves and announces the cards the Shadow opened, and ends the game if it found all its words. */
  private async settleShadow(state: GameState) {
    const opened = state.pendingShadow;
    if (!opened?.length) {
      return;
    }
    state.pendingShadow = [];
    for (const id of opened) {
      await this.roomWordsRepo.update(id, { guessWord: true });
    }
    this.emitEvent(state.code, "shadow:opened", { cardIds: opened });
    const shadow = this.shadowTeam(state);
    if (
      shadow &&
      state.phase !== "ended" &&
      this.remaining(state, shadow) === 0
    ) {
      await this.endGame(state, shadow, "shadow");
    }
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
        // the Double agent shows what it is once somebody has looked at it
        kind: c.revealed || seesAll || c.doubleSeen ? c.kind : null,
        ...(c.revealed || seesAll ? { safe: c.safe } : {}),
        ...(c.cipher ? { cipher: c.cipher } : {}),
        ...(c.doubleSeen ? { doubleSeen: c.doubleSeen } : {}),
        ...(c.claimedBy ? { claimedBy: c.claimedBy } : {}),
      })),
      teams:
        state.phase === "lobby" || !state.order.length
          ? state.teams
          : state.order,
      eliminations: state.eliminations,
      tournament: state.tournament ?? null,
      coop: state.coop ?? null,
      shadowTeam: this.shadowTeam(state),
      classRoom: !!state.classId,
      intercept:
        state.interceptOpenUntil && state.interceptOpenUntil > Date.now()
          ? { until: state.interceptOpenUntil, tried: state.intercepted ?? [] }
          : null,
      ...(me?.team && state.clueTypesLeft[me.team]
        ? { clueTypesLeft: state.clueTypesLeft[me.team] }
        : {}),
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
      await this.checkCoopDefeat(state);
      await this.settleShadow(state);
      await this.save(state);
      this.ensureTimer(state);
      await this.broadcast(state);
      return result;
    });
  }

  /** The Co-op squad lost when its last turn is over and the words are not all found. */
  private async checkCoopDefeat(state: GameState) {
    const coop = state.coop;
    if (
      coop &&
      (state.phase === "clue" || state.phase === "guess") &&
      coop.turns >= coop.limit
    ) {
      await this.endGame(state, null, "turns");
    }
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

  /** Tournament bonus or penalty of the round in progress. */
  private addRoundPoints(state: GameState, team: TeamColor, points: number) {
    if (!state.tournament || points === 0) {
      return;
    }
    const bonus = state.tournament.roundBonus;
    bonus[team] = (bonus[team] ?? 0) + points;
  }

  /** Pays out the bet of the clue that is ending: +1 try next turn for a full find, −1 otherwise. */
  private settleBet(state: GameState) {
    const clue = state.clues[state.clues.length - 1];
    if (!clue || clue.settled || !clue.bet) {
      return;
    }
    clue.settled = true;
    const delta = betDelta(clue);
    if (delta !== 0) {
      if (state.tournament) {
        // a Tournament pays in points: +2 for a full find, −1 otherwise
        this.addRoundPoints(state, clue.team, delta > 0 ? 2 : -1);
      } else {
        state.bonusTries[clue.team] = (state.bonusTries[clue.team] ?? 0) + delta;
      }
      this.emitEvent(state.code, "bet:settled", { team: clue.team, delta });
      if (delta > 0) {
        void this.progress?.record(clue.userId, "bet_hit", {
          eventKey: `${gameKeyOf(state)}:bet${state.clues.length}`,
        });
      }
    }
  }

  /** Passes the turn to the next team still in the game. */
  private switchTurn(state: GameState) {
    this.settleBet(state);
    if (state.coop) {
      state.coop.turns += 1;
    }
    if (state.tournament && state.turnTeam) {
      const turns = state.tournament.roundTurns;
      turns[state.turnTeam] = (turns[state.turnTeam] ?? 0) + 1;
    }
    state.interceptOpenUntil = null;
    state.intercepted = [];
    const next = nextAliveTeam(
      this.turnOrder(state),
      this.eliminated(state),
      state.turnTeam,
    );
    if (next) {
      state.turnTeam = next;
      if (next === this.shadowTeam(state)) {
        // the Shadow acts in the gap and the people play again
        this.playShadow(state);
        state.turnTeam = nextAliveTeam(
          this.turnOrder(state),
          this.eliminated(state),
          next,
        );
      }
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
   * Springs a Trap on `team`: it loses the turn, and one of its words that was
   * already found is classified again under a new word of the same category.
   * With nothing to close or no spare word the squad only loses the turn.
   */
  private async springTrap(state: GameState, team: TeamColor, trapId: number) {
    this.addRoundPoints(state, team, -1);
    if (state.coop) {
      // in the Co-op mode a Trap burns one more turn
      state.coop.turns += 1;
    }
    const found = state.cards.filter(
      (c) => c.kind === team && c.revealed && c.id !== trapId,
    );
    if (found.length === 0) {
      return;
    }
    const lost = found[Math.floor(Math.random() * found.length)];
    const replacement = await this.pickReplacementWord(state);
    if (!replacement) {
      return;
    }
    const lostTexts = lost.texts;
    lost.texts = replacement.texts;
    lost.revealed = false;
    await this.roomWordsRepo.update(lost.id, {
      words: replacement.wordId as any,
      guessWord: false,
    });
    this.emitEvent(state.code, "card:reclosed", {
      cardId: lost.id,
      team,
      lost: lostTexts,
      texts: lost.texts,
    });
  }

  /** A random unused word of the room's category, with its translations. */
  private async pickReplacementWord(
    state: GameState,
  ): Promise<{ wordId: number; texts: { l: number; t: string }[] } | null> {
    const [row] = await this.roomRepo.query(
      `SELECT w.id
         FROM words_entity w
        WHERE w.lang = false
          AND EXISTS (
                SELECT 1 FROM category_list_words_entity c
                 WHERE c.word = w.id
                   AND (c.category = $1
                        OR EXISTS (SELECT 1 FROM category_word_entity cw
                                    WHERE cw.id = $1 AND cw."isAll")))
          AND NOT EXISTS (
                SELECT 1 FROM room_words_entity rw
                 WHERE rw.room = $2 AND rw.words = w.id)
          AND EXISTS (SELECT 1 FROM words_language_entity wl WHERE wl.word = w.id)
        ORDER BY RANDOM()
        LIMIT 1`,
      [state.settings.categoryWords, state.roomId],
    );
    if (!row) {
      return null;
    }
    const texts = await this.roomRepo.query(
      `SELECT wl."language" AS l, wl.text AS t
         FROM words_language_entity wl
        WHERE wl.word = $1`,
      [row.id],
    );
    return {
      wordId: Number(row.id),
      texts: texts.map((r: { l: number; t: string }) => ({
        l: Number(r.l),
        t: r.t,
      })),
    };
  }

  private async setStatus(roomId: number, status: RoomStatus) {
    await this.roomRepo.update(roomId, { status });
  }

  private async endGame(
    state: GameState,
    winner: TeamColor | null,
    reason: EndReason,
  ) {
    if (winner && reason === "words" && winner === this.shadowTeam(state)) {
      reason = "shadow";
    }
    if (state.tournament && winner && reason === "words") {
      // a round of a tournament: the finisher is not the tournament winner yet
      const final = this.finishRound(state, winner);
      reason = final.last ? "words" : "round";
      winner = final.last ? final.winner : winner;
    }
    state.phase = "ended";
    state.winner = winner;
    state.reason = reason;
    state.deadline = null;
    state.paused = false;
    state.pausedLeft = null;
    await this.setStatus(state.roomId, RoomStatus.END);
    this.emitEvent(state.code, "game:ended", { winner, reason });
    await this.applyPendingSettings(state);

    // a tournament counts for the profile only once it is over
    if (winner && reason !== "round") {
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
    this.recordGameProgress(state);
  }

  /** XP, missions and achievements for a finished game; never blocks or fails the game. */
  private recordGameProgress(state: GameState) {
    // a lesson game also goes to the class report
    void this.academyReports?.recordGame(state);
    void this.company?.recordGame(state);
    if (!this.progress) return;
    for (const r of gameEndRecords(state)) {
      void this.progress.record(r.userId, r.event, { eventKey: r.eventKey });
    }
    for (const r of newbieRecords(state)) {
      void this.progress.record(r.userId, r.event, { eventKey: r.eventKey });
    }
    if (state.reason === "abandoned" || state.reason === "round") return;
    void this.recordFriendGames(state);
    const key = gameKeyOf(state);
    for (const team of this.humanTeams(state)) {
      const missed = missedWords(state, team);
      for (const p of Object.values(state.players).filter((x) => x.team === team)) {
        void this.progress.recordMissed(p.id, state.settings.languageWords.id, missed, key);
      }
    }
  }

  /** "Life of the party": a finished game counts for everyone who sat with at least one of their friends. */
  private async recordFriendGames(state: GameState) {
    try {
      const people = Object.values(state.players).filter((p) => p.team);
      const key = gameKeyOf(state);
      for (const p of people) {
        const friends = new Set(await this.social.friendIds(p.id));
        if (people.some((o) => o.id !== p.id && friends.has(o.id))) {
          void this.progress?.record(p.id, "game_with_friend", { eventKey: `${key}:friend` });
        }
      }
    } catch {
      // progress never blocks a game
    }
  }

  /** A word of the squad on turn was opened: the guessers earn XP and achievement counters. */
  private recordWordGuessed(state: GameState, team: TeamColor, card: CardState, clue?: Clue) {
    if (!this.progress) return;
    const key = gameKeyOf(state);
    const late = state.deadline !== null && state.deadline - Date.now() <= 2000;
    for (const p of guessersOf(state, team)) {
      const at = (event: ProgressEvent, tag: string) =>
        void this.progress!.record(p.id, event, { eventKey: `${key}:${tag}${card.id}` });
      void this.progress.record(p.id, "word_guessed", {
        eventKey: `${key}:w${card.id}`,
        languageId: state.settings.languageWords.id,
      });
      if (card.safe) at("safe_opened", "safe");
      if (card.kind === "double") at("double_turned", "dbl");
      if (late) at("last_second_guess", "late");
    }
    if (clue?.guessed === 4) {
      void this.progress.record(clue.userId, "snipe4", {
        eventKey: `${key}:snipe${state.clues.length}`,
      });
    }
  }

  /**
   * Scores the finished round: points for the place plus the round's bonuses.
   * On the last round also names the tournament winner.
   */
  private finishRound(
    state: GameState,
    roundWinner: TeamColor,
  ): { last: boolean; winner: TeamColor | null } {
    const t = state.tournament!;
    const places = rankRound(
      state.teams.map((team) => ({
        team,
        remaining: this.remaining(state, team),
        turns: t.roundTurns[team] ?? 0,
      })),
      roundWinner,
    );
    const place: Partial<Record<TeamColor, number>> = {};
    const total: Partial<Record<TeamColor, number>> = {};
    places.forEach((team, i) => {
      place[team] = placePoints(places.length, i);
      total[team] = place[team]! + (t.roundBonus[team] ?? 0);
      t.points[team] = (t.points[team] ?? 0) + total[team]!;
      t.turns[team] = (t.turns[team] ?? 0) + (t.roundTurns[team] ?? 0);
    });
    t.history.push({
      round: t.round,
      winner: roundWinner,
      places,
      place,
      bonus: { ...t.roundBonus },
      total,
    });
    const last = t.round >= t.rounds;
    return {
      last,
      winner: last
        ? tournamentWinner(
            state.teams.map((team) => ({
              team,
              points: t.points[team] ?? 0,
              turns: t.turns[team] ?? 0,
            })),
          )
        : roundWinner,
    };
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
   * A squad cannot go on without a handler and an agent: the operation is
   * aborted for everyone.
   */
  private async abortIfBroken(state: GameState) {
    if (state.phase !== "clue" && state.phase !== "guess") {
      return;
    }
    const shadow = this.shadowTeam(state);
    const broken = this.alive(state).some((team) => {
      if (team === shadow) return false;
      const members = this.teamMembers(state, team);
      const hasLeader = members.some((m) => m.role === "leader");
      const hasGuesser = members.some((m) => m.role === "player");
      return !hasLeader || !hasGuesser;
    });
    if (broken) {
      await this.endGame(state, null, "abandoned");
    }
  }

  // ------------------------------------------------------------- membership

  /**
   * Lesson rooms are for the class only (and its teacher); a student plays nowhere else.
   * Students are hidden guest users, so a room outside the class is refused for them too.
   */
  private async assertClassAccess(userId: number, state: GameState) {
    const rows: { classId: number }[] = await this.roomRepo.query(
      `SELECT "classId" FROM academy_student_entity WHERE "userId" = $1`,
      [userId],
    );
    const studentOf = rows.map((r) => Number(r.classId));
    if (state.classId) {
      if (userId !== state.creatorId && !studentOf.includes(state.classId)) {
        throw new GameError("NOT_IN_CLASS");
      }
    } else if (studentOf.length) {
      throw new GameError("NOT_IN_CLASS");
    }
  }

  async join(user: SessionUser, code: string, password?: string) {
    return this.withRoom(code, async () => {
      const state = await this.load(code);
      if (state.banned.includes(user.id)) {
        throw new GameError("BANNED");
      }
      const existing = state.players[user.id];
      let invitedBy: number | null = null;
      if (!existing) {
        await this.assertClassAccess(user.id, state);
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

      const badges = await this.badgesOf(user.id);
      state.players[user.id] = existing
        ? { ...existing, ...user, online: true, badges: badges ?? existing.badges }
        : {
            ...user,
            badges,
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
      mechanics: JSON.stringify(settings.mechanics),
      mode: settings.mode,
      rounds:
        settings.mode === "tournament"
          ? tournamentRounds(settings.modeParams)
          : null,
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
    if (!state.teams.includes(team) || team === this.shadowTeam(state)) {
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
      others.filter((m) => m.role === "player").length >=
        maxAgentsFor(state.settings.teamsCount)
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
      "mechanics",
      "mode",
      "modeParams",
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
      state.bonusTries = {};
      state.clueTypesLeft = {};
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
      void this.progress?.record(state.creatorId, "game_created", {
        eventKey: gameKeyOf(state),
      });
    });
  }

  /** Every team needs a leader and enough members. */
  private assertCanBegin(state: GameState) {
    for (const team of this.humanTeams(state)) {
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
    state.gameKey = `${state.roomId}:${Date.now()}`;
    // classic rules: the side with one card more begins
    // against the Shadow the people always begin
    const candidates = this.humanTeams(state);
    let first = candidates[0];
    for (const team of candidates) {
      if (this.remaining(state, team) > this.remaining(state, first)) {
        first = team;
      }
    }
    state.firstTeam = first;
    state.turnTeam = first;
    state.order = rotateTo(state.teams, first);
    state.eliminations = [];
    state.bonusTries = {};
    state.clueTypesLeft = {};
    if (state.settings.mode === "tournament") {
      const rounds = tournamentRounds(state.settings.modeParams);
      const t = (state.tournament ??= {
        round: 1,
        rounds,
        points: {},
        turns: {},
        roundBonus: {},
        roundTurns: {},
        history: [],
      });
      t.rounds = rounds;
      t.roundBonus = {};
      t.roundTurns = {};
    } else {
      state.tournament = undefined;
    }
    state.coop =
      state.settings.mode === "coop"
        ? { turns: 0, limit: coopTurns(state.settings.modeParams) }
        : undefined;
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

  async sendClue(
    userId: number,
    code: string,
    text: string,
    count: number,
    type: unknown = "word",
    bet: unknown = false,
  ) {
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
      const kind = type ?? "word";
      if (!isClueType(kind) || (bet !== undefined && typeof bet !== "boolean")) {
        throw new GameError("CLUE_INVALID");
      }
      const { mechanics } = state.settings;
      if ((kind !== "word" && !mechanics.part) || (bet === true && !mechanics.bet)) {
        throw new GameError("CLUE_INVALID");
      }
      // letters and rhymes always point at one card
      const cards = kind === "letters" || kind === "rhyme" ? 1 : count;
      if (
        !clean ||
        clean.length > MAX_CLUE_LENGTH ||
        !Number.isInteger(cards) ||
        cards < 0 ||
        cards > this.remaining(state, me.team) ||
        (bet === true && cards === 0)
      ) {
        throw new GameError("INVALID");
      }
      if (kind !== "word") {
        const left = (state.clueTypesLeft[me.team] ??= freshClueTypesLeft());
        if (left[kind] <= 0) {
          throw new GameError("CLUE_TYPE_EXHAUSTED");
        }
        const boardWords = state.cards.flatMap((c) =>
          c.texts.map((x) => x.t.toLowerCase()),
        );
        const problem = clueProblem(kind, clean, boardWords);
        if (problem) {
          throw new GameError(problem);
        }
        left[kind] -= 1;
      }
      // a bet with the bonus (or penalty) of the previous one: used up now
      const triesOn = mechanics.bet || mechanics.icp;
      const bonus = triesOn ? (state.bonusTries[me.team] ?? 0) : 0;
      delete state.bonusTries[me.team];
      state.clues.push({
        team: me.team,
        text: clean,
        count: cards,
        userId,
        at: Date.now(),
        guessed: 0,
        miss: false,
        type: kind,
        bet: bet === true,
        // tries are only limited in rooms that play with bets or interceptions
        ...(triesOn ? { tries: clueTries(cards, bonus) } : {}),
        opened: 0,
      });
      if (kind === "rhyme") {
        void this.progress?.record(userId, "clue_rhyme", {
          eventKey: `${gameKeyOf(state)}:rhyme${state.clues.length}`,
        });
      }
      state.phase = "guess";
      state.cardVotes = {};
      state.endVotes = [];
      state.deadline = Date.now() + state.settings.timeForRound * 1000;
      state.interceptOpenUntil = null;
      state.intercepted = [];
      if (mechanics.icp && this.interceptors(state).length > 0) {
        // the other squads get a head start; the guessing time starts after it
        state.interceptOpenUntil = Date.now() + INTERCEPT_WINDOW_MS;
        state.deadline += INTERCEPT_WINDOW_MS;
        this.emitEvent(code, "intercept:open", {
          team: me.team,
          until: state.interceptOpenUntil,
        });
      }
    });
  }

  /** Squads other than the one on turn that have an agent online. */
  private interceptors(state: GameState): TeamColor[] {
    return state.teams.filter(
      (team) =>
        team !== state.turnTeam &&
        this.teamMembers(state, team).some(
          (m) => m.role === "player" && m.online,
        ),
    );
  }

  /** Ends the window now; the guessing time it ate is given back. */
  private closeInterceptWindow(state: GameState) {
    const until = state.interceptOpenUntil;
    if (until && until > Date.now() && state.deadline !== null && !state.paused) {
      state.deadline -= until - Date.now();
    }
    state.interceptOpenUntil = null;
  }

  /**
   * An agent of another squad names a card of the squad on turn. Each squad has
   * one attempt per turn; the first hit closes the window. A hit opens the card
   * for its owner and earns the interceptors a try; a miss costs one.
   */
  async tryIntercept(userId: number, code: string, cardId: number) {
    await this.mutate(code, async (state) => {
      const me = this.player(state, userId);
      if (!state.settings.mechanics.icp) {
        throw new GameError("INTERCEPT_CLOSED");
      }
      if (state.paused) {
        throw new GameError("PAUSED");
      }
      if (
        state.phase !== "guess" ||
        !state.interceptOpenUntil ||
        state.interceptOpenUntil <= Date.now()
      ) {
        throw new GameError("INTERCEPT_CLOSED");
      }
      // leaders and the squad on turn cannot intercept
      if (!me.team || me.role !== "player" || me.team === state.turnTeam) {
        throw new GameError("INTERCEPT_NOT_ALLOWED");
      }
      state.intercepted ??= [];
      if (state.intercepted.includes(me.team)) {
        throw new GameError("INTERCEPT_USED");
      }
      const card = state.cards.find((c) => c.id === cardId);
      if (!card || card.revealed) {
        throw new GameError("INVALID");
      }
      state.intercepted.push(me.team);
      const owner = state.turnTeam;
      // only a card of the squad whose clue it is can be intercepted;
      // a Trap, a Witness or anybody else's card is just a miss
      const hit = card.kind === owner;
      if (state.tournament) {
        this.addRoundPoints(state, me.team, hit ? 1 : -1);
      } else {
        state.bonusTries[me.team] = (state.bonusTries[me.team] ?? 0) + (hit ? 1 : -1);
      }
      this.emitEvent(code, "intercept:result", {
        team: me.team,
        userId,
        cardId,
        hit,
        owner,
      });
      if (hit) {
        void this.progress?.record(userId, "intercept_hit", {
          eventKey: `${gameKeyOf(state)}:ic${cardId}`,
        });
        card.revealed = true;
        this.emotes.cardOpened(code);
        await this.roomWordsRepo.update(card.id, { guessWord: true });
        this.closeInterceptWindow(state);
        if (this.remaining(state, owner) === 0) {
          await this.endGame(state, owner, "words");
        }
        return;
      }
      if (this.interceptors(state).every((t) => state.intercepted.includes(t))) {
        this.closeInterceptWindow(state);
      }
    });
  }

  /** Online guessers of the team on turn: all of them must agree on a move. */
  private guessers(state: GameState) {
    return Object.values(state.players).filter(
      (p) => p.team === state.turnTeam && p.role === "player" && p.online,
    );
  }

  /** Broadcasts a sticker to the room, within the anti-hint limits. */
  async sendEmote(userId: number, code: string, emote: unknown) {
    if (!isEmoteId(emote)) {
      throw new GameError("INVALID");
    }
    const state = await this.load(code);
    const me = this.player(state, userId);
    // lesson rooms have no stickers (students never see each other's)
    if (state.classId) {
      throw new GameError("EMOTES_OFF");
    }
    // a leader stays silent while their squad is guessing
    if (
      state.phase === "guess" &&
      me.role === "leader" &&
      me.team === state.turnTeam
    ) {
      throw new GameError("EMOTE_LEADER");
    }
    const denied = this.emotes.tryConsume(code, userId);
    if (denied) {
      throw new GameError(denied);
    }
    this.emitEvent(code, "emote", { userId, emote, at: Date.now() });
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
      if (state.interceptOpenUntil && state.interceptOpenUntil > Date.now()) {
        throw new GameError("INTERCEPT_WINDOW");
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
      const turn = state.turnTeam;
      let kind: CardKind = card.kind;
      // a Double agent stays closed the first time; the second opening turns it
      const firstLook = card.kind === "double" && !card.doubleSeen;
      if (card.kind === "double") {
        if (firstLook) {
          card.doubleSeen = turn;
        } else {
          card.claimedBy = turn;
          kind = turn;
        }
      }
      this.emotes.cardOpened(code);
      if (!firstLook) {
        card.revealed = true;
        await this.roomWordsRepo.update(card.id, { guessWord: true });
      }
      this.emitEvent(code, "card:opened", {
        cardId: card.id,
        kind: card.kind,
        userId,
        team: me.team,
        ...(firstLook ? { doubleSeen: turn } : {}),
        ...(card.claimedBy ? { claimedBy: card.claimedBy } : {}),
      });

      const clue = state.clues[state.clues.length - 1];
      if (clue) {
        if (kind === turn) {
          clue.guessed += 1;
        } else {
          clue.miss = true;
        }
        if (!firstLook) clue.opened = (clue.opened ?? 0) + 1;
        if (kind === "trap") clue.trapped = true;
      }
      if (!firstLook && kind === turn) this.recordWordGuessed(state, turn, card, clue);
      if (firstLook) {
        this.switchTurn(state);
      } else if (kind === "trap") {
        // a soft trap: the squad loses the turn and one found word is closed again
        await this.springTrap(state, turn, card.id);
        this.switchTurn(state);
      } else if (kind === "witness") {
        this.switchTurn(state);
      } else if (kind === turn) {
        if (this.remaining(state, turn) === 0) {
          await this.endGame(state, turn, "words");
        } else if (card.safe && clue?.guessed === 1) {
          // a Safe as the first word guessed: the handler gives one more clue
          this.grantExtraClue(state, turn);
        } else if (clue?.tries !== undefined && (clue.opened ?? 0) >= clue.tries) {
          // all tries are spent
          this.switchTurn(state);
        } else {
          state.deadline += state.settings.timeForGuess * 1000;
        }
      } else if (this.remaining(state, kind as TeamColor) === 0) {
        await this.endGame(state, kind as TeamColor, "words");
      } else {
        this.switchTurn(state);
      }
    });
  }

  /** The same squad's handler writes another clue straight away. */
  private grantExtraClue(state: GameState, team: TeamColor) {
    // the earlier clue is done; its bet is not judged
    const previous = state.clues[state.clues.length - 1];
    if (previous) previous.settled = true;
    state.phase = "clue";
    state.cardVotes = {};
    state.endVotes = [];
    state.deadline = Date.now() + state.settings.timeForBreak * 1000;
    this.emitEvent(state.code, "turn:safe", { team });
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
        for (const team of this.humanTeams(state)) {
          const members = present.filter((p) => p.team === team);
          if (
            members.length < MIN_TEAM_SIZE ||
            !members.some((m) => m.role === "leader")
          ) {
            throw new GameError("NOT_ENOUGH_PLAYERS");
          }
        }
      }
      // between rounds the tournament goes on; anything else starts a new one
      const nextRound = state.reason === "round" && !!state.tournament;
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
      if (nextRound && state.settings.mode === "tournament") {
        state.tournament!.round += 1;
      } else {
        state.tournament = undefined;
      }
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
      state.bonusTries = {};
      state.clueTypesLeft = {};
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
            : this.humanTeams(state)
                .filter((t) => !eliminated.includes(t))
                .sort((a, b) => agents(a) - agents(b));
        const team = order.find((t) => agents(t) < maxAgentsFor(state.settings.teamsCount));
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
      const teams = this.humanTeams(state);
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
      const teams = shuffle([...this.humanTeams(state)]);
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
          .filter((t) => count(t) < maxAgentsFor(state.settings.teamsCount))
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
