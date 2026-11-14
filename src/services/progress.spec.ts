import {
  ACHIEVEMENTS,
  dayKey,
  levelFor,
  pickDailyMissions,
  WEEKLY_MISSION,
  rankFor,
  secondsToMidnight,
  weekKey,
  nextReview,
  streakDays,
} from "./progress.rules";
import { gameEndRecords, missedWords } from "./progress.hooks";
import { ProgressService } from "./progress.service";

describe("progress rules", () => {
  it("moves up a rank exactly at 500 / 2000 / 6000 XP", () => {
    expect(rankFor(0).id).toBe("recruit");
    expect(rankFor(499).id).toBe("recruit");
    expect(rankFor(500).id).toBe("agent");
    expect(rankFor(1999).id).toBe("agent");
    expect(rankFor(2000).id).toBe("special");
    expect(rankFor(6000).id).toBe("resident");
    expect(rankFor(1240)).toMatchObject({ id: "agent", pct: 49, next: { id: "special", left: 760 } });
    expect(rankFor(7150).next).toBeNull();
  });

  it("has 24 achievements, 6 in each of 4 branches", () => {
    expect(ACHIEVEMENTS).toHaveLength(24);
    for (const b of ["cur", "agt", "lng", "cmp"]) {
      expect(ACHIEVEMENTS.filter((a) => a.branch === b)).toHaveLength(6);
    }
    expect(new Set(ACHIEVEMENTS.map((a) => a.key)).size).toBe(24);
  });

  it("takes the day and week in the player's time zone", () => {
    const at = new Date("2026-11-11T23:30:00Z"); // Wednesday
    expect(dayKey(at, "UTC")).toBe("2026-11-11");
    expect(dayKey(at, "Europe/Kyiv")).toBe("2026-11-12"); // already after midnight there
    expect(dayKey(at, "Not/AZone")).toBe("2026-11-11");
    expect(weekKey(at, "UTC")).toBe("2026-11-09");
    expect(weekKey(new Date("2026-11-15T10:00:00Z"), "UTC")).toBe("2026-11-09"); // Sunday
    expect(weekKey(new Date("2026-11-16T10:00:00Z"), "UTC")).toBe("2026-11-16"); // next Monday
  });

  it("counts the seconds to the player's midnight", () => {
    expect(secondsToMidnight(new Date("2026-11-11T18:00:00Z"), "UTC")).toBe(6 * 3600);
    expect(secondsToMidnight(new Date("2026-11-11T22:00:00Z"), "Europe/Kyiv")).toBe(
      86400 - (0 * 3600), // 00:00 in Kyiv (UTC+2) -> a full day left
    );
  });

  it("gives a player the same 3 distinct missions all day and a different mix per day or player", () => {
    const a = pickDailyMissions(7, "2026-11-11");
    expect(a).toHaveLength(3);
    expect(new Set(a.map((m) => m.key)).size).toBe(3);
    expect(pickDailyMissions(7, "2026-11-11")).toEqual(a);
    const mixes = new Set(
      Array.from({ length: 30 }, (_, i) =>
        pickDailyMissions(7, `2026-11-${String(i + 1).padStart(2, "0")}`).map((m) => m.key).join(),
      ),
    );
    expect(mixes.size).toBeGreaterThan(5);
  });

  it("derives a rough language level", () => {
    expect(levelFor(0)).toBe("A1");
    expect(levelFor(50)).toBe("A2");
    expect(levelFor(150)).toBe("B1");
    expect(levelFor(5000)).toBe("C1");
  });
});

const player = (id: number, team: string | null, role: "leader" | "player") =>
  ({ id, team, role, username: `u${id}` }) as any;

