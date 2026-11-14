import {
  formatClassCode,
  generateClassCode,
  generatePin,
  isPin,
  nickOptions,
  normalizeClassCode,
  normalizeStudentName,
  parseRoster,
  parseWordCsv,
  PLAN_LIMITS,
  wordListIssues,
} from "./academy.rules";
import { AcademyJoinService, AcademyService, isGeneratedNick } from "./academy.service";
import { AcademyLessonService, LESSON_WORDS } from "./academy-lesson.service";

describe("academy rules", () => {
  it("makes 6-character class codes without look-alike characters and shows them as XXX-XXX", () => {
    for (let i = 0; i < 200; i++) expect(generateClassCode()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(formatClassCode("4KQ72M")).toBe("4KQ-72M");
    expect(normalizeClassCode(" 4kq-72m ")).toBe("4KQ72M");
    expect(normalizeClassCode("4KQ-72MXYZ")).toBe("4KQ72M");
  });

  it("makes 4-digit PINs, keeping leading zeros", () => {
    expect(generatePin(() => 0)).toBe("0000");
    expect(generatePin(() => 0.99999)).toBe("9999");
    expect(isPin("0042")).toBe(true);
    expect(isPin("42")).toBe(false);
    expect(isPin("12345")).toBe(false);
    expect(isPin("12a4")).toBe(false);
  });

  it("keeps only the first name and the first letter of the surname", () => {
    expect(normalizeStudentName("Олена Петрівна Коваль")).toBe("Олена К.");
    expect(normalizeStudentName("Андрій К.")).toBe("Андрій К.");
    expect(normalizeStudentName("Тарас")).toBe("Тарас");
    expect(normalizeStudentName("   ")).toBeNull();
    expect(normalizeStudentName("Ivan,Petrenko")).toBe("Ivan P.");
  });

  it("parses a pasted roster: one per line, blanks dropped, repeats numbered, extra CSV columns ignored", () => {
    expect(parseRoster("Андрій К.\n\nМарія Л.\r\nАндрій К.\nОстап;Д;7-Б")).toEqual([
      "Андрій К.",
      "Марія Л.",
      "Андрій К. 2",
      "Остап Д.",
    ]);
    expect(parseRoster("")).toEqual([]);
  });

  it("parses a words CSV with an optional topic and header", () => {
    expect(parseWordCsv("word,translation,topic\nharbour,гавань,місто\n\ncustoms;митниця")).toEqual([
      { w: "harbour", t: "гавань", topic: "місто" },
      { w: "customs", t: "митниця" },
    ]);
  });

  it("flags repeats, empty translations and empty words by row", () => {
    expect(
      wordListIssues([
        { w: "luggage", t: "багаж" },
        { w: "itinerary", t: "" },
        { w: "Luggage", t: "багаж" },
        { w: "", t: "x" },
      ]),
    ).toEqual([
      { row: 2, problem: "no_translation" },
      { row: 3, problem: "duplicate" },
      { row: 4, problem: "empty_word" },
    ]);
  });

  it("offers generated call signs only, in either language", () => {
    const uk = nickOptions("uk", 3);
    expect(new Set(uk).size).toBe(3);
    expect(uk.every(isGeneratedNick)).toBe(true);
    expect(nickOptions("de", 3).every(isGeneratedNick)).toBe(true);
    expect(isGeneratedNick("Super Hacker")).toBe(false);
    expect(isGeneratedNick("Brave <script>")).toBe(false);
  });

  it("limits the free plan to 1 class, 30 students, 3 lists and no weekly missions", () => {
    expect(PLAN_LIMITS.free).toEqual({ classes: 1, students: 30, lists: 3, missions: false });
    expect(PLAN_LIMITS.academy.students).toBe(Infinity);
    expect(PLAN_LIMITS.academy.missions).toBe(true);
  });
});

// ---- services on in-memory repositories -----------------------------------------------

const dup = () => Object.assign(new Error("duplicate"), { code: "23505" });

const table = (unique: string[] = []) => {
  const rows: any[] = [];
  let id = 0;
  const match = (r: any, where: any) => Object.keys(where).every((k) => r[k] === where[k]);
  return {
    rows,
    findOne: async ({ where }: any) => {
      const r = rows.find((x) => match(x, where));
      return r ? { ...r } : null;
    },
    findOneOrFail: async ({ where }: any) => ({ ...rows.find((x) => match(x, where)) }),
    find: async ({ where }: any = {}) => rows.filter((r) => !where || match(r, where)).map((r) => ({ ...r })),
    count: async ({ where }: any = {}) => rows.filter((r) => !where || match(r, where)).length,
    save: async (row: any) => {
      if (unique.length && rows.some((r) => unique.every((k) => r[k] === row[k]))) throw dup();
      const saved = { id: ++id, plan: "free", pinFails: 0, locked: false, nick: null, ...row };
      rows.push(saved);
      return { ...saved };
    },
    update: async (cond: any, patch: any) => {
      const targets = typeof cond === "number" ? rows.filter((r) => r.id === cond) : rows.filter((r) => match(r, cond));
      targets.forEach((r) => Object.assign(r, patch));
    },
    delete: async (where: any) => {
      for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i], where)) rows.splice(i, 1);
    },
  };
};

