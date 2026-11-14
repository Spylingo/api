import { HttpException, HttpStatus, Injectable, Optional } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { compare, hash } from "bcrypt";
import { randomBytes, randomInt } from "crypto";
import type { Request, Response } from "express";
import { Repository } from "typeorm";

import {
  AcademyClassEntity,
  AcademyGameStudentEntity,
  AcademyMissionEntity,
  AcademyStudentEntity,
  AcademyTeacherEntity,
  AcademyWordListEntity,
  SchoolEntity,
  SchoolMemberEntity,
  TypeUserEntity,
  UserEntity,
  WordSetEntity,
} from "@entities";

import {
  ADJECTIVES_ALL,
  ANIMALS_ALL,
  AcademyPlan,
  formatClassCode,
  generateClassCode,
  generatePin,
  isPin,
  MAX_LIST_WORDS,
  MAX_PIN_FAILS,
  MAX_STUDENTS_PER_ADD,
  MIN_LIST_WORDS,
  nickOptions,
  normalizeClassCode,
  parseRoster,
  parseWordCsv,
  PLAN_LIMITS,
  WordRow,
  wordListIssues,
} from "./academy.rules";
import { weekKey } from "./progress.rules";
import { AcademyLessonService } from "./academy-lesson.service";
import { AuthSessionService } from "./auth-session.service";
import { RedisService } from "./redis.service";

export const STUDENT_COOKIE = "student_session";
const STUDENT_SESSION_SECONDS = 8 * 60 * 60;
const PIN_HASH_ROUNDS = 8;

const fail = (status: HttpStatus, code: string, extra: Record<string, unknown> = {}) =>
  new HttpException({ message: code, code, ...extra }, status);

type StudentSession = { studentId: number; classId: number };

/**
 * Teacher side of the Academy: classes, rosters, PINs and word lists.
 * Plans limit the free tier to 1 class × 30 students × 3 lists.
 */
@Injectable()
export class AcademyService {
  constructor(
    @InjectRepository(AcademyTeacherEntity) private readonly teachers: Repository<AcademyTeacherEntity>,
    @InjectRepository(AcademyClassEntity) private readonly classes: Repository<AcademyClassEntity>,
    @InjectRepository(AcademyStudentEntity) private readonly students: Repository<AcademyStudentEntity>,
    @InjectRepository(AcademyWordListEntity) private readonly lists: Repository<AcademyWordListEntity>,
    @InjectRepository(AcademyMissionEntity) private readonly missions: Repository<AcademyMissionEntity>,
    private readonly redis: RedisService,
    @Optional() @InjectRepository(WordSetEntity) private readonly sets?: Repository<WordSetEntity>,
    @Optional() @InjectRepository(SchoolMemberEntity) private readonly schoolMembers?: Repository<SchoolMemberEntity>,
    @Optional() @InjectRepository(SchoolEntity) private readonly schools?: Repository<SchoolEntity>,
  ) {}

  // ---- teacher & limits ----------------------------------------------------------

  async teacher(userId: number): Promise<AcademyTeacherEntity> {
    const found = await this.teachers.findOne({ where: { userId } });
    if (found) return found;
    try {
      return await this.teachers.save({ userId, plan: "free" });
    } catch {
      return this.teachers.findOneOrFail({ where: { userId } });
    }
  }

  /** The school the teacher belongs to while its plan is paid. */
  async schoolOf(userId: number): Promise<{ schoolId: number; role: "admin" | "teacher" } | null> {
    const m = await this.schoolMembers?.findOne({ where: { userId } });
    if (!m) return null;
    const school = await this.schools?.findOne({ where: { id: m.schoolId } });
    if (!school || (school.paidUntil && school.paidUntil <= new Date())) return null;
    return { schoolId: m.schoolId, role: m.role };
  }

  private async limitsOf(userId: number) {
    const t = await this.teacher(userId);
    const active = t.plan !== "free" && (!t.planUntil || t.planUntil > new Date());
    const inSchool = !!(await this.schoolOf(userId));
    const plan: AcademyPlan = inSchool ? "school" : active ? t.plan : "free";
    return { plan, planUntil: t.planUntil ?? null, ...PLAN_LIMITS[plan] };
  }

