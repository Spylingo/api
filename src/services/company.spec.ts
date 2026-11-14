import { companyGameRecord, companyStats, periodStart, GameRow } from "./company.rules";
import { CompanyService } from "./company.service";

const state = (over: Record<string, any> = {}): any => ({
  companyId: 5,
  gameKey: "9:1000000",
  reason: "words",
  winner: "red",
  teams: ["red", "blue"],
  settings: { mode: "classic", languageWords: { id: 1 } },
  players: {
    1: { id: 1, team: "red", role: "leader" },
    2: { id: 2, team: "red", role: "player" },
    3: { id: 3, team: "blue", role: "leader" },
    4: { id: 4, team: "blue", role: "player" },
  },
  cards: [
    { kind: "red", revealed: true, texts: [{ l: 1, t: "Маяк" }] },
    { kind: "red", revealed: true, texts: [{ l: 1, t: "Опора" }] },
    { kind: "blue", revealed: false, texts: [{ l: 1, t: "Лінза" }] },
    { kind: "trap", revealed: false, texts: [{ l: 1, t: "X" }] },
  ],
  clues: [{ team: "red", userId: 1, count: 2, guessed: 2 }],
  ...over,
});

describe("companyGameRecord", () => {
  it("records squads, accuracy and the words", () => {
    const r = companyGameRecord(state(), 5, 1000000 + 600000)!;
    expect(r.game).toMatchObject({ mode: "classic", agents: 2, durationSec: 600, found: 2, total: 3, traps: 0, winner: "red" });
    expect(r.game.words).toEqual([{ w: "маяк", f: 1 }, { w: "опора", f: 1 }, { w: "лінза", f: 0 }]);
    const leader = r.players.find((p) => p.userId === 1)!;
    expect(leader).toMatchObject({ won: true, clueFound: 2, clueCount: 2, teamFound: 2, teamTotal: 2 });
    expect(r.players.find((p) => p.userId === 3)!.won).toBe(false);
  });
  it("skips abandoned games and tournament rounds", () => {
    expect(companyGameRecord(state({ reason: "abandoned" }), 5)).toBeNull();
    expect(companyGameRecord(state({ reason: "round" }), 5)).toBeNull();
  });
});

describe("companyStats", () => {
  const row = (won: boolean, found: 0 | 1): GameRow => ({
    game: { mode: "classic", teamsCount: 2, agents: 1, durationSec: 600, winner: null, reason: "words", traps: 0, found: 1, total: 2, words: [{ w: "маяк", f: found }], endedAt: new Date() },
    players: [
      { userId: 1, team: "red", role: "leader", won, clueFound: 1, clueCount: 2, teamFound: 1, teamTotal: 2 },
      { userId: 2, team: "red", role: "player", won, clueFound: 0, clueCount: 0, teamFound: 1, teamTotal: 2 },
    ],
  });
  const names = new Map([[1, "A"], [2, "B"]]);
  it("ranks only agents with 3+ games and finds pairs and hard words", () => {
    const three = companyStats([row(true, 0), row(true, 1), row(false, 0)], names);
    expect(three.agents.map((a) => a.userId).sort()).toEqual([1, 2]);
    expect(three.agents.find((a) => a.userId === 1)).toMatchObject({ wins: 2, leaderAccuracy: 50, agentAccuracy: null });
    expect(three.pairs[0]).toMatchObject({ leader: 1, agent: 2, games: 3, wins: 2 });
    expect(three.hardWords[0]).toMatchObject({ word: "маяк", rate: 33 });
    expect(companyStats([row(true, 1)], names).agents).toEqual([]);
  });
  it("period start", () => {
    expect(periodStart("all")).toBeNull();
    expect(periodStart("w", new Date("2026-11-11T00:00:00Z"))!.toISOString()).toBe("2026-11-04T00:00:00.000Z");
  });
});

describe("CompanyService.create", () => {
  const make = (plus: boolean, owned = 0) => {
    const companies: any = { count: async () => owned, save: async (x: any) => ({ id: 1, ...x }) };
    const members: any = { find: async () => [] };
    return new CompanyService(companies, members, {} as any, {} as any, {} as any, { isPlus: async () => plus } as any);
  };
  it("needs Plus and a sane name", async () => {
    await expect(make(false).create(1, "Friday")).rejects.toMatchObject({ response: { code: "PLUS_REQUIRED" } });
    await expect(make(true).create(1, "x")).rejects.toMatchObject({ response: { code: "BAD_NAME" } });
    await expect(make(true, 3).create(1, "Friday")).rejects.toMatchObject({ response: { code: "COMPANY_LIMIT" } });
    const ok = await make(true).create(1, " Friday ");
    expect(ok).toMatchObject({ name: "Friday", owner: true, max: 24 });
    expect(ok.inviteCode).toBeTruthy();
  });
});