const build = () => {
  const teachers = table(["userId"]);
  const classes = table(["code"]);
  const students = table();
  const lists = table();
  const missions = table();
  const sets = table();
  const store = new Map<string, any>();
  const redis: any = {
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: any) => void store.set(k, v),
    delete: async (k: string) => void store.delete(k),
    incr: async (k: string) => {
      const n = (store.get(k) ?? 0) + 1;
      store.set(k, n);
      return n;
    },
  };
  // the cascade the real database does: deleting a class deletes its students
  const origDelete = classes.delete;
  classes.delete = async (where: any) => {
    const gone = classes.rows.filter((r) => Object.keys(where).every((k) => r[k] === where[k])).map((r) => r.id);
    await origDelete(where);
    for (const cid of gone) await students.delete({ classId: cid });
  };
  const qb: any = { select: () => qb, addSelect: () => qb, where: () => qb, groupBy: () => qb, getRawMany: async () => [] };
  (students as any).createQueryBuilder = () => qb;
  const academy = new AcademyService(teachers as any, classes as any, students as any, lists as any, missions as any, redis, sets as any);
  // the hidden guest users students play as
  const users = table(["username"]);
  const types: any = { findOne: async () => ({ id: 3, type: "guest" }) };
  const authSession: any = { login: jest.fn() };
  const lessons: any = { currentLesson: jest.fn().mockResolvedValue({ code: null }) };
  const join = new AcademyJoinService(classes as any, students as any, redis, users as any, types, authSession, lessons);
  return { academy, join, teachers, classes, students, lists, sets, store, users, authSession, lessons };
};

const req = (cookies: any = {}) => ({ ip: "9.9.9.9", socket: {}, cookies }) as any;
const res = () => ({ cookie: jest.fn(), clearCookie: jest.fn() }) as any;
const words = (n: number) => Array.from({ length: n }, (_, i) => ({ w: `word${i}`, t: `слово${i}` }));
const dto = { name: "7-Б", language: "en", translation: "uk" };