  async overview(userId: number) {
    const limits = await this.limitsOf(userId);
    const classes = await this.classes.find({ where: { teacherId: userId }, order: { createdAt: "ASC" } });
    const counts = await this.students
      .createQueryBuilder("s")
      .select("s.classId", "classId")
      .addSelect("COUNT(*)", "n")
      .where("s.classId IN (:...ids)", { ids: classes.length ? classes.map((c) => c.id) : [0] })
      .groupBy("s.classId")
      .getRawMany();
    const lists = await this.lists.count({ where: { teacherId: userId } });
    const num = (v: number) => (v === Infinity ? null : v);
    return {
      plan: limits.plan,
      planUntil: limits.planUntil,
      limits: { classes: num(limits.classes), students: num(limits.students), lists: num(limits.lists), missions: limits.missions },
      usage: { classes: classes.length, lists },
      classes: classes.map((c) => ({
        id: c.id,
        name: c.name,
        code: formatClassCode(c.code),
        language: c.language,
        translation: c.translation,
        mode: c.mode,
        wordListId: c.wordListId ?? null,
        students: Number(counts.find((r) => Number(r.classId) === c.id)?.n ?? 0),
      })),
    };
  }

  // ---- classes ----------------------------------------------------------------------

  async createClass(
    userId: number,
    dto: { name: string; language: string; translation: string; mode?: string; wordListId?: number },
  ) {
    const limits = await this.limitsOf(userId);
    const have = await this.classes.count({ where: { teacherId: userId } });
    if (have >= limits.classes) throw fail(HttpStatus.PAYMENT_REQUIRED, "CLASS_LIMIT", { limit: limits.classes });
    if (dto.wordListId) await this.ownList(userId, dto.wordListId);

    for (let attempt = 0; attempt < 8; attempt++) {
      const code = generateClassCode();
      try {
        const saved = await this.classes.save({
          teacherId: userId,
          name: dto.name.trim().slice(0, 60),
          code,
          language: dto.language,
          translation: dto.translation,
          mode: dto.mode === "coop" ? "coop" : "translator",
          wordListId: dto.wordListId ?? null,
        });
        return { id: saved.id, code: formatClassCode(code) };
      } catch (e) {
        if ((e as { code?: string }).code !== "23505") throw e;
      }
    }
    throw fail(HttpStatus.INTERNAL_SERVER_ERROR, "CODE_COLLISION");
  }

  private async ownClass(userId: number, classId: number) {
    const found = await this.classes.findOne({ where: { id: classId, teacherId: userId } });
    if (!found) throw fail(HttpStatus.NOT_FOUND, "CLASS_NOT_FOUND");
    return found;
  }

  async getClass(userId: number, classId: number) {
    const c = await this.ownClass(userId, classId);
    const students = await this.students.find({ where: { classId }, order: { name: "ASC" } });
    return {
      id: c.id,
      name: c.name,
      code: formatClassCode(c.code),
      language: c.language,
      translation: c.translation,
      mode: c.mode,
      wordListId: c.wordListId ?? null,
      // PINs are never sent back: the teacher sees one only when it is issued or reset
      students: students.map((s) => ({ id: s.id, name: s.name, nick: s.nick ?? null, locked: s.locked })),
    };
  }

  /** Sets (or clears) the word list the class plays with. */
  async setClassList(userId: number, classId: number, wordListId: number | null) {
    await this.ownClass(userId, classId);
    if (wordListId) await this.ownList(userId, wordListId);
    await this.classes.update(classId, { wordListId });
    return { statusCode: 200 };
  }

  /** Deleting a class deletes its students with it (ON DELETE CASCADE). */
  async deleteClass(userId: number, classId: number) {
    await this.ownClass(userId, classId);
    await this.classes.delete({ id: classId });
    return { statusCode: 200 };
  }

  // ---- students ------------------------------------------------------------------------

