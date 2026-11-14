import { HttpException, HttpStatus, Injectable, Logger, Optional } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, MoreThanOrEqual, Repository } from "typeorm";
import { randomBytes } from "crypto";

import { CompanyEntity, CompanyGameEntity, CompanyGamePlayerEntity, CompanyMemberEntity, UserEntity } from "@entities";
import { COMPANIES_PER_OWNER, COMPANY_MAX_MEMBERS, companyGameRecord, companyStats, GameRow, Period, periodStart } from "./company.rules";
import { toCsv } from "./academy.report";
import { SubscriptionService } from "./subscription.service";
import type { GameState } from "./game.types";

const fail = (status: HttpStatus, code: string) => new HttpException({ message: code, code }, status);
const newCode = () => randomBytes(9).toString("base64url");

/**
 * Companies: permanent groups of up to 24 players made by an Agency+ owner (members need no subscription).
 * A room created "for the company" feeds the statistics at the end of every game; once the owner's
 * subscription lapses the statistics stay readable but new games stop counting.
 */
@Injectable()
export class CompanyService {
  private readonly logger = new Logger("CompanyService");

  constructor(
    @InjectRepository(CompanyEntity) private readonly companies: Repository<CompanyEntity>,
    @InjectRepository(CompanyMemberEntity) private readonly members: Repository<CompanyMemberEntity>,
    @InjectRepository(CompanyGameEntity) private readonly games: Repository<CompanyGameEntity>,
    @InjectRepository(CompanyGamePlayerEntity) private readonly gamePlayers: Repository<CompanyGamePlayerEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @Optional() private readonly subscription?: SubscriptionService,
  ) {}

  private async names(ids: number[]): Promise<Map<number, string>> {
    if (!ids.length) return new Map();
    const rows = await this.users.find({ where: { id: In(ids) } });
    return new Map(rows.map((u) => [u.id, u.username]));
  }

  async isMember(companyId: number, userId: number): Promise<boolean> {
    const c = await this.companies.findOne({ where: { id: companyId } });
    if (!c) return false;
    return c.ownerId === userId || !!(await this.members.findOne({ where: { companyId, userId } }));
  }

  private async load(companyId: number, userId: number) {
    const c = await this.companies.findOne({ where: { id: companyId } });
    if (!c || !(await this.isMember(companyId, userId))) throw fail(HttpStatus.NOT_FOUND, "COMPANY_NOT_FOUND");
    return c;
  }

  async create(ownerId: number, name: string) {
    if (!this.subscription || !(await this.subscription.isPlus(ownerId))) throw fail(HttpStatus.FORBIDDEN, "PLUS_REQUIRED");
    const clean = name.trim().slice(0, 60);
    if (clean.length < 2) throw fail(HttpStatus.BAD_REQUEST, "BAD_NAME");
    if ((await this.companies.count({ where: { ownerId } })) >= COMPANIES_PER_OWNER) throw fail(HttpStatus.CONFLICT, "COMPANY_LIMIT");
    const c = await this.companies.save({ ownerId, name: clean, inviteCode: newCode() });
    return this.view(c, ownerId);
  }

  private async view(c: CompanyEntity, userId: number) {
    const rows = await this.members.find({ where: { companyId: c.id } });
    const owner = c.ownerId === userId;
    return {
      id: c.id,
      name: c.name,
      ownerId: c.ownerId,
      owner,
      members: rows.length + 1,
      max: COMPANY_MAX_MEMBERS,
      ...(owner ? { inviteCode: c.inviteCode } : {}),
    };
  }

  /** Companies I own or belong to. */
  async mine(userId: number) {
    const mem = await this.members.find({ where: { userId } });
    const owned = await this.companies.find({ where: { ownerId: userId } });
    const others = mem.length ? await this.companies.find({ where: { id: In(mem.map((m) => m.companyId)) } }) : [];
    return Promise.all([...owned, ...others].map((c) => this.view(c, userId)));
  }

  async detail(companyId: number, userId: number) {
    const c = await this.load(companyId, userId);
    const rows = await this.members.find({ where: { companyId } });
    const names = await this.names([c.ownerId, ...rows.map((r) => r.userId)]);
    return {
      ...(await this.view(c, userId)),
      people: [
        { userId: c.ownerId, username: names.get(c.ownerId) ?? "", owner: true },
        ...rows.map((r) => ({ userId: r.userId, username: names.get(r.userId) ?? "", owner: false })),
      ],
    };
  }

  async rename(companyId: number, userId: number, name: string) {
    const c = await this.load(companyId, userId);
    if (c.ownerId !== userId) throw fail(HttpStatus.FORBIDDEN, "NOT_OWNER");
    c.name = name.trim().slice(0, 60) || c.name;
    await this.companies.save(c);
    return this.view(c, userId);
  }

