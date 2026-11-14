import { Injectable, Logger, Optional } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { LessThanOrEqual, Like, Repository } from "typeorm";

import {
  UserAchievementEntity,
  UserEntity,
  UserLanguageStatEntity,
  UserMissionEntity,
  UserWordEntity,
  UserXpEntity,
} from "@entities";

import {
  ACHIEVEMENTS,
  AchievementDef,
  dayKey,
  levelAtLeast,
  levelFor,
  MissionDef,
  nextReview,
  pickDailyMissions,
  ProgressEvent,
  rankFor,
  REVIEW_SESSION_SIZE,
  secondsToMidnight,
  streakDays,
  WEEKLY_MISSION,
  weekKey,
  XP_BY_EVENT,
  XP_DAILY_MISSION,
  XP_WEEKLY_MISSION,
} from "./progress.rules";
import { EconomyService } from "./economy.service";

export interface RecordOptions {
  /** Identifies this occurrence (game + card, …). The same key never pays twice. */
  eventKey: string;
  amount?: number;
  languageId?: number;
  at?: Date;
}

const isDuplicate = (e: unknown) => (e as { code?: string })?.code === "23505";

/**
 * XP, ranks, missions and achievements. Everything is fed by game events through
 * `record()`, which is idempotent: a repeated event neither pays XP nor counts twice.
 * Guests have no account and earn nothing.
 */
@Injectable()
export class ProgressService {
  private readonly logger = new Logger("ProgressService");
  private readonly accounts = new Map<number, { ok: boolean; tz: string; at: number }>();

  constructor(
    @InjectRepository(UserXpEntity) private readonly xp: Repository<UserXpEntity>,
    @InjectRepository(UserAchievementEntity)
    private readonly achievements: Repository<UserAchievementEntity>,
    @InjectRepository(UserMissionEntity)
    private readonly missions: Repository<UserMissionEntity>,
    @InjectRepository(UserLanguageStatEntity)
    private readonly languages: Repository<UserLanguageStatEntity>,
    @InjectRepository(UserWordEntity) private readonly words: Repository<UserWordEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    /** Pays the Seals of a finished mission; absent in tests that do not care about the economy. */
    @Optional() private readonly economy?: EconomyService,
  ) {}

  /** A real account (not a guest) and its time zone; cached for a few minutes. */
  private async account(userId: number) {
    const cached = this.accounts.get(userId);
    if (cached && Date.now() - cached.at < 5 * 60_000) return cached;
    const user = await this.users.findOne({ where: { id: userId } });
    const entry = {
      ok: !!user && (user.type?.level ?? 0) >= 1,
      tz: user?.timezone || "UTC",
      at: Date.now(),
    };
    this.accounts.set(userId, entry);
    return entry;
  }

