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
  normalizeMechanics,
  CLASSIC_DEAL,
  placePoints,
  rankRound,
  tournamentRounds,
  translatorProblem,
  coopTurns,
  shadowSpeed,
  pickShadowCards,
  maxAgentsFor,
  tournamentWinner,
  betDelta,
  clueProblem,
  clueTries,
  dealOptionsFor,
  LEGACY_MECHANICS,
  DEFAULT_MECHANICS,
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
    expect(dealCounts(24, 2)).toEqual({ starter: 9, other: 8, witness: 6, traps: 1, double: 0 });
    expect(dealCounts(20, 2)).toEqual({ starter: 8, other: 7, witness: 4, traps: 1, double: 0 });
    expect(dealCounts(28, 3)).toEqual({ starter: 8, other: 7, witness: 4, traps: 2, double: 0 });
    expect(dealCounts(40, 4)).toEqual({ starter: 9, other: 8, witness: 4, traps: 3, double: 0 });
  });

  it("dealCounts sums to words with >= 4 neutral for every valid combo", () => {
    for (const words of WORDS_COUNTS) {
      for (let teams = 2; teams <= maxTeamsForWords(words); teams++) {
        const c = dealCounts(words, teams);
        expect(c.starter + c.other * (teams - 1) + c.witness + c.traps + c.double).toBe(words);
        expect(c.witness).toBeGreaterThanOrEqual(4);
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
    expect(deal.filter((d) => d.kind === "trap")).toHaveLength(3);
    expect(deal.filter((d) => d.kind === "witness")).toHaveLength(c.witness);
  });

  it("dealCounts without traps turns them into witnesses", () => {
    const c = dealCounts(36, 4, { traps: false, double: false });
    expect(c.traps).toBe(0);
    expect(c.starter + c.other * 3 + c.witness).toBe(36);
    expect(buildDeal(36, 4, 0, { ...CLASSIC_DEAL, traps: false }).some((d) => d.kind === "trap")).toBe(false);
  });

  it("deals special cards for every size and squad count", () => {
    const all = dealOptionsFor(DEFAULT_MECHANICS);
    for (const words of WORDS_COUNTS) {
      for (let teams = 2; teams <= maxTeamsForWords(words); teams++) {
        const deal = buildDeal(words, teams, 0, all);
        expect(deal).toHaveLength(words);
        expect(deal.filter((d) => d.kind === "double")).toHaveLength(1);
        expect(deal.filter((d) => d.kind === "trap")).toHaveLength(teams - 1);
        expect(deal.filter((d) => d.kind === "witness").length).toBeGreaterThanOrEqual(3);
        for (let t = 0; t < teams; t++) {
          const own = deal.filter((d) => d.kind === "team" && d.team === t);
          expect(own.filter((d) => d.safe)).toHaveLength(1);
        }
        const ciphers = deal.filter((d) => d.cipher);
        expect(ciphers.length).toBeGreaterThanOrEqual(2);
        expect(ciphers.length).toBeLessThanOrEqual(3);
        expect(ciphers.every((d) => d.kind !== "trap")).toBe(true);
        // a Safe belongs to a team's words only
        expect(deal.filter((d) => d.safe).every((d) => d.kind === "team")).toBe(true);
      }
    }
  });

  it("normalizeMechanics", () => {
    expect(normalizeMechanics(undefined)).toEqual(LEGACY_MECHANICS);
    expect(normalizeMechanics({ trap: false, bogus: true, dbl: "yes" }).trap).toBe(false);
    expect(normalizeMechanics({ dbl: "yes" }).dbl).toBe(false);
    expect(normalizeMechanics({}, DEFAULT_MECHANICS).icp).toBe(true);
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

describe("clues (stage B)", () => {
  it("clueTries is the number + 1 with the bonus, at least one", () => {
    expect(clueTries(2, 0)).toBe(3);
    expect(clueTries(2, 1)).toBe(4);
    expect(clueTries(1, -1)).toBe(1);
    expect(clueTries(0, -3)).toBe(1);
  });

  it("betDelta pays +1 for a full find, −1 for less, 0 after a Trap or without a bet", () => {
    expect(betDelta({ bet: true, count: 2, guessed: 2 })).toBe(1);
    expect(betDelta({ bet: true, count: 2, guessed: 1 })).toBe(-1);
    expect(betDelta({ bet: true, count: 2, guessed: 1, trapped: true })).toBe(0);
    expect(betDelta({ bet: false, count: 2, guessed: 2 })).toBe(0);
  });

  it("clueProblem checks partial ciphers", () => {
    const board = ["лис", "собака"];
    expect(clueProblem("word", "що завгодно", board)).toBeNull();
    expect(clueProblem("letters", "жи", board)).toBeNull();
    expect(clueProblem("letters", "жив", board)).toBe("CLUE_INVALID");
    expect(clueProblem("letters", "ж1", board)).toBe("CLUE_INVALID");
    expect(clueProblem("rhyme", "Лис", board)).toBe("CLUE_INVALID");
    expect(clueProblem("category", "тварини", board)).toBeNull();
    expect(clueProblem("category", "  ", board)).toBe("CLUE_INVALID");
  });
});

describe("tournament rules", () => {
  it("tournamentRounds clamps to 2–5 and defaults to 3", () => {
    expect(tournamentRounds(undefined)).toBe(3);
    expect(tournamentRounds({ rounds: 1 })).toBe(2);
    expect(tournamentRounds({ rounds: 9 })).toBe(5);
    expect(tournamentRounds({ rounds: 4 })).toBe(4);
    expect(tournamentRounds({ rounds: "x" })).toBe(3);
  });

  it("placePoints is 3/2/1/0 with four squads", () => {
    expect([0, 1, 2, 3].map((p) => placePoints(4, p))).toEqual([3, 2, 1, 0]);
    expect([0, 1].map((p) => placePoints(2, p))).toEqual([1, 0]);
  });

  it("rankRound puts the finisher first, then fewer words left, then fewer turns", () => {
    const order = rankRound(
      [
        { team: "red", remaining: 3, turns: 5 },
        { team: "blue", remaining: 0, turns: 7 },
        { team: "green", remaining: 3, turns: 4 },
        { team: "purple", remaining: 1, turns: 9 },
      ],
      "blue",
    );
    expect(order).toEqual(["blue", "purple", "green", "red"]);
  });

  it("tournamentWinner: most points, then fewer turns, null when level", () => {
    expect(tournamentWinner([{ team: "a", points: 5, turns: 9 }, { team: "b", points: 6, turns: 20 }])).toBe("b");
    expect(tournamentWinner([{ team: "a", points: 6, turns: 9 }, { team: "b", points: 6, turns: 10 }])).toBe("a");
    expect(tournamentWinner([{ team: "a", points: 6, turns: 9 }, { team: "b", points: 6, turns: 9 }])).toBeNull();
  });
});

describe("translator rules", () => {
  it("needs a translation language that differs from the board's", () => {
    expect(translatorProblem(true, 1, 2)).toBeNull();
    expect(translatorProblem(false, 1, 2)).toBe("translation");
    expect(translatorProblem(true, 1, null)).toBe("translation");
    expect(translatorProblem(true, 1, 1)).toBe("translation");
    expect(translatorProblem(true, undefined, 2)).toBe("translation");
  });
});

describe("co-op rules", () => {
  it("coopTurns clamps to 5–14 and defaults to 9", () => {
    expect(coopTurns(undefined)).toBe(9);
    expect(coopTurns({ turns: 2 })).toBe(5);
    expect(coopTurns({ turns: 30 })).toBe(14);
    expect(coopTurns({ turns: 7 })).toBe(7);
  });

  it("a single squad seats twelve and meets two Traps", () => {
    expect(maxPlayersFor(1)).toBe(12);
    expect(maxAgentsFor(1)).toBe(11);
    expect(maxAgentsFor(2)).toBe(5);
    for (const words of WORDS_COUNTS) {
      const deal = buildDeal(words, 1, 0, dealOptionsFor(DEFAULT_MECHANICS));
      expect(deal).toHaveLength(words);
      expect(deal.filter((d) => d.kind === "trap")).toHaveLength(2);
      expect(deal.every((d) => d.kind !== "team" || d.team === 0)).toBe(true);
      expect(deal.filter((d) => d.kind === "team").length).toBeGreaterThan(0);
    }
  });
});

describe("solo rules", () => {
  it("shadowSpeed clamps to 1–3 and defaults to 2", () => {
    expect(shadowSpeed(undefined)).toBe(2);
    expect(shadowSpeed({ speed: 0 })).toBe(1);
    expect(shadowSpeed({ speed: 9 })).toBe(3);
    expect(shadowSpeed({ speed: 3 })).toBe(3);
  });

  it("pickShadowCards takes `speed` distinct closed cards, or all that are left", () => {
    const picked = pickShadowCards([1, 2, 3, 4, 5], 3);
    expect(picked).toHaveLength(3);
    expect(new Set(picked).size).toBe(3);
    expect(pickShadowCards([1, 2], 3).sort()).toEqual([1, 2]);
    expect(pickShadowCards([], 2)).toEqual([]);
    expect(pickShadowCards([7, 8, 9], 1, () => 0)).toEqual([7]);
  });
});