  /** Adds students from pasted names / CSV and returns the fresh PIN of each (shown once). */
  async addStudents(userId: number, classId: number, text: string) {
    await this.ownClass(userId, classId);
    const names = parseRoster(text);
    if (!names.length) throw fail(HttpStatus.BAD_REQUEST, "EMPTY_ROSTER");
    if (names.length > MAX_STUDENTS_PER_ADD) throw fail(HttpStatus.BAD_REQUEST, "TOO_MANY_AT_ONCE", { max: MAX_STUDENTS_PER_ADD });

    const limits = await this.limitsOf(userId);
    const have = await this.students.count({ where: { classId } });
    if (have + names.length > limits.students) {
      throw fail(HttpStatus.PAYMENT_REQUIRED, "STUDENT_LIMIT", { limit: limits.students, have });
    }
    const existing = new Set((await this.students.find({ where: { classId } })).map((s) => s.name));
    const added: { id: number; name: string; pin: string }[] = [];
    for (const base of names) {
      let name = base;
      for (let n = 2; existing.has(name); n++) name = `${base} ${n}`;
      existing.add(name);
      const pin = generatePin();
      const row = await this.students.save({ classId, name, pinHash: await hash(pin, PIN_HASH_ROUNDS) });
      added.push({ id: row.id, name, pin });
    }
    return { added };
  }

  private async ownStudent(userId: number, classId: number, studentId: number) {
    await this.ownClass(userId, classId);
    const s = await this.students.findOne({ where: { id: studentId, classId } });
    if (!s) throw fail(HttpStatus.NOT_FOUND, "STUDENT_NOT_FOUND");
    return s;
  }

  /** A new PIN; also lifts the lock after 5 wrong attempts. */
  async resetPin(userId: number, classId: number, studentId: number) {
    const s = await this.ownStudent(userId, classId, studentId);
    const pin = generatePin();
    await this.students.update(s.id, { pinHash: await hash(pin, PIN_HASH_ROUNDS), pinFails: 0, locked: false });
    return { pin };
  }

  /** Removes the student and everything stored about them. */
  async removeStudent(userId: number, classId: number, studentId: number) {
    const s = await this.ownStudent(userId, classId, studentId);
    await this.students.manager.delete(AcademyGameStudentEntity, { studentId: s.id });
    await this.students.delete({ id: s.id });
    return { statusCode: 200 };
  }

  // ---- word lists -----------------------------------------------------------------------

  /** A list the teacher may use: their own or one shared with their school. */
  private async ownList(userId: number, id: number) {
    const found = await this.lists.findOne({ where: { id } });
    if (found && found.teacherId !== userId) {
      const school = found.schoolId ? await this.schoolOf(userId) : null;
      if (!school || school.schoolId !== found.schoolId) throw fail(HttpStatus.NOT_FOUND, "LIST_NOT_FOUND");
    }
    if (!found) throw fail(HttpStatus.NOT_FOUND, "LIST_NOT_FOUND");
    return found;
  }

  /** A list the teacher may change or delete: the author, or the school admin for a shared list. */
  private async editableList(userId: number, id: number) {
    const found = await this.ownList(userId, id);
    if (found.teacherId !== userId && (await this.schoolOf(userId))?.role !== "admin") {
      throw fail(HttpStatus.FORBIDDEN, "LIST_NOT_EDITABLE");
    }
    return found;
  }

  /** Preview of a CSV import: the rows and what is wrong with them. */
  previewCsv(text: string) {
    const rows = parseWordCsv(text).slice(0, MAX_LIST_WORDS);
    return { rows, issues: wordListIssues(rows), enough: rows.length >= MIN_LIST_WORDS };
  }

  private validateWords(words: WordRow[]) {
    const rows = words.map((r) => ({ w: String(r.w ?? "").trim(), t: String(r.t ?? "").trim(), ...(r.topic ? { topic: String(r.topic).trim() } : {}) }));
    if (rows.length > MAX_LIST_WORDS) throw fail(HttpStatus.BAD_REQUEST, "TOO_MANY_WORDS", { max: MAX_LIST_WORDS });
    if (rows.length < MIN_LIST_WORDS) throw fail(HttpStatus.BAD_REQUEST, "TOO_FEW_WORDS", { min: MIN_LIST_WORDS, have: rows.length });
    const issues = wordListIssues(rows);
    if (issues.length) throw fail(HttpStatus.UNPROCESSABLE_ENTITY, "WORD_ISSUES", { issues });
    return rows;
  }

