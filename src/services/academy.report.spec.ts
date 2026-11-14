import {
  accuracy,
  csvCell,
  hardWords,
  masteredWords,
  squadResult,
  teamCards,
  toCsv,
  wordKeyOf,
} from "./academy.report";
import { AcademyReportService } from "./academy-report.service";

const card = (kind: string, revealed: boolean, en: string, uk = "слово") => ({
  kind,
  revealed,
  texts: [{ l: 1, t: en }, { l: 2, t: uk }],
});

describe("academy report rules", () => {
  it("counts only the words of squads, not Witness / Trap / Double", () => {
    const cards = [card("red", true, "a"), card("blue", false, "b"), card("witness", true, "c"), card("trap", false, "d"), card("double", false, "e")];
    expect(teamCards(cards).map((c) => c.texts[0].t)).toEqual(["a", "b"]);
  });

  it("gives a student the result of their own squad", () => {
    const cards = [card("red", true, "a"), card("red", false, "b"), card("red", true, "c"), card("blue", true, "d")];
    expect(squadResult(cards, "red")).toEqual({ guessed: 2, missed: 1 });
    expect(squadResult(cards, "blue")).toEqual({ guessed: 1, missed: 0 });
  });

  it("keys a word by its text in the room's language, lower-cased", () => {
    expect(wordKeyOf(card("red", true, "Harbour"), 1)).toBe("harbour");
    expect(wordKeyOf(card("red", true, "Harbour"), 9)).toBe("harbour"); // falls back to the first text
  });

  it("rounds accuracy and survives zero attempts", () => {
    expect(accuracy(2, 1)).toBe(67);
    expect(accuracy(0, 0)).toBe(0);
  });

  it("picks the hard words (weakest first, 2+ attempts) and the mastered ones (over 85%, 3+ attempts)", () => {
    const w = (word: string, guessed: number, missed: number) => ({ word, translation: "", guessed, missed, accuracy: accuracy(guessed, missed) });
    const words = [w("once", 0, 1), w("treaty", 1, 5), w("decoy", 0, 3), w("harbour", 9, 1), w("ledger", 5, 0), w("border", 2, 1)];
    expect(hardWords(words).map((x) => x.word)).toEqual(["decoy", "treaty"]);
    expect(masteredWords(words).map((x) => x.word)).toEqual(["ledger", "harbour"]);
  });

  it("writes CSV with quoting, and defuses spreadsheet formulas", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell("@x")).toBe("'@x");
    expect(csvCell(null)).toBe("");
    expect(csvCell(68)).toBe("68");
    expect(toCsv([["a", "b"], [1, "x;y"]])).toBe('a,b\r\n1,"x;y"\r\n');
  });
});

// ---- the service on in-memory repositories --------------------------------------------

const dup = () => Object.assign(new Error("duplicate"), { code: "23505" });

const table = (unique: string[] = []) => {
  const rows: any[] = [];
  let id = 0;
  const match = (r: any, where: any) =>
    Object.keys(where).every((k) => (where[k] && where[k]._type === "in" ? where[k]._value.includes(r[k]) : r[k] === where[k]));
  return {
    rows,
    find: async ({ where = {}, order }: any = {}) => {
      let out = rows.filter((r) => match(r, where)).map((r) => ({ ...r }));
      if (order?.playedAt === "DESC") out = out.sort((a, b) => b.playedAt - a.playedAt);
      if (order?.name === "ASC") out = out.sort((a, b) => a.name.localeCompare(b.name));
      return out;
    },
    findOne: async ({ where }: any) => {
      const r = rows.find((x) => match(x, where));
      return r ? { ...r } : null;
    },
    save: async (row: any) => {
      if (unique.length && rows.some((r) => unique.every((k) => r[k] === row[k]))) throw dup();
      const saved = { id: ++id, playedAt: new Date(), ...row };
      rows.push(saved);
      return { ...saved };
    },
    delete: async (where: any) => {
      for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i], where)) rows.splice(i, 1);
    },
    query: jest.fn(),
  };
};

jest.mock("typeorm", () => ({ ...jest.requireActual("typeorm"), In: (v: any[]) => ({ _type: "in", _value: v }) }));