describe("AcademyService (teacher)", () => {
  it("lets the free plan have one class, then asks for the Academy plan", async () => {
    const { academy } = build();
    const first = await academy.createClass(1, dto);
    expect(first.code).toMatch(/^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/);
    await expect(academy.createClass(1, dto)).rejects.toMatchObject({ status: 402 });
    await expect(academy.createClass(2, dto)).resolves.toBeDefined(); // another teacher
  });

  it("an active Academy plan has no class limit; an expired one falls back to free", async () => {
    const { academy, teachers } = build();
    await academy.createClass(1, dto);
    await teachers.update({ userId: 1 }, { plan: "academy", planUntil: new Date(Date.now() + 86400_000) });
    await expect(academy.createClass(1, { ...dto, name: "9-А" })).resolves.toBeDefined();
    await teachers.update({ userId: 1 }, { planUntil: new Date(Date.now() - 1000) });
    await expect(academy.createClass(1, { ...dto, name: "B1" })).rejects.toMatchObject({ status: 402 });
  });

  it("adds students with a PIN each, stores only a hash, and refuses the 31st on the free plan", async () => {
    const { academy, students } = build();
    const { id } = await academy.createClass(1, dto);
    const names = Array.from({ length: 30 }, (_, i) => `Учень${i} К.`).join("\n");
    const { added } = await academy.addStudents(1, id, names);
    expect(added).toHaveLength(30);
    expect(added.every((s) => /^\d{4}$/.test(s.pin))).toBe(true);
    expect(students.rows.every((r) => r.pinHash && !JSON.stringify(r).includes(added[0].pin + '"'))).toBe(true);
    await expect(academy.addStudents(1, id, "Ще Один")).rejects.toMatchObject({ status: 402 });
    const detail = await academy.getClass(1, id);
    expect(detail.students).toHaveLength(30);
    expect(JSON.stringify(detail)).not.toContain("pin");
  });

  it("keeps duplicate names apart", async () => {
    const { academy } = build();
    const { id } = await academy.createClass(1, dto);
    await academy.addStudents(1, id, "Тарас Б.");
    const { added } = await academy.addStudents(1, id, "Тарас Б.");
    expect(added[0].name).toBe("Тарас Б. 2");
  });

  it("does not let a teacher touch another teacher's class", async () => {
    const { academy } = build();
    const { id } = await academy.createClass(1, dto);
    await expect(academy.getClass(2, id)).rejects.toMatchObject({ status: 404 });
    await expect(academy.addStudents(2, id, "A B")).rejects.toMatchObject({ status: 404 });
    await expect(academy.deleteClass(2, id)).rejects.toMatchObject({ status: 404 });
  });

  it("deleting a class deletes every student of it", async () => {
    const { academy, students } = build();
    const { id } = await academy.createClass(1, dto);
    await academy.addStudents(1, id, "А Б\nВ Г");
    expect(students.rows).toHaveLength(2);
    await academy.deleteClass(1, id);
    expect(students.rows).toHaveLength(0);
  });

  it("validates word lists: at least 25 words, no repeats, no empty translations; free plan has 3 lists", async () => {
    const { academy } = build();
    const base = { name: "Подорожі", language: "en", translation: "uk" };
    await expect(academy.createList(1, { ...base, words: words(24) })).rejects.toMatchObject({ status: 400 });
    await expect(academy.createList(1, { ...base, words: [...words(24), { w: "word1", t: "x" }] })).rejects.toMatchObject({ status: 422 });
    await expect(academy.createList(1, { ...base, words: [...words(24), { w: "ok", t: "" }] })).rejects.toMatchObject({ status: 422 });
    for (let i = 0; i < 3; i++) await academy.createList(1, { ...base, name: `L${i}`, words: words(25) });
    await expect(academy.createList(1, { ...base, words: words(25) })).rejects.toMatchObject({ status: 402 });
    expect((await academy.getLists(1)).map((l) => l.count)).toEqual([25, 25, 25]);
  });

  it("previews a CSV with its problems", () => {
    const { academy } = build();
    const out = academy.previewCsv("a,б\nb,\na,в");
    expect(out.issues).toEqual([{ row: 2, problem: "no_translation" }, { row: 3, problem: "duplicate" }]);
    expect(out.enough).toBe(false);
  });

  it("weekly missions are for the Academy plan", async () => {
    const { academy, teachers } = build();
    const { id } = await academy.createClass(1, dto);
    await expect(academy.setMission(1, id, { target: 3 })).rejects.toMatchObject({ status: 402 });
    await teachers.update({ userId: 1 }, { plan: "academy" });
    await expect(academy.setMission(1, id, { target: 99 })).resolves.toMatchObject({ target: 10 });
  });
});