  async createList(
    userId: number,
    dto: { name: string; level?: string; language: string; translation: string; words: WordRow[] },
  ) {
    const limits = await this.limitsOf(userId);
    const have = await this.lists.count({ where: { teacherId: userId } });
    if (have >= limits.lists) throw fail(HttpStatus.PAYMENT_REQUIRED, "LIST_LIMIT", { limit: limits.lists });
    const words = this.validateWords(dto.words);
    const saved = await this.lists.save({
      teacherId: userId,
      name: dto.name.trim().slice(0, 80),
      level: dto.level ?? null,
      language: dto.language,
      translation: dto.translation,
      words,
    });
    return { id: saved.id };
  }

  async updateList(userId: number, id: number, dto: { name?: string; level?: string; words?: WordRow[] }) {
    const list = await this.editableList(userId, id);
    const patch: Partial<AcademyWordListEntity> = {};
    if (dto.name) patch.name = dto.name.trim().slice(0, 80);
    if (dto.level !== undefined) patch.level = dto.level;
    if (dto.words) patch.words = this.validateWords(dto.words);
    await this.lists.update(list.id, patch);
    return { statusCode: 200 };
  }

  /** Ready packs the admin marked free for teachers (levels A1–B2); a teacher copies one into their own lists. */
  async readyLists() {
    const rows = (await this.sets?.find({ where: { kind: "pack", active: true, academyFree: true }, order: { level: "ASC", name: "ASC" } })) ?? [];
    return rows.map((s) => ({ id: s.id, name: s.name, level: s.level, language: s.language, translation: s.translation, count: s.words.length }));
  }

  async copyReadyList(userId: number, setId: number) {
    const set = await this.sets?.findOne({ where: { id: setId, kind: "pack", active: true, academyFree: true } });
    if (!set) throw fail(HttpStatus.NOT_FOUND, "SET_NOT_FOUND");
    return this.createList(userId, { name: set.name, level: set.level ?? undefined, language: set.language, translation: set.translation, words: set.words });
  }

  async getLists(userId: number) {
    const school = await this.schoolOf(userId);
    const own = await this.lists.find({ where: { teacherId: userId }, order: { createdAt: "ASC" } });
    const shared = school
      ? (await this.lists.find({ where: { schoolId: school.schoolId }, order: { createdAt: "ASC" } })).filter((l) => l.teacherId !== userId)
      : [];
    return [...own, ...shared].map((l) => ({
      id: l.id,
      name: l.name,
      level: l.level ?? null,
      language: l.language,
      translation: l.translation,
      count: l.words.length,
      shared: !!l.schoolId,
      mine: l.teacherId === userId,
    }));
  }

  /** Share one of my lists with the school's department (or take it back). */
  async shareList(userId: number, id: number, share: boolean) {
    const list = await this.lists.findOne({ where: { id, teacherId: userId } });
    if (!list) throw fail(HttpStatus.NOT_FOUND, "LIST_NOT_FOUND");
    const school = await this.schoolOf(userId);
    if (share && !school) throw fail(HttpStatus.FORBIDDEN, "NO_SCHOOL");
    await this.lists.update(list.id, { schoolId: share ? school!.schoolId : null });
    return { shared: share };
  }

  async getList(userId: number, id: number) {
    const l = await this.ownList(userId, id);
    return { id: l.id, name: l.name, level: l.level ?? null, language: l.language, translation: l.translation, words: l.words };
  }

  async deleteList(userId: number, id: number) {
    const l = await this.editableList(userId, id);
    await this.classes.update({ wordListId: l.id }, { wordListId: null });
    await this.lists.delete({ id: l.id });
    return { statusCode: 200 };
  }

  // ---- weekly mission (paid plans) --------------------------------------------------------