  async setTimezone(userId: number, tz: string) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
    } catch {
      return;
    }
    const entry = await this.account(userId);
    if (entry.tz !== tz) {
      await this.users.update(userId, { timezone: tz });
      this.accounts.delete(userId);
    }
  }

  /** Never throws: progress must not break a game. */
  async record(userId: number, event: ProgressEvent, opts: RecordOptions): Promise<void> {
    try {
      const account = await this.account(userId);
      if (!account.ok) return;
      const amount = opts.amount ?? 1;

      const xp = XP_BY_EVENT[event];
      if (xp) {
        const fresh = await this.award(userId, event, `${event}:${opts.eventKey}`, xp * amount);
        if (!fresh) return; // seen before: nothing else counts twice either
      } else if (!(await this.claim(userId, `${event}:${opts.eventKey}`))) {
        return;
      }

      if (opts.languageId && event === "word_guessed") {
        await this.bumpLanguage(userId, opts.languageId, "guessed", amount);
      }
      await this.countAchievements(userId, event, amount);
      await this.countMissions(userId, event, amount, opts.at ?? new Date(), account.tz);
    } catch (e) {
      this.logger.error(`record ${event} for ${userId}: ${(e as Error).message}`);
    }
  }

  /** XP-less events still need once-only protection: a zero-XP row marks them as seen. */
  private claim(userId: number, eventKey: string) {
    return this.award(userId, "seen", eventKey, 0);
  }

  private async award(userId: number, kind: string, eventKey: string, amount: number) {
    try {
      await this.xp.insert({ userId, eventKey, kind, amount });
      return true;
    } catch (e) {
      if (isDuplicate(e)) return false;
      throw e;
    }
  }

  private async bumpLanguage(
    userId: number,
    languageId: number,
    field: "guessed" | "missed",
    by: number,
  ) {
    // a single atomic upsert that adds to the running total
    await this.languages.query(
      `INSERT INTO "user_language_stat_entity" ("userId", "languageId", "${field}")
       VALUES ($1, $2, $3)
       ON CONFLICT ("userId", "languageId")
       DO UPDATE SET "${field}" = "user_language_stat_entity"."${field}" + EXCLUDED."${field}"`,
      [userId, languageId, by],
    );
  }

  private async countAchievements(userId: number, event: ProgressEvent, by: number) {
    for (const def of ACHIEVEMENTS.filter((a) => a.event === event)) {
      let row = await this.achievements.findOne({ where: { userId, key: def.key } });
      if (!row) {
        try {
          row = await this.achievements.save({ userId, key: def.key, progress: 0 });
        } catch (e) {
          if (!isDuplicate(e)) throw e;
          row = await this.achievements.findOne({ where: { userId, key: def.key } });
        }
      }
      if (row.unlockedAt) continue;
      await this.achievements.increment({ id: row.id }, "progress", by);
      if (row.progress + by >= def.target) {
        await this.achievements.update(row.id, { unlockedAt: new Date() });
      }
    }
  }

  private async countMissions(
    userId: number,
    event: ProgressEvent,
    by: number,
    at: Date,
    tz: string,
  ) {
    const day = dayKey(at, tz);
    const todays = [
      ...pickDailyMissions(userId, day).map((m) => ({ m, period: day })),
      { m: WEEKLY_MISSION, period: weekKey(at, tz) },
    ].filter(({ m }) => m.event === event);

    for (const { m, period } of todays) {
      const row = await this.ensureMission(userId, period, m);
      if (row.completedAt) continue;
      const progress = Math.min(row.progress + by, m.target);
      const done = progress >= m.target;
      await this.missions.update(row.id, {
        progress,
        completedAt: done ? new Date() : null,
      });
      if (done) {
        await this.award(
          userId,
          "mission",
          `mission:${period}:${m.key}`,
          m.weekly ? XP_WEEKLY_MISSION : XP_DAILY_MISSION,
        );
        // Seals for the mission; the refKey makes a replay pay nothing
        if (m.coins > 0) {
          await this.economy?.credit(userId, m.coins, "mission", `mission:${userId}:${period}:${m.key}`);
        }
      }
    }
  }

  private async ensureMission(userId: number, periodKey: string, m: MissionDef) {
    const where = { userId, periodKey, missionKey: m.key };
    const found = await this.missions.findOne({ where });
    if (found) return found;
    try {
      return await this.missions.save({ ...where, progress: 0, coins: m.coins });
    } catch (e) {
      if (!isDuplicate(e)) throw e;
      return this.missions.findOneOrFail({ where });
    }
  }

  /** Words of the player's squad that stayed closed; feeds "My dictionary" and the language table. */
  async recordMissed(
    userId: number,
    languageId: number,
    words: { key: string; texts: { l: number; t: string }[] }[],
    eventKey: string,
  ) {
    try {
      const account = await this.account(userId);
      if (!account.ok || !words.length) return;
      if (!(await this.claim(userId, `missed:${eventKey}`))) return;
      await this.bumpLanguage(userId, languageId, "missed", words.length);
      for (const w of words) {
        await this.words
          .createQueryBuilder()
          .insert()
          .values({ userId, key: w.key, texts: w.texts })
          .orIgnore()
          .execute();
      }
    } catch (e) {
      this.logger.error(`recordMissed for ${userId}: ${(e as Error).message}`);
    }
  }

  // ---- review ("Repeat · 2 min") -------------------------------------------------

  /** Words that are due now, at most one session. */
  async reviewSession(userId: number) {
    const due = await this.words.find({
      where: { userId, dueAt: LessThanOrEqual(new Date()) },
      order: { dueAt: "ASC" },
      take: REVIEW_SESSION_SIZE,
    });
    return due.map((w) => ({ id: w.id, texts: w.texts, box: w.box }));
  }

  async dueCount(userId: number): Promise<number> {
    return this.words.count({ where: { userId, dueAt: LessThanOrEqual(new Date()) } });
  }

  /** The player answered one card. Unknown ids are ignored (the word is not theirs). */
  async answerReview(userId: number, wordId: number, known: boolean) {
    const w = await this.words.findOne({ where: { id: wordId, userId } });
    if (!w) return { ok: false };
    Object.assign(w, nextReview(w.box, known, new Date()));
    await this.words.save(w);
    // one record per local day feeds the "A week in a row" achievement
    const now = new Date();
    const { tz } = await this.account(userId);
    void this.record(userId, "review_day", { eventKey: dayKey(now, tz), at: now });
    return { ok: true, box: w.box, dueAt: w.dueAt, left: await this.dueCount(userId) };
  }

  // ---- reading -------------------------------------------------------------------

  async totalXp(userId: number): Promise<number> {
    const row = await this.xp
      .createQueryBuilder("x")
      .select("COALESCE(SUM(x.amount), 0)", "sum")
      .where("x.userId = :userId", { userId })
      .getRawOne();
    return Number(row?.sum ?? 0);
  }

  async overview(userId: number, tzFromClient?: string, now = new Date()) {
    if (tzFromClient) await this.setTimezone(userId, tzFromClient);
    const tz = (await this.account(userId)).tz;
    const day = dayKey(now, tz);
    const week = weekKey(now, tz);

    const total = await this.totalXp(userId);
    const todayRow = await this.xp
      .createQueryBuilder("x")
      .select("COALESCE(SUM(x.amount), 0)", "sum")
      .where("x.userId = :userId AND x.createdAt >= :from", {
        userId,
        from: new Date(now.getTime() - 86400_000),
      })
      .getRawOne();

    const defs = [
      ...pickDailyMissions(userId, day).map((m) => ({ m, period: day })),
      { m: WEEKLY_MISSION, period: week },
    ];
    const rows = await this.missions.find({
      where: defs.map(({ m, period }) => ({ userId, periodKey: period, missionKey: m.key })),
    });
    const missions = defs.map(({ m, period }) => {
      const row = rows.find((r) => r.periodKey === period && r.missionKey === m.key);
      return {
        key: m.key,
        weekly: !!m.weekly,
        event: m.event,
        target: m.target,
        progress: row?.progress ?? 0,
        done: !!row?.completedAt,
        coins: m.coins,
        xp: m.weekly ? XP_WEEKLY_MISSION : XP_DAILY_MISSION,
      };
    });

    const langs = await this.languages.find({ where: { userId } });
    const dictionary = await this.words.count({ where: { userId } });
    const reviewDays = (
      await this.xp.find({ where: { userId, eventKey: Like("review_day:%") } })
    ).map((r) => r.eventKey.slice("review_day:".length));
    const streak = streakDays(reviewDays, dayKey(new Date(), (await this.account(userId)).tz));
    const achRows = await this.achievements.find({ where: { userId } });
    const maxGuessed = Math.max(0, ...langs.map((l) => l.guessed));
    const derived = (def: AchievementDef): number => {
      switch (def.derived) {
        case "languages":
          return langs.filter((l) => l.guessed > 0).length;
        case "dictionary":
          return dictionary;
        case "level_b1":
          return levelAtLeast(maxGuessed, "B1") ? 1 : 0;
        case "native":
          return maxGuessed;
        case "streak":
          return streak;
        default:
          return 0;
      }
    };
    const achievements = ACHIEVEMENTS.map((def) => {
      const row = achRows.find((r) => r.key === def.key);
      const progress = def.derived ? derived(def) : (row?.progress ?? 0);
      return {
        key: def.key,
        branch: def.branch,
        target: def.target,
        progress: Math.min(progress, def.target),
        unlocked: !def.soon && (!!row?.unlockedAt || progress >= def.target),
        rare: !!def.rare,
        soon: !!def.soon,
      };
    });

    const sample = await this.words.find({
      where: { userId },
      order: { createdAt: "DESC" },
      take: 6,
    });

    return {
      xp: total,
      xpDay: Number(todayRow?.sum ?? 0),
      rank: rankFor(total),
      missions,
      missionsResetIn: secondsToMidnight(now, tz),
      achievements,
      languages: langs.map((l) => ({
        languageId: l.languageId,
        met: l.guessed + l.missed,
        learned: l.guessed,
        accuracy: l.guessed + l.missed ? Math.round((l.guessed / (l.guessed + l.missed)) * 100) : 0,
        level: levelFor(l.guessed),
      })),
      dictionary: { count: dictionary, due: await this.dueCount(userId), sample: sample.map((w) => w.texts) },
    };
  }
}