describe("AcademyJoinService (student)", () => {
  const setup = async () => {
    const ctx = build();
    const { id, code } = await ctx.academy.createClass(1, dto);
    const { added } = await ctx.academy.addStudents(1, id, "Остап Д.\nМарія Л.");
    return { ...ctx, classId: id, code, ostap: added[0], maria: added[1] };
  };

  it("shows the roster of a class by its code, however it is typed, and 404s a wrong code", async () => {
    const { join, code } = await setup();
    const out = await join.lookup(req(), code.toLowerCase().replace("-", " "));
    expect(out.students.map((s) => s.name).sort()).toEqual(["Марія Л.", "Остап Д."]);
    await expect(join.lookup(req(), "ZZZ-ZZZ")).rejects.toMatchObject({ status: 404 });
    await expect(join.lookup(req(), "12")).rejects.toMatchObject({ status: 404 });
  });

  it("signs in with the right PIN, then asks for a call sign that must come from the generator", async () => {
    const { join, code, ostap } = await setup();
    const r = res();
    const out = await join.login(req(), r, { code, studentId: ostap.id, pin: ostap.pin });
    expect(out).toMatchObject({ name: "Остап Д.", needsNick: true });
    expect(r.cookie).toHaveBeenCalledWith("student_session", expect.any(String), expect.objectContaining({ httpOnly: true }));
    const cookies = { student_session: r.cookie.mock.calls[0][1] };
    await expect(join.setNick(req(cookies), res(), "Super Hacker")).rejects.toMatchObject({ status: 400 });
    const [nick] = join.nicks("uk").options;
    await expect(join.setNick(req(cookies), res(), nick)).resolves.toEqual({ nick });
    expect((await join.me(req(cookies))).nick).toBe(nick);
  });

  it("counts wrong PINs, locks the student at 5, and only the teacher's reset lets them back in", async () => {
    const { join, academy, code, classId, ostap } = await setup();
    for (let i = 1; i <= 4; i++) {
      const err = await join.login(req(), res(), { code, studentId: ostap.id, pin: ostap.pin === "0000" ? "1111" : "0000" }).catch((e) => e);
      expect(err.getStatus()).toBe(401);
      expect(err.getResponse().attemptsLeft).toBe(5 - i);
    }
    const fifth = await join.login(req(), res(), { code, studentId: ostap.id, pin: ostap.pin === "0000" ? "1111" : "0000" }).catch((e) => e);
    expect(fifth.getStatus()).toBe(423);
    // even the right PIN is refused now
    await expect(join.login(req(), res(), { code, studentId: ostap.id, pin: ostap.pin })).rejects.toMatchObject({ status: 423 });
    const { pin } = await academy.resetPin(1, classId, ostap.id);
    await expect(join.login(req(), res(), { code, studentId: ostap.id, pin })).resolves.toMatchObject({ name: "Остап Д." });
  });

  it("a wrong attempt on one student does not lock the others", async () => {
    const { join, code, ostap, maria } = await setup();
    for (let i = 0; i < 5; i++) await join.login(req(), res(), { code, studentId: ostap.id, pin: "9999" }).catch(() => undefined);
    await expect(join.login(req(), res(), { code, studentId: maria.id, pin: maria.pin })).resolves.toBeDefined();
  });

  it("limits code guessing from one address", async () => {
    const { join } = await setup();
    let last: any;
    for (let i = 0; i < 31; i++) last = await join.lookup(req(), "ZZZ-ZZZ").catch((e) => e);
    expect(last.getStatus()).toBe(429);
  });

  it("refuses a student of another class and a request without a session", async () => {
    const { join, code } = await setup();
    await expect(join.login(req(), res(), { code, studentId: 999, pin: "1234" })).rejects.toMatchObject({ status: 404 });
    await expect(join.me(req())).rejects.toMatchObject({ status: 401 });
    await expect(join.setNick(req(), res(), "Brave Fox")).rejects.toMatchObject({ status: 401 });
  });

  it("logging out ends the session", async () => {
    const { join, code, ostap } = await setup();
    const r = res();
    await join.login(req(), r, { code, studentId: ostap.id, pin: ostap.pin });
    const cookies = { student_session: r.cookie.mock.calls[0][1] };
    await join.logout(req(cookies), res());
    await expect(join.me(req(cookies))).rejects.toMatchObject({ status: 401 });
  });
});