  async setMission(userId: number, classId: number, dto: { wordListId?: number; mode?: string; target: number }, now = new Date()) {
    const c = await this.ownClass(userId, classId);
    const limits = await this.limitsOf(userId);
    if (!limits.missions) throw fail(HttpStatus.PAYMENT_REQUIRED, "MISSIONS_NEED_ACADEMY");
    const target = Math.min(Math.max(Math.round(dto.target), 1), 10);
    const wordListId = dto.wordListId ?? c.wordListId ?? null;
    if (wordListId) await this.ownList(userId, wordListId);
    const key = weekKey(now, "UTC");
    const existing = await this.missions.findOne({ where: { classId, weekKey: key } });
    const values = { wordListId, mode: dto.mode === "coop" ? "coop" : "translator", target };
    if (existing) await this.missions.update(existing.id, values);
    else await this.missions.save({ classId, weekKey: key, ...values });
    return { weekKey: key, ...values };
  }
}

/**
 * Student side: a class code, then "who are you" and the personal PIN. No accounts, no email.
 * Five wrong PINs lock that student until the teacher resets the PIN.
 */
@Injectable()
export class AcademyJoinService {
  constructor(
    @InjectRepository(AcademyClassEntity) private readonly classes: Repository<AcademyClassEntity>,
    @InjectRepository(AcademyStudentEntity) private readonly students: Repository<AcademyStudentEntity>,
    private readonly redis: RedisService,
    @InjectRepository(UserEntity) private readonly users?: Repository<UserEntity>,
    @InjectRepository(TypeUserEntity) private readonly types?: Repository<TypeUserEntity>,
    private readonly authSession?: AuthSessionService,
    private readonly lessons?: AcademyLessonService,
  ) {}

  /**
   * The student plays as a hidden guest user (created with the call sign), so the whole
   * game — sockets, seats, turns — works unchanged. Rooms outside the class refuse it.
   */
  private async gameUser(student: AcademyStudentEntity, nick: string): Promise<UserEntity> {
    if (student.userId) {
      const found = await this.users.findOne({ where: { id: student.userId } });
      if (found) return found;
    }
    const guestType = await this.types.findOne({ where: { type: "guest" } });
    if (!guestType) throw fail(HttpStatus.INTERNAL_SERVER_ERROR, "NO_GUEST_TYPE");
    let username = nick.slice(0, 30);
    for (let i = 0; i < 5 && (await this.users.findOne({ where: { username } })); i++) {
      username = `${nick.slice(0, 24)}_${randomInt(1000, 10000)}`;
    }
    const user = new UserEntity();
    user.type = guestType;
    user.username = username;
    user.color = `#${randomInt(0x222222, 0xdddddd).toString(16).padStart(6, "0")}`;
    // nobody can sign in with a password: the student gets in only through the class
    user.password = randomBytes(32).toString("hex");
    user.dateRecover = new Date();
    const saved = await this.users.save(user);
    await this.students.update(student.id, { userId: saved.id });
    return saved;
  }

  private ip(req: Request) {
    return (req.ip || req.socket?.remoteAddress || "").slice(0, 64);
  }