const baseState = (over: any = {}) =>
  ({
    code: "ABC",
    gameKey: "1:99",
    players: {
      1: player(1, "red", "leader"),
      2: player(2, "red", "player"),
      3: player(3, "blue", "leader"),
      4: player(4, "blue", "player"),
    },
    clues: [],
    cards: [],
    winner: "red",
    reason: "words",
    settings: { mode: "classic", modeParams: {}, languageWords: { id: 1 } },
    ...over,
  }) as any;

const events = (s: any, userId: number) =>
  gameEndRecords(s).filter((r) => r.userId === userId).map((r) => r.event).sort();

describe("progress hooks", () => {
  it("pays winners and losers for a played game, only winners for the win", () => {
    const s = baseState();
    expect(events(s, 2)).toEqual(["game_clean_agent", "game_played", "game_won"]);
    expect(events(s, 4)).toEqual(["game_clean_agent", "game_played"]);
    expect(events(s, 1)).toContain("game_clean_leader");
  });

  it("keys every record by the game, so a replayed end changes nothing", () => {
    const records = gameEndRecords(baseState());
    expect(records.every((r) => r.eventKey.startsWith("1:99:"))).toBe(true);
    const own = records.filter((r) => r.userId === 2).map((r) => r.eventKey);
    expect(new Set(own).size).toBe(own.length);
  });

  it("gives nothing for an abandoned game and nothing but nothing for a round that goes on", () => {
    expect(gameEndRecords(baseState({ reason: "abandoned", winner: null }))).toEqual([]);
    expect(gameEndRecords(baseState({ reason: "round" }))).toEqual([]);
  });

  it("a Trap ruins the clean-game counters of that squad only", () => {
    const s = baseState({ clues: [{ team: "red", count: 2, trapped: true }] });
    expect(events(s, 2)).not.toContain("game_clean_agent");
    expect(events(s, 4)).toContain("game_clean_agent");
  });

  it("mode events: translator, co-op, tournament, Solo on level 3, one-word clues", () => {
    expect(events(baseState({ settings: { mode: "translator", modeParams: {} } }), 2)).toEqual(
      expect.arrayContaining(["translator_played", "translator_won"]),
    );
    expect(events(baseState({ settings: { mode: "coop", modeParams: {} } }), 2)).toContain("coop_won");
    expect(events(baseState({ settings: { mode: "tournament", modeParams: {} } }), 2)).toContain("tournament_won");
    expect(events(baseState({ settings: { mode: "solo", modeParams: { speed: 3 } } }), 2)).toContain("solo_lvl3_won");
    expect(events(baseState({ settings: { mode: "solo", modeParams: { speed: 2 } } }), 2)).not.toContain("solo_lvl3_won");
    const one = baseState({ clues: [{ team: "red", count: 1 }, { team: "red", count: 1 }] });
    expect(events(one, 1)).toContain("win_one_word_clues");
    expect(events(one, 2)).not.toContain("win_one_word_clues");
  });

  it("a full squad of 12 players is recorded for everybody", () => {
    const players: any = {};
    for (let i = 1; i <= 12; i++) players[i] = player(i, i % 2 ? "red" : "blue", i <= 2 ? "leader" : "player");
    const out = gameEndRecords(baseState({ players }));
    expect(out.filter((r) => r.event === "full_squad")).toHaveLength(12);
  });

  it("lists the squad's closed words for the dictionary", () => {
    const s = baseState({
      cards: [
        { kind: "red", revealed: true, texts: [{ l: 1, t: "Cat" }] },
        { kind: "red", revealed: false, texts: [{ l: 2, t: "pies" }, { l: 1, t: "Dog" }] },
        { kind: "blue", revealed: false, texts: [{ l: 1, t: "Bird" }] },
      ],
    });
    expect(missedWords(s, "red")).toEqual([{ key: "dog", texts: [{ l: 2, t: "pies" }, { l: 1, t: "Dog" }] }]);
  });
});

// ---- the service on in-memory repositories ---------------------------------------

const dup = () => Object.assign(new Error("duplicate"), { code: "23505" });