describe("student game identity and lessons", () => {
  const setup = async () => {
    const ctx = build();
    const { id, code } = await ctx.academy.createClass(1, dto);
    const { added } = await ctx.academy.addStudents(1, id, "Остап Д.");
    return { ...ctx, classId: id, code, ostap: added[0] };
  };

  it("the call sign creates one hidden guest user and opens a game session for it", async () => {
    const { join, users, students, authSession, code, ostap } = await setup();
    const r = res();
    await join.login(req(), r, { code, studentId: ostap.id, pin: ostap.pin });
    expect(users.rows).toHaveLength(0); // no nick yet: nothing to play as
    const cookies = { student_session: r.cookie.mock.calls[0][1] };
    const [nick] = join.nicks("uk").options;
    await join.setNick(req(cookies), res(), nick);
    expect(users.rows).toHaveLength(1);
    expect(users.rows[0]).toMatchObject({ username: nick, type: { type: "guest" } });
    expect(students.rows[0].userId).toBe(users.rows[0].id);
    expect(authSession.login).toHaveBeenCalledTimes(1);
    // the password is random: nobody can sign in with it
    expect(users.rows[0].password).toMatch(/^[0-9a-f]{64}$/);

    // a later sign-in reuses the same user and opens the game session again
    await join.login(req(), res(), { code, studentId: ostap.id, pin: ostap.pin });
    expect(users.rows).toHaveLength(1);
    expect(authSession.login).toHaveBeenCalledTimes(2);
  });

  it("the call sign cannot be changed afterwards", async () => {
    const { join, code, ostap } = await setup();
    const r = res();
    await join.login(req(), r, { code, studentId: ostap.id, pin: ostap.pin });
    const cookies = { student_session: r.cookie.mock.calls[0][1] };
    const [a, b] = join.nicks("en").options;
    await join.setNick(req(cookies), res(), a);
    await expect(join.setNick(req(cookies), res(), b)).rejects.toMatchObject({ status: 409 });
  });

  it("a taken call sign gets a numeric suffix", async () => {
    const { join, users, code, ostap } = await setup();
    users.rows.push({ id: 99, username: "Brave Fox" });
    const r = res();
    await join.login(req(), r, { code, studentId: ostap.id, pin: ostap.pin });
    await join.setNick(req({ student_session: r.cookie.mock.calls[0][1] }), res(), "Brave Fox");
    expect(users.rows[1].username).toMatch(/^Brave Fox_\d{4}$/);
  });

  it("tells the student which room the lesson is in once the teacher has started it", async () => {
    const { join, lessons, code, ostap } = await setup();
    const r = res();
    await join.login(req(), r, { code, studentId: ostap.id, pin: ostap.pin });
    const cookies = { student_session: r.cookie.mock.calls[0][1] };
    expect(await join.lesson(req(cookies))).toEqual({ code: null });
    lessons.currentLesson.mockResolvedValue({ code: "ABC123" });
    expect(await join.lesson(req(cookies))).toEqual({ code: "ABC123" });
    await expect(join.lesson(req())).rejects.toMatchObject({ status: 401 });
  });

  const lessonService = (klass: any, list: any) => {
    const queries: { sql: string; args: any[] }[] = [];
    let id = 100;
    const manager: any = {
      query: async (sql: string, args: any[] = []) => {
        queries.push({ sql, args });
        if (sql.includes("FROM language_entity")) return [{ id: 1, lang: "en" }, { id: 2, lang: "uk" }];
        if (sql.includes("RETURNING id")) return [{ id: ++id }];
        return [];
      },
    };
    const classes: any = {
      findOne: async () => klass,
      query: jest.fn(),
      manager: { transaction: async (fn: any) => fn(manager) },
    };
    const lists: any = { findOne: async () => list };
    const rooms: any = { create: jest.fn().mockResolvedValue({ statusCode: 201, data: "ROOM42" }) };
    return { svc: new AcademyLessonService(classes, lists, rooms), queries, classes, rooms };
  };
  const theList = (n = 25) => ({
    id: 5,
    name: "Подорожі",
    language: "en",
    translation: "uk",
    words: Array.from({ length: n }, (_, i) => ({ w: `w${i}`, t: `т${i}` })),
  });

  it("turns a list into a hidden category: name, both languages for every word, replacing the old copy", async () => {
    const { svc, queries } = lessonService({}, theList());
    const out = await svc.materialize(
      { query: async (sql: string, args: any[]) => { queries.push({ sql, args }); return sql.includes("language_entity") ? [{ id: 1, lang: "en" }, { id: 2, lang: "uk" }] : sql.includes("RETURNING") ? [{ id: 7 }] : []; } } as any,
      theList() as any,
    );
    expect(out).toMatchObject({ wordLang: 1, transLang: 2 });
    const sql = queries.map((q) => q.sql);
    // the old copy goes first, category before its name word
    expect(sql.findIndex((s) => s.includes("DELETE FROM category_word_entity"))).toBeLessThan(
      sql.findIndex((s) => s.includes("DELETE FROM words_entity")),
    );
    expect(sql.filter((s) => s.includes("INSERT INTO category_list_words_entity"))).toHaveLength(25);
    // 25 words × 2 languages + the name in 2 languages
    expect(sql.filter((s) => s.includes("INSERT INTO words_language_entity"))).toHaveLength(52);
    expect(queries.find((q) => q.sql.includes("INSERT INTO category_word_entity"))!.args[1]).toBe(5);
  });

  it("refuses a language that is not installed", async () => {
    const { svc } = lessonService({}, theList());
    const manager: any = { query: async () => [{ id: 1, lang: "en" }] };
    await expect(svc.materialize(manager, theList() as any)).rejects.toMatchObject({ status: 422 });
  });

  it("starts a lesson: a room on the class list, 24 words, translator by default, marked with the class", async () => {
    const { svc, rooms, classes } = lessonService(
      { id: 3, teacherId: 1, wordListId: 5, mode: "translator" },
      theList(),
    );
    const out = await svc.startLesson(1, 3);
    expect(out).toEqual({ code: "ROOM42" });
    expect(rooms.create).toHaveBeenCalledWith(
      expect.objectContaining({ creator: 1, countWords: LESSON_WORDS, mode: "translator", teamsCount: 2, translationCard: true, closeRoom: false }),
    );
    expect(classes.query).toHaveBeenCalledWith(expect.stringContaining('"classId"'), [3, "ROOM42"]);
  });

  it("a Co-op class gets one squad; a class without a list cannot start", async () => {
    const coop = lessonService({ id: 3, teacherId: 1, wordListId: 5, mode: "coop" }, theList());
    await coop.svc.startLesson(1, 3);
    expect(coop.rooms.create).toHaveBeenCalledWith(expect.objectContaining({ mode: "coop", teamsCount: 1 }));
    const none = lessonService({ id: 3, teacherId: 1, wordListId: null, mode: "translator" }, theList());
    await expect(none.svc.startLesson(1, 3)).rejects.toMatchObject({ status: 400 });
    const other = lessonService(null, theList());
    await expect(other.svc.startLesson(2, 3)).rejects.toMatchObject({ status: 404 });
  });
});

