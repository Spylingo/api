import { HttpException, HttpStatus, Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";

import {
  AcademyClassEntity,
  AcademyGameEntity,
  AcademyGameStudentEntity,
  AcademyMissionEntity,
  AcademyStudentEntity,
  AcademyTeacherEntity,
  AcademyWordStatEntity,
} from "@entities";

import {
  accuracy,
  hardWords,
  masteredWords,
  squadResult,
  teamCards,
  toCsv,
  WordResult,
  wordKeyOf,
} from "./academy.report";
import { PLAN_LIMITS } from "./academy.rules";
import { gameKeyOf } from "./progress.hooks";
import { weekKey } from "./progress.rules";
import type { GameState } from "./game.types";

const fail = (status: HttpStatus, code: string) => new HttpException({ message: code, code }, status);

/** Lesson reports: fed by the end of every game in a lesson room, read by the teacher. */
@Injectable()
export class AcademyReportService {
  private readonly logger = new Logger("AcademyReportService");

  constructor(
    @InjectRepository(AcademyClassEntity) private readonly classes: Repository<AcademyClassEntity>,
    @InjectRepository(AcademyStudentEntity) private readonly students: Repository<AcademyStudentEntity>,
    @InjectRepository(AcademyGameEntity) private readonly games: Repository<AcademyGameEntity>,
    @InjectRepository(AcademyGameStudentEntity) private readonly gameStudents: Repository<AcademyGameStudentEntity>,
    @InjectRepository(AcademyWordStatEntity) private readonly wordStats: Repository<AcademyWordStatEntity>,
    @InjectRepository(AcademyMissionEntity) private readonly missions: Repository<AcademyMissionEntity>,
    @InjectRepository(AcademyTeacherEntity) private readonly teachers: Repository<AcademyTeacherEntity>,
  ) {}

  /** Called when a game in a lesson room ends. Counts the game once; never throws into the game. */
  async recordGame(state: GameState): Promise<void> {
    try {
      if (!state.classId || state.reason === "abandoned" || state.reason === "round") return;
      const classId = state.classId;
      const klass = await this.classes.findOne({ where: { id: classId } });
      if (!klass) return;

      const cards = state.cards as unknown as { kind: string; revealed: boolean; texts: { l: number; t: string }[] }[];
      const own = teamCards(cards);
      const guessed = own.filter((c) => c.revealed).length;

      let game: AcademyGameEntity;
      try {
        game = await this.games.save({
          classId,
          gameKey: gameKeyOf(state),
          wordListId: klass.wordListId ?? null,
          mode: state.settings.mode,
          guessed,
          missed: own.length - guessed,
        });
      } catch (e) {
        if ((e as { code?: string }).code === "23505") return; // this game is already counted
        throw e;
      }

      const lang = state.settings.languageWords.id;
      for (const c of own) {
        const key = wordKeyOf(c, lang);
        if (!key) continue;
        await this.wordStats.query(
          `INSERT INTO "academy_word_stat_entity" ("classId", "wordKey", "texts", "guessed", "missed")
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT ("classId", "wordKey")
           DO UPDATE SET "guessed" = "academy_word_stat_entity"."guessed" + EXCLUDED."guessed",
                         "missed" = "academy_word_stat_entity"."missed" + EXCLUDED."missed"`,
          [classId, key, JSON.stringify(c.texts), c.revealed ? 1 : 0, c.revealed ? 0 : 1],
        );
      }

      const people = Object.values(state.players).filter((p) => p.team);
      if (!people.length) return;
      const students = await this.students.find({ where: { classId } });
      const byUser = new Map(students.filter((s) => s.userId).map((s) => [s.userId, s]));
      for (const p of people) {
        const student = byUser.get(p.id);
        if (!student) continue; // the teacher and guests are not students
        const r = squadResult(cards, p.team as string);
        await this.gameStudents.save({ gameId: game.id, studentId: student.id, guessed: r.guessed, missed: r.missed });
      }
    } catch (e) {
      this.logger.error(`recordGame: ${(e as Error).message}`);
    }
  }

  private async limits(userId: number) {
    const t = await this.teachers.findOne({ where: { userId } });
    const active = t && t.plan !== "free" && (!t.planUntil || t.planUntil > new Date());
    return PLAN_LIMITS[active ? t.plan : "free"];
  }

  /**
   * The class report. Everyone gets the class summary and the words; per-student results,
   * the mission board and the CSV export are for the Academy plan.
   */
  async report(userId: number, classId: number, now = new Date()) {
    const klass = await this.classes.findOne({ where: { id: classId, teacherId: userId } });
    if (!klass) throw fail(HttpStatus.NOT_FOUND, "CLASS_NOT_FOUND");
    const paid = (await this.limits(userId)).missions;

    const games = await this.games.find({ where: { classId }, order: { playedAt: "DESC" } });
    const gGuessed = games.reduce((a, g) => a + g.guessed, 0);
    const gMissed = games.reduce((a, g) => a + g.missed, 0);

    const stats = await this.wordStats.find({ where: { classId } });
    const words: WordResult[] = stats.map((w) => ({
      word: w.texts.find((t) => t.t.toLowerCase() === w.wordKey)?.t ?? w.wordKey,
      translation: w.texts.find((t) => t.t.toLowerCase() !== w.wordKey)?.t ?? "",
      guessed: w.guessed,
      missed: w.missed,
      accuracy: accuracy(w.guessed, w.missed),
    }));

    const out: Record<string, unknown> = {
      paid,
      games: games.length,
      accuracy: accuracy(gGuessed, gMissed),
      wordsSeen: words.length,
      hardWords: hardWords(words),
      masteredWords: masteredWords(words),
      recent: games.slice(0, 5).map((g) => ({ at: g.playedAt, mode: g.mode, guessed: g.guessed, missed: g.missed })),
    };
    if (!paid) return out;

    const roster = await this.students.find({ where: { classId }, order: { name: "ASC" } });
    const ids = new Set(roster.map((s) => s.id));
    const gameIds = new Map(games.map((g) => [g.id, g]));
    const rows = games.length
      ? (await this.gameStudents.find({ where: { gameId: In(games.map((g) => g.id)) } })).filter((r) => ids.has(r.studentId))
      : [];

    const monday = new Date(`${weekKey(now, "UTC")}T00:00:00Z`);
    const mission = await this.missions.findOne({ where: { classId, weekKey: weekKey(now, "UTC") } });
    const countsForMission = (gameId: number) => {
      const g = gameIds.get(gameId)!;
      return g.playedAt >= monday && (!mission?.wordListId || g.wordListId === mission.wordListId);
    };

    out.students = roster.map((s) => {
      const mine = rows.filter((r) => r.studentId === s.id);
      const guessed = mine.reduce((a, r) => a + r.guessed, 0);
      const missed = mine.reduce((a, r) => a + r.missed, 0);
      const weekGames = mine.filter((r) => countsForMission(r.gameId)).length;
      return {
        id: s.id,
        name: s.name,
        nick: s.nick ?? null,
        games: mine.length,
        accuracy: accuracy(guessed, missed),
        weekGames,
        missionDone: !!mission && weekGames >= mission.target,
      };
    });
    const list = out.students as { weekGames: number; missionDone: boolean }[];
    out.mission = mission
      ? {
          weekKey: mission.weekKey,
          target: mission.target,
          done: list.filter((s) => s.missionDone).length,
          inProgress: list.filter((s) => !s.missionDone && s.weekGames > 0).length,
          notStarted: list.filter((s) => s.weekGames === 0).length,
        }
      : null;
    return out;
  }

  /** CSV of the class: a row per student, then a row per word. Academy plan only. */
  async exportCsv(userId: number, classId: number) {
    const r = (await this.report(userId, classId)) as {
      paid: boolean;
      students?: { name: string; nick: string | null; games: number; accuracy: number; weekGames: number }[];
    };
    if (!r.paid) throw fail(HttpStatus.PAYMENT_REQUIRED, "REPORT_NEED_ACADEMY");
    const stats = await this.wordStats.find({ where: { classId } });
    return toCsv([
      ["student", "call sign", "games", "accuracy %", "games this week"],
      ...(r.students ?? []).map((s) => [s.name, s.nick ?? "", s.games, s.accuracy, s.weekGames]),
      [],
      ["word", "translation", "guessed", "missed", "accuracy %"],
      ...stats.map((w) => [
        w.texts.find((t) => t.t.toLowerCase() === w.wordKey)?.t ?? w.wordKey,
        w.texts.find((t) => t.t.toLowerCase() !== w.wordKey)?.t ?? "",
        w.guessed,
        w.missed,
        accuracy(w.guessed, w.missed),
      ]),
    ]);
  }

  /** Called when a student is removed: their per-game results go too ("deleting erases all data"). */
  async eraseStudent(studentId: number) {
    await this.gameStudents.delete({ studentId });
  }
}