const makeService = (level = 1) => {
  const xpRows: any[] = [];
  const ach: any[] = [];
  const mis: any[] = [];
  let id = 0;
  const xp: any = {
    insert: async (row: any) => {
      if (xpRows.some((r) => r.userId === row.userId && r.eventKey === row.eventKey)) throw dup();
      xpRows.push({ id: ++id, ...row });
    },
    createQueryBuilder: () => {
      let userId = 0;
      const qb: any = {
        select: () => qb,
        addSelect: () => qb,
        where: (_: string, p: any) => ((userId = p.userId), qb),
        getRawOne: async () => ({
          sum: xpRows.filter((r) => r.userId === userId).reduce((a, r) => a + r.amount, 0),
        }),
      };
      return qb;
    },
  };
  const repo = (rows: any[], unique: string[]) => ({
    findOne: async ({ where }: any) => {
      const r = rows.find((x) => Object.keys(where).every((k) => x[k] === where[k]));
      return r ? { ...r } : null;
    },
    findOneOrFail: async ({ where }: any) => ({
      ...rows.find((x) => Object.keys(where).every((k) => x[k] === where[k])),
    }),
    find: async ({ where }: any) =>
      rows.filter((r) =>
        (Array.isArray(where) ? where : [where]).some((w: any) =>
          Object.keys(w).every((k) => r[k] === w[k]),
        ),
      ),
    save: async (row: any) => {
      if (rows.some((r) => unique.every((k) => r[k] === row[k]))) throw dup();
      const saved = { id: ++id, ...row };
      rows.push(saved);
      return { ...saved }; // like the real thing: the returned entity is not the stored row
    },
    increment: async ({ id: rid }: any, field: string, by: number) => {
      rows.find((r) => r.id === rid)[field] += by;
    },
    update: async (rid: number, patch: any) => {
      Object.assign(rows.find((r) => r.id === rid), patch);
    },
  });
  const users: any = {
    findOne: async () => ({ id: 1, type: { level }, timezone: "UTC" }),
    update: jest.fn(),
  };
  const languages: any = { query: jest.fn(), find: async () => [] };
  const words: any = { count: async () => 0, find: async () => [] };
  const svc = new ProgressService(
    xp,
    repo(ach, ["userId", "key"]) as any,
    repo(mis, ["userId", "periodKey", "missionKey"]) as any,
    languages,
    words,
    users,
  );
  return { svc, xpRows, ach, mis, languages };
};