  /** At most 30 code guesses per 10 minutes from one address. */
  private async throttle(req: Request) {
    const n = await this.redis.incr(`academy:codes:${this.ip(req)}`, 600);
    if (n > 30) throw fail(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS");
  }

  private async classByCode(code: string) {
    const normalized = normalizeClassCode(code);
    const found = normalized.length === 6 ? await this.classes.findOne({ where: { code: normalized } }) : null;
    if (!found) throw fail(HttpStatus.NOT_FOUND, "CLASS_NOT_FOUND");
    return found;
  }

  /** Step 1: does the class exist, and who is in it (names only, as the teacher typed them). */
  async lookup(req: Request, code: string) {
    await this.throttle(req);
    const c = await this.classByCode(code);
    const students = await this.students.find({ where: { classId: c.id }, order: { name: "ASC" } });
    return {
      name: c.name,
      language: c.language,
      students: students.map((s) => ({ id: s.id, name: s.name, claimed: !!s.nick })),
    };
  }

  /** Step 2: PIN. */
  async login(req: Request, res: Response, dto: { code: string; studentId: number; pin: string }) {
    await this.throttle(req);
    const c = await this.classByCode(dto.code);
    const s = await this.students.findOne({ where: { id: dto.studentId, classId: c.id } });
    if (!s) throw fail(HttpStatus.NOT_FOUND, "STUDENT_NOT_FOUND");
    if (s.locked) throw fail(HttpStatus.LOCKED, "PIN_LOCKED");

    if (!isPin(dto.pin) || !(await compare(dto.pin, s.pinHash))) {
      const fails = s.pinFails + 1;
      const locked = fails >= MAX_PIN_FAILS;
      await this.students.update(s.id, { pinFails: fails, locked });
      throw fail(locked ? HttpStatus.LOCKED : HttpStatus.UNAUTHORIZED, locked ? "PIN_LOCKED" : "PIN_WRONG", {
        attemptsLeft: Math.max(MAX_PIN_FAILS - fails, 0),
      });
    }

    await this.students.update(s.id, { pinFails: 0, lastLoginAt: new Date() });
    const sid = randomBytes(32).toString("hex");
    await this.redis.set(`student:sess:${sid}`, { studentId: s.id, classId: c.id } as StudentSession, STUDENT_SESSION_SECONDS);
    res.cookie(STUDENT_COOKIE, sid, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.COOKIE_SECURE === "true",
      maxAge: STUDENT_SESSION_SECONDS * 1000,
    });
    if (s.nick) {
      const user = await this.gameUser(s, s.nick);
      await this.authSession.login(req, res, user);
    }
    return { name: s.name, nick: s.nick ?? null, needsNick: !s.nick };
  }

  private async session(req: Request): Promise<StudentSession> {
    const sid = req.cookies?.[STUDENT_COOKIE];
    const found = typeof sid === "string" ? await this.redis.get<StudentSession>(`student:sess:${sid}`) : null;
    if (!found) throw fail(HttpStatus.UNAUTHORIZED, "NO_STUDENT_SESSION");
    return found;
  }

  /** Call-sign options (from the generator; the student never types free text). */
  nicks(lang: string) {
    return { options: nickOptions(lang, 3) };
  }

  /** Step 3: the call sign, which must come from the generator. */
  async setNick(req: Request, res: Response, nick: string) {
    const { studentId } = await this.session(req);
    if (!isGeneratedNick(nick)) throw fail(HttpStatus.BAD_REQUEST, "NICK_NOT_ALLOWED");
    const student = await this.students.findOneOrFail({ where: { id: studentId } });
    if (student.nick) throw fail(HttpStatus.CONFLICT, "NICK_ALREADY_SET");
    await this.students.update(studentId, { nick });
    const user = await this.gameUser({ ...student, nick }, nick);
    await this.authSession.login(req, res, user);
    return { nick };
  }

  /** Code of the class's open lesson room, once the teacher has started one. */
  async lesson(req: Request) {
    const { classId } = await this.session(req);
    return this.lessons.currentLesson(classId);
  }

  async me(req: Request) {
    const { studentId, classId } = await this.session(req);
    const s = await this.students.findOneOrFail({ where: { id: studentId } });
    const c = await this.classes.findOneOrFail({ where: { id: classId } });
    return { name: s.name, nick: s.nick ?? null, class: { name: c.name, language: c.language } };
  }

  async logout(req: Request, res: Response) {
    const sid = req.cookies?.[STUDENT_COOKIE];
    if (typeof sid === "string") await this.redis.delete(`student:sess:${sid}`);
    res.clearCookie(STUDENT_COOKIE);
    return { statusCode: 200 };
  }
}

/** A call sign must be `Adjective Animal` from the generator, in either language. */
export const isGeneratedNick = (nick: string): boolean => {
  const [adj, ...rest] = String(nick ?? "").split(" ");
  return !!adj && ADJECTIVES_ALL.includes(adj) && ANIMALS_ALL.includes(rest.join(" "));
};