const build = (plan = "academy") => {
  const classes = table();
  const students = table();
  const games = table(["classId", "gameKey"]);
  const gameStudents = table();
  const wordStats = table();
  const missions = table();
  const teachers = table();
  classes.rows.push({ id: 1, teacherId: 10, wordListId: 5 });
  teachers.rows.push({ userId: 10, plan });
  students.rows.push({ id: 1, classId: 1, name: "Остап Д.", nick: "Тихий Бобер", userId: 101 });
  students.rows.push({ id: 2, classId: 1, name: "Марія Л.", nick: null, userId: 102 });
  // upsert of word stats, like the real SQL
  wordStats.query = jest.fn(async (_sql: string, [classId, key, texts, g, m]: any[]) => {
    const row = wordStats.rows.find((r) => r.classId === classId && r.wordKey === key);
    if (row) {
      row.guessed += g;
      row.missed += m;
    } else wordStats.rows.push({ id: wordStats.rows.length + 1, classId, wordKey: key, texts: JSON.parse(texts), guessed: g, missed: m });
  });
  const svc = new AcademyReportService(classes as any, students as any, games as any, gameStudents as any, wordStats as any, missions as any, teachers as any);
  return { svc, games, gameStudents, wordStats, missions, students };
};

const state = (over: any = {}) =>
  ({
    code: "R1",
    gameKey: "7:100",
    classId: 1,
    reason: "words",
    settings: { mode: "translator", languageWords: { id: 1 } },
    players: {
      101: { id: 101, team: "red", role: "player" },
      102: { id: 102, team: "blue", role: "player" },
      10: { id: 10, team: null, role: null }, // the teacher
    },
    cards: [card("red", true, "harbour"), card("red", false, "treaty"), card("blue", true, "ledger"), card("blue", true, "border"), card("witness", true, "x")],
    ...over,
  }) as any;

describe("AcademyReportService", () => {
  it("records a lesson game once, with each student's squad result and every word", async () => {
    const { svc, games, gameStudents, wordStats } = build();
    await svc.recordGame(state());
    await svc.recordGame(state()); // the same game again
    expect(games.rows).toHaveLength(1);
    expect(games.rows[0]).toMatchObject({ guessed: 3, missed: 1, mode: "translator" });
    expect(gameStudents.rows.map((r) => [r.studentId, r.guessed, r.missed])).toEqual([[1, 1, 1], [2, 2, 0]]);
    expect(wordStats.rows.map((r) => [r.wordKey, r.guessed, r.missed])).toEqual([
      ["harbour", 1, 0],
      ["treaty", 0, 1],
      ["ledger", 1, 0],
      ["border", 1, 0],
    ]);
  });

  it("ignores ordinary rooms, abandoned games and rounds that go on", async () => {
    const { svc, games } = build();
    await svc.recordGame(state({ classId: null }));
    await svc.recordGame(state({ reason: "abandoned" }));
    await svc.recordGame(state({ reason: "round" }));
    expect(games.rows).toHaveLength(0);
  });

  it("adds up the same word over several games", async () => {
    const { svc, wordStats } = build();
    await svc.recordGame(state());
    await svc.recordGame(state({ gameKey: "7:200", cards: [card("red", false, "treaty"), card("red", false, "harbour")] }));
    const row = (k: string) => wordStats.rows.find((r) => r.wordKey === k);
    expect(row("treaty")).toMatchObject({ guessed: 0, missed: 2 });
    expect(row("harbour")).toMatchObject({ guessed: 1, missed: 1 });
  });

  it("the paid report shows students and the mission board", async () => {
    const { svc, missions } = build();
    missions.rows.push({ classId: 1, weekKey: "2026-11-09", target: 1, wordListId: 5 });
    await svc.recordGame(state({ gameKey: "g1" }));
    const r: any = await svc.report(10, 1, new Date());
    expect(r.games).toBe(1);
    expect(r.accuracy).toBe(75);
    expect(r.students.map((s: any) => [s.name, s.games, s.accuracy])).toEqual([["Марія Л.", 1, 100], ["Остап Д.", 1, 50]]);
    expect(r.hardWords).toEqual([]);
  });

  it("the free plan gets the class summary and words, but not students or the CSV", async () => {
    const { svc } = build("free");
    await svc.recordGame(state());
    const r: any = await svc.report(10, 1);
    expect(r).toMatchObject({ paid: false, games: 1 });
    expect(r.students).toBeUndefined();
    await expect(svc.exportCsv(10, 1)).rejects.toMatchObject({ status: 402 });
  });

  it("another teacher cannot read the report", async () => {
    const { svc } = build();
    await expect(svc.report(99, 1)).rejects.toMatchObject({ status: 404 });
  });

  it("exports a CSV of students and words", async () => {
    const { svc } = build();
    await svc.recordGame(state());
    const csv = await svc.exportCsv(10, 1);
    expect(csv.split("\r\n")[0]).toBe("student,call sign,games,accuracy %,games this week");
    expect(csv).toContain("Остап Д.,Тихий Бобер,1,50");
    expect(csv).toContain("treaty,");
  });

  it("erasing a student removes their per-game results", async () => {
    const { svc, gameStudents } = build();
    await svc.recordGame(state());
    await svc.eraseStudent(1);
    expect(gameStudents.rows.map((r) => r.studentId)).toEqual([2]);
  });
});