describe("ProgressService", () => {
  it("pays once per event key: a replayed event neither pays nor counts twice", async () => {
    const { svc } = makeService();
    const { svc: s2, xpRows } = makeService();
    const wins = () => xpRows.filter((r) => r.kind === "game_won");
    await s2.record(1, "game_won", { eventKey: "g1" });
    await s2.record(1, "game_won", { eventKey: "g1" });
    expect(wins().map((r) => r.amount)).toEqual([40]);
    await s2.record(1, "game_won", { eventKey: "g2" });
    expect(wins()).toHaveLength(2);
    void svc;
  });

  it("pays the amounts of the handoff: win 40, game 15, word 3, bet 10, interception 8", async () => {
    const { svc, xpRows } = makeService();
    for (const event of ["game_won", "game_played", "word_guessed", "bet_hit", "intercept_hit"] as const) {
      await svc.record(1, event, { eventKey: `k-${event}` });
    }
    const paid = Object.fromEntries(xpRows.filter((r) => r.kind !== "mission").map((r) => [r.kind, r.amount]));
    expect(paid).toEqual({ game_won: 40, game_played: 15, word_guessed: 3, bet_hit: 10, intercept_hit: 8 });
  });

  it("guests earn nothing", async () => {
    const { svc, xpRows } = makeService(0);
    await svc.record(1, "game_won", { eventKey: "g1" });
    expect(xpRows).toHaveLength(0);
  });

  it("unlocks an achievement at its target and not before", async () => {
    const { svc, ach } = makeService();
    for (let i = 0; i < 9; i++) await svc.record(1, "intercept_hit", { eventKey: `i${i}` });
    expect(ach.find((a) => a.key === "interceptor").unlockedAt).toBeFalsy();
    await svc.record(1, "intercept_hit", { eventKey: "i9" });
    expect(ach.find((a) => a.key === "interceptor").unlockedAt).toBeTruthy();
    expect(ach.find((a) => a.key === "interceptor").progress).toBe(10);
  });

  it("completes a daily mission once and pays 30 XP for it", async () => {
    const { svc, mis, xpRows } = makeService();
    const now = new Date();
    const mission = pickDailyMissions(1, dayKey(now, "UTC")).find((m) => m.event === "word_guessed" || m.event === "game_won" || m.event === "game_played");
    if (!mission) return; // today's mix has no event this test can drive
    for (let i = 0; i < mission.target + 2; i++) {
      await svc.record(1, mission.event, { eventKey: `m${i}`, at: now });
    }
    const row = mis.find((m) => m.missionKey === mission.key);
    expect(row.completedAt).toBeTruthy();
    expect(row.progress).toBe(mission.target);
    expect(xpRows.filter((r) => r.kind === "mission" && r.eventKey.endsWith(`:${mission.key}`))).toHaveLength(1);
  });

  it("pays the Seals of a finished mission once, under a key that a replay cannot reuse", async () => {
    const { svc } = makeService();
    const credit = jest.fn().mockResolvedValue({ applied: true, balance: 0 });
    (svc as any).economy = { credit };
    const now = new Date();
    for (let i = 0; i < WEEKLY_MISSION.target + 3; i++) {
      await svc.record(1, WEEKLY_MISSION.event, { eventKey: `wk${i}`, at: now });
    }
    const weekly = credit.mock.calls.filter(([, , reason, key]) => reason === "mission" && key.endsWith(`:${WEEKLY_MISSION.key}`));
    expect(weekly).toHaveLength(1);
    expect(weekly[0][1]).toBe(WEEKLY_MISSION.coins);
    expect(weekly[0][3]).toMatch(/^mission:1:\d{4}-\d{2}-\d{2}:/);
  });

  it("adds guessed words to the language table", async () => {
    const { svc, languages } = makeService();
    await svc.record(1, "word_guessed", { eventKey: "w1", languageId: 3 });
    expect(languages.query).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT"), [1, 3, 1]);
  });

  it("never throws into the game", async () => {
    const { svc } = makeService();
    (svc as any).xp.insert = async () => {
      throw new Error("db down");
    };
    await expect(svc.record(1, "game_won", { eventKey: "x" })).resolves.toBeUndefined();
  });
});

describe("spaced repetition", () => {
  const now = new Date("2026-11-11T10:00:00Z");
  it("moves a known word one box up with a longer wait", () => {
    expect(nextReview(0, true, now)).toEqual({ box: 1, dueAt: new Date("2026-11-13T10:00:00Z") });
    expect(nextReview(2, true, now).dueAt).toEqual(new Date("2026-11-19T10:00:00Z"));
  });
  it("sends a forgotten word back to the start, due now", () => {
    expect(nextReview(4, false, now)).toEqual({ box: 0, dueAt: now });
  });
  it("stops at the last box", () => {
    expect(nextReview(5, true, now).box).toBe(5);
  });
});

describe("review streak", () => {
  it("counts consecutive days ending today or yesterday", () => {
    expect(streakDays(["2026-11-09", "2026-11-10", "2026-11-11"], "2026-11-11")).toBe(3);
    expect(streakDays(["2026-11-09", "2026-11-10"], "2026-11-11")).toBe(2);
    expect(streakDays(["2026-11-08", "2026-11-10"], "2026-11-11")).toBe(1);
    expect(streakDays([], "2026-11-11")).toBe(0);
  });
});
