import {
  TEAM_COLORS,
  WORDS_COUNTS,
  aliveTeams,
  assassinsFor,
  buildDeal,
  dealCounts,
  maxPlayersFor,
  maxTeamsForWords,
  nextAliveTeam,
  rotateTo,
  effectiveKind,
  lastStandingReason,
} from "./game.rules";

describe("game.rules", () => {
  it("exposes palette and word counts", () => {
    expect([...TEAM_COLORS]).toEqual(["red", "blue", "green", "purple"]);
    expect([...WORDS_COUNTS]).toEqual([20, 24, 28, 32, 36, 40]);
  });

  it("maxTeamsForWords", () => {
    expect([20, 24].map(maxTeamsForWords)).toEqual([2, 2]);
    expect([28, 32].map(maxTeamsForWords)).toEqual([3, 3]);
    expect([36, 40].map(maxTeamsForWords)).toEqual([4, 4]);
  });

  it("maxPlayersFor / assassinsFor", () => {
    expect(maxPlayersFor(3)).toBe(18);
    expect(assassinsFor(4)).toBe(3);
  });

  it("dealCounts known values", () => {
    expect(dealCounts(24, 2)).toEqual({ starter: 9, other: 8, neutral: 6, assassins: 1 });
    expect(dealCounts(20, 2)).toEqual({ starter: 8, other: 7, neutral: 4, assassins: 1 });
    expect(dealCounts(28, 3)).toEqual({ starter: 8, other: 7, neutral: 4, assassins: 2 });
    expect(dealCounts(40, 4)).toEqual({ starter: 9, other: 8, neutral: 4, assassins: 3 });
  });

  it("dealCounts sums to words with >= 4 neutral for every valid combo", () => {
    for (const words of WORDS_COUNTS) {
      for (let teams = 2; teams <= maxTeamsForWords(words); teams++) {
        const c = dealCounts(words, teams);
        expect(c.starter + c.other * (teams - 1) + c.neutral + c.assassins).toBe(words);
        expect(c.neutral).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it("buildDeal distributes cards", () => {
    const deal = buildDeal(36, 4, 2);
    const c = dealCounts(36, 4);
    expect(deal).toHaveLength(36);
    const teamCount = (t: number) => deal.filter((d) => d.kind === "team" && d.team === t).length;
    expect(teamCount(2)).toBe(c.starter);
    for (const t of [0, 1, 3]) expect(teamCount(t)).toBe(c.other);
    expect(deal.filter((d) => d.kind === "assassin")).toHaveLength(3);
    expect(deal.filter((d) => d.kind === "neutral")).toHaveLength(c.neutral);
  });

  it("nextAliveTeam / aliveTeams", () => {
    const order = ["red", "blue", "green"];
    expect(nextAliveTeam(order, ["blue"], "red")).toBe("green");
    expect(nextAliveTeam(order, ["blue"], "green")).toBe("red");
    expect(nextAliveTeam(order, ["blue", "green"], "red")).toBeNull();
    expect(nextAliveTeam(order, [], "red")).toBe("blue");
    expect(aliveTeams(order, ["blue"])).toEqual(["red", "green"]);
  });
});

describe("game.rules turn helpers", () => {
  it("rotateTo", () => {
    expect(rotateTo(["red", "blue", "green"], "green")).toEqual(["green", "red", "blue"]);
    expect(rotateTo(["red", "blue", "green"], "red")).toEqual(["red", "blue", "green"]);
    expect(rotateTo(["red", "blue"], "purple")).toEqual(["red", "blue"]);
  });

  it("effectiveKind", () => {
    expect(effectiveKind("green", ["green"])).toBe("neutral");
    expect(effectiveKind("red", ["green"])).toBe("red");
    expect(effectiveKind("assassin", ["green"])).toBe("assassin");
  });

  it("lastStandingReason", () => {
    expect(lastStandingReason(2, true)).toBe("assassin");
    expect(lastStandingReason(2, false)).toBe("last");
    expect(lastStandingReason(3, true)).toBe("last");
  });
});