  async remove(companyId: number, userId: number) {
    const c = await this.load(companyId, userId);
    if (c.ownerId !== userId) throw fail(HttpStatus.FORBIDDEN, "NOT_OWNER");
    await this.companies.delete({ id: companyId });
    return { ok: true };
  }

  async newInvite(companyId: number, userId: number) {
    const c = await this.load(companyId, userId);
    if (c.ownerId !== userId) throw fail(HttpStatus.FORBIDDEN, "NOT_OWNER");
    c.inviteCode = newCode();
    await this.companies.save(c);
    return { inviteCode: c.inviteCode };
  }

  /** Join by the code of an invitation link. */
  async join(userId: number, code: string) {
    const c = await this.companies.findOne({ where: { inviteCode: code } });
    if (!c) throw fail(HttpStatus.NOT_FOUND, "INVITE_NOT_FOUND");
    if (c.ownerId === userId || (await this.members.findOne({ where: { companyId: c.id, userId } }))) return this.view(c, userId);
    if ((await this.members.count({ where: { companyId: c.id } })) + 1 >= COMPANY_MAX_MEMBERS) throw fail(HttpStatus.CONFLICT, "COMPANY_FULL");
    await this.members.save({ companyId: c.id, userId });
    return this.view(c, userId);
  }

  /** A member leaves, or the owner removes a member (`target`). */
  async leave(companyId: number, userId: number, target = userId) {
    const c = await this.load(companyId, userId);
    if (target === c.ownerId) throw fail(HttpStatus.BAD_REQUEST, "OWNER_CANNOT_LEAVE");
    if (target !== userId && c.ownerId !== userId) throw fail(HttpStatus.FORBIDDEN, "NOT_OWNER");
    await this.members.delete({ companyId, userId: target });
    return { ok: true };
  }

  // ---- statistics

  private async rows(companyId: number, period: Period): Promise<{ rows: GameRow[]; games: CompanyGameEntity[] }> {
    const from = periodStart(period);
    const games = await this.games.find({ where: { companyId, ...(from ? { endedAt: MoreThanOrEqual(from) } : {}) }, order: { endedAt: "DESC" } });
    const players = games.length ? await this.gamePlayers.find({ where: { gameId: In(games.map((g) => g.id)) } }) : [];
    return { games, rows: games.map((g) => ({ game: g, players: players.filter((p) => p.gameId === g.id) })) };
  }

  async stats(companyId: number, userId: number, period: Period) {
    const c = await this.load(companyId, userId);
    const { rows, games } = await this.rows(companyId, period);
    const ids = new Set<number>([c.ownerId]);
    rows.forEach((r) => r.players.forEach((p) => ids.add(p.userId)));
    const names = await this.names([...ids]);
    const ownerPlus = !!this.subscription && (await this.subscription.isPlus(c.ownerId));
    return {
      company: await this.view(c, userId),
      /** after the owner's subscription ends the numbers are read-only: new games are not counted */
      readOnly: !ownerPlus,
      ...companyStats(rows, names),
      history: games.slice(0, 50).map((g) => ({
        id: g.id,
        at: g.endedAt,
        mode: g.mode,
        teams: g.teamsCount,
        agents: g.agents,
        winner: g.winner,
        reason: g.reason,
      })),
    };
  }

  async exportCsv(companyId: number, userId: number): Promise<string> {
    await this.load(companyId, userId);
    const { games } = await this.rows(companyId, "all");
    return toCsv([
      ["date", "mode", "squads", "agents", "winner", "reason", "minutes", "words found", "own words"],
      ...games.map((g) => [g.endedAt.toISOString(), g.mode, g.teamsCount, g.agents, g.winner ?? "", g.reason ?? "", Math.round(g.durationSec / 60), g.found, g.total]),
      ]);
  }

  // ---- the game feed

  /** Called when a game ends in a room made for a company. Counts a game once; never throws into the game. */
  async recordGame(state: GameState): Promise<void> {
    try {
      const companyId = state.companyId;
      if (!companyId) return;
      const c = await this.companies.findOne({ where: { id: companyId } });
      if (!c || !this.subscription || !(await this.subscription.isPlus(c.ownerId))) return;
      const rec = companyGameRecord(state, companyId);
      if (!rec) return;
      let game: CompanyGameEntity;
      try {
        game = await this.games.save(rec.game);
      } catch (e) {
        if ((e as { code?: string }).code === "23505") return;
        throw e;
      }
      await this.gamePlayers.save(rec.players.map((p) => ({ ...p, gameId: game.id, companyId })));
    } catch (e) {
      this.logger.error(`recordGame failed: ${(e as Error).message}`);
    }
  }
}