describe("ready lists for teachers", () => {
  const pack = (over: any = {}) => ({ kind: "pack", active: true, academyFree: true, name: "A1 basics", level: "A1", language: "en", translation: "uk", words: words(30), ...over });

  it("lists only active packs flagged free for the Academy and copies one into the teacher's lists", async () => {
    const { academy, sets, lists } = build();
    await sets.save(pack());
    await sets.save(pack({ name: "Paid only", academyFree: false }));
    await sets.save(pack({ name: "Hidden", active: false }));
    const ready = await academy.readyLists();
    expect(ready.map((r: any) => r.name)).toEqual(["A1 basics"]);
    expect(ready[0]).toMatchObject({ level: "A1", count: 30 });
    await academy.copyReadyList(1, ready[0].id);
    expect(lists.rows[0]).toMatchObject({ teacherId: 1, name: "A1 basics", level: "A1", language: "en" });
    expect(lists.rows[0].words).toHaveLength(30);
  });

  it("refuses a pack that is not free for teachers and respects the list limit", async () => {
    const { academy, sets } = build();
    const paid = await sets.save(pack({ academyFree: false }));
    await expect(academy.copyReadyList(1, paid.id)).rejects.toMatchObject({ status: 404 });
    const free = await sets.save(pack());
    for (let i = 0; i < 3; i++) await academy.copyReadyList(1, free.id);
    await expect(academy.copyReadyList(1, free.id)).rejects.toMatchObject({ status: 402 });
  });
});
