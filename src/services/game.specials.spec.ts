import { GameService } from "./game.service";

const card = (id: number, kind: string, extra: object = {}) => ({
  id,
  kind,
  revealed: false,
  texts: [{ l: 1, t: `w${id}` }],
  ...extra,
});

const make = (cards: any[], turn = "red") => {
  const state: any = {
    code: "ABC123",
    roomId: 1,
    phase: "guess",
    paused: false,
    turnTeam: turn,
    teams: ["red", "blue"],
    order: ["red", "blue"],
    eliminations: [],
    cardVotes: {},
    endVotes: [],
    deadline: 0,
    settings: { timeForGuess: 15, timeForBreak: 30, timeForRound: 60 },
    clues: [{ team: turn, text: "x", count: 2, userId: 1, at: 0, guessed: 0, miss: false }],
    players: { 1: { id: 1, team: turn, role: "player", online: true } },
    cards,
  };
  const svc: any = new GameService(
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    { update: jest.fn().mockResolvedValue(undefined) } as any,
    {} as any,
  );
  svc.mutate = async (_code: string, fn: any) => fn(state);
  svc.emitEvent = jest.fn();
  svc.endGame = jest.fn(async (s: any, winner: any, reason: string) => {
    s.phase = "ended";
    s.winner = winner;
    s.reason = reason;
  });
  return { svc, state };
};

const clueState = (mech: Partial<Record<string, boolean>> = {}) => {
  const made = make([card(1, "red"), card(2, "red"), card(3, "red"), card(4, "blue")]);
  made.state.phase = "clue";
  made.state.clues = [];
  made.state.bonusTries = {};
  made.state.clueTypesLeft = {};
  made.state.settings.mechanics = { part: true, bet: true, ...mech };
  made.state.players[1].role = "leader";
  return made;
};

const open = (svc: any, id: number) => svc.openCard(1, "ABC123", id);

describe("Double agent", () => {
  it("stays closed on the first look and ends the turn", async () => {
    const { svc, state } = make([card(1, "double"), card(2, "red"), card(3, "blue")]);
    await open(svc, 1);
    expect(state.cards[0].revealed).toBe(false);
    expect(state.cards[0].doubleSeen).toBe("red");
    expect(state.turnTeam).toBe("blue");
    expect(state.clues[0].miss).toBe(true);
  });

  it("is turned by the squad that opens it second, and counts as its word", async () => {
    const { svc, state } = make([
      card(1, "double", { doubleSeen: "red" }),
      card(2, "red"),
      card(3, "blue"),
    ], "blue");
    state.players[1].team = "blue";
    await open(svc, 1);
    expect(state.cards[0]).toMatchObject({ revealed: true, claimedBy: "blue" });
    // blue: one word left minus the turned Double = nothing left
    expect(state.winner).toBe("blue");
    expect(state.reason).toBe("words");
  });

  it("lowers the words left by one when turned", () => {
    const { svc, state } = make([
      card(1, "double", { revealed: true, claimedBy: "red" }),
      card(2, "red"),
      card(3, "red"),
    ]);
    expect(svc.remaining(state, "red")).toBe(1);
    expect(svc.remaining(state, "blue")).toBe(0);
  });
});

describe("Safe", () => {
  it("gives the handler another clue when it is the first word guessed", async () => {
    const { svc, state } = make([
      card(1, "red", { safe: true }),
      card(2, "red"),
      card(3, "blue"),
    ]);
    await open(svc, 1);
    expect(state.phase).toBe("clue");
    expect(state.turnTeam).toBe("red");
    expect(svc.emitEvent).toHaveBeenCalledWith("ABC123", "turn:safe", { team: "red" });
  });

  it("does nothing special when it is not the first word guessed", async () => {
    const { svc, state } = make([
      card(1, "red", { safe: true }),
      card(2, "red"),
      card(3, "red"),
      card(4, "blue"),
    ]);
    state.clues[0].guessed = 1;
    await open(svc, 1);
    expect(state.phase).toBe("guess");
    expect(svc.emitEvent).not.toHaveBeenCalledWith("ABC123", "turn:safe", expect.anything());
  });
});

describe("clues with bets and partial ciphers", () => {
  const send = (svc: any, text: string, count: number, type?: string, bet?: boolean) =>
    svc.sendClue(1, "ABC123", text, count, type, bet);

  it("limits tries to the number + 1 when bets are on", async () => {
    const { svc, state } = clueState();
    await send(svc, "лес", 1);
    expect(state.clues[0].tries).toBe(2);
    state.cards[0].kind = "red";
    state.players[1].role = "player";
    await svc.openCard(1, "ABC123", 1);
    expect(state.phase).toBe("guess");
    await svc.openCard(1, "ABC123", 2);
    // the second try was a hit too, but the tries are spent
    expect(state.turnTeam).toBe("blue");
  });

  it("does not limit tries in rooms without bets", async () => {
    const { svc, state } = clueState({ bet: false });
    await send(svc, "лес", 1);
    expect(state.clues[0].tries).toBeUndefined();
  });

  it("pays a won bet as a try next turn, and a lost one as −1", async () => {
    const { svc, state } = clueState();
    await send(svc, "лес", 1, "word", true);
    state.players[1].role = "player";
    await svc.openCard(1, "ABC123", 1); // the one announced card
    svc.switchTurn(state);
    expect(state.bonusTries.red).toBe(1);

    const lost = clueState();
    await send(lost.svc, "лес", 2, "word", true);
    lost.svc.switchTurn(lost.state);
    expect(lost.state.bonusTries.red).toBe(-1);
  });

  it("burns the bet on a Trap", async () => {
    const { svc, state } = clueState();
    state.cards.push(card(9, "trap"));
    await send(svc, "лес", 2, "word", true);
    state.players[1].role = "player";
    svc.springTrap = jest.fn();
    await svc.openCard(1, "ABC123", 9);
    expect(state.bonusTries.red ?? 0).toBe(0);
  });

  it("applies the previous bonus to the next clue and uses it up", async () => {
    const { svc, state } = clueState();
    state.bonusTries.red = 1;
    await send(svc, "лес", 1);
    expect(state.clues[0].tries).toBe(3);
    expect(state.bonusTries.red).toBeUndefined();
  });

  it("allows each partial cipher twice, forces one card for letters", async () => {
    const { svc, state } = clueState();
    await send(svc, "жи", 3, "letters");
    expect(state.clues[0].count).toBe(1);
    for (let i = 0; i < 1; i++) {
      state.phase = "clue";
      await send(svc, "ло", 2, "letters");
    }
    state.phase = "clue";
    await expect(send(svc, "пу", 1, "letters")).rejects.toMatchObject({
      code: "CLUE_TYPE_EXHAUSTED",
    });
    // another type still has its uses
    await expect(send(svc, "тварини", 2, "category")).resolves.toBeUndefined();
  });

  it("rejects bad partial ciphers and disabled mechanics", async () => {
    const { svc, state } = clueState();
    await expect(send(svc, "жив", 1, "letters")).rejects.toMatchObject({ code: "CLUE_INVALID" });
    await expect(send(svc, "w1", 1, "rhyme")).rejects.toMatchObject({ code: "CLUE_INVALID" });
    await expect(send(svc, "x", 1, "bogus")).rejects.toMatchObject({ code: "CLUE_INVALID" });
    state.settings.mechanics.part = false;
    await expect(send(svc, "жи", 1, "letters")).rejects.toMatchObject({ code: "CLUE_INVALID" });
    state.settings.mechanics.bet = false;
    await expect(send(svc, "лес", 1, "word", true)).rejects.toMatchObject({ code: "CLUE_INVALID" });
  });
});

describe("interception", () => {
  const setup = () => {
    const made = make([
      card(1, "red"),
      card(2, "red"),
      card(3, "blue"),
      card(4, "trap"),
      card(5, "witness"),
    ]);
    const { state } = made;
    state.teams = ["red", "blue", "green"];
    state.settings.mechanics = { icp: true };
    state.bonusTries = {};
    state.intercepted = [];
    state.interceptOpenUntil = Date.now() + 10_000;
    state.deadline = Date.now() + 70_000;
    state.players = {
      1: { id: 1, team: "red", role: "player", online: true },
      2: { id: 2, team: "blue", role: "player", online: true },
      3: { id: 3, team: "green", role: "player", online: true },
      4: { id: 4, team: "blue", role: "leader", online: true },
    };
    return made;
  };
  const tryIt = (svc: any, user: number, cardId: number) =>
    svc.tryIntercept(user, "ABC123", cardId);

  it("a hit opens the card for its owner, pays a try, and closes the window", async () => {
    const { svc, state } = setup();
    await tryIt(svc, 2, 1);
    expect(state.cards[0].revealed).toBe(true);
    expect(state.bonusTries.blue).toBe(1);
    expect(state.interceptOpenUntil).toBeNull();
    // the guessing time the window ate is given back
    expect(state.deadline - Date.now()).toBeLessThan(61_000);
    expect(svc.emitEvent).toHaveBeenCalledWith(
      "ABC123",
      "intercept:result",
      expect.objectContaining({ hit: true, team: "blue", cardId: 1 }),
    );
  });

  it("a miss costs a try and leaves the card closed; the window stays for others", async () => {
    const { svc, state } = setup();
    await tryIt(svc, 2, 4); // a Trap is only a miss
    expect(state.cards[3].revealed).toBe(false);
    expect(state.bonusTries.blue).toBe(-1);
    expect(state.interceptOpenUntil).not.toBeNull();
    // the other squad can still hit
    await tryIt(svc, 3, 2);
    expect(state.cards[1].revealed).toBe(true);
    expect(state.bonusTries.green).toBe(1);
  });

  it("is decided by arrival order: the second interceptor finds the window closed", async () => {
    const { svc } = setup();
    await tryIt(svc, 2, 1);
    await expect(tryIt(svc, 3, 2)).rejects.toMatchObject({ code: "INTERCEPT_CLOSED" });
  });

  it("allows one attempt per squad", async () => {
    const { svc } = setup();
    await tryIt(svc, 2, 5);
    await expect(tryIt(svc, 2, 1)).rejects.toMatchObject({ code: "INTERCEPT_USED" });
  });

  it("is not for leaders or for the squad on turn", async () => {
    const { svc } = setup();
    await expect(tryIt(svc, 4, 1)).rejects.toMatchObject({ code: "INTERCEPT_NOT_ALLOWED" });
    await expect(tryIt(svc, 1, 1)).rejects.toMatchObject({ code: "INTERCEPT_NOT_ALLOWED" });
  });

  it("is closed after ten seconds and when the mechanic is off", async () => {
    const late = setup();
    late.state.interceptOpenUntil = Date.now() - 1;
    await expect(tryIt(late.svc, 2, 1)).rejects.toMatchObject({ code: "INTERCEPT_CLOSED" });
    const off = setup();
    off.state.settings.mechanics.icp = false;
    await expect(tryIt(off.svc, 2, 1)).rejects.toMatchObject({ code: "INTERCEPT_CLOSED" });
  });

  it("keeps the squad on turn from guessing while the window is open", async () => {
    const { svc } = setup();
    await expect(svc.openCard(1, "ABC123", 1)).rejects.toMatchObject({
      code: "INTERCEPT_WINDOW",
    });
  });

  it("a hit on the last word wins the game for the owner", async () => {
    const { svc, state } = setup();
    state.cards[1].revealed = true; // only card 1 is left for red
    await tryIt(svc, 2, 1);
    expect(state.winner).toBe("red");
  });

  it("opens a window after a clue only when another squad has an agent online", async () => {
    const { svc, state } = clueState({ icp: true });
    state.teams = ["red", "blue"];
    state.players[2] = { id: 2, team: "blue", role: "player", online: true };
    await svc.sendClue(1, "ABC123", "лес", 1);
    expect(state.interceptOpenUntil).toBeGreaterThan(Date.now());
    expect(svc.emitEvent).toHaveBeenCalledWith("ABC123", "intercept:open", expect.anything());

    const none = clueState({ icp: true });
    none.state.teams = ["red", "blue"];
    await none.svc.sendClue(1, "ABC123", "лес", 1);
    expect(none.state.interceptOpenUntil).toBeNull();
  });
});

describe("tournament", () => {
  const tour = (round = 1, rounds = 3) => {
    const made = make([card(1, "red"), card(2, "blue"), card(3, "blue"), card(4, "trap")]);
    const { state, svc } = made;
    state.settings.mode = "tournament";
    state.settings.mechanics = { bet: true, icp: true };
    state.settings.modeParams = { rounds };
    state.bonusTries = {};
    state.clueTypesLeft = {};
    state.tournament = {
      round,
      rounds,
      points: {},
      turns: {},
      roundBonus: {},
      roundTurns: { red: 3, blue: 4 },
      history: [],
    };
    // the real endGame (touches the DB layer), with the persistence stubbed
    svc.endGame = GameService.prototype["endGame" as keyof GameService] as any;
    svc.setStatus = jest.fn();
    svc.applyPendingSettings = jest.fn();
    svc.userRepo = { increment: jest.fn() };
    return made;
  };

  it("a finished round scores places and keeps the tournament going", async () => {
    const { svc, state } = tour(1, 3);
    state.cards[0].revealed = true; // red has found its only word
    await svc.endGame(state, "red", "words");
    expect(state.reason).toBe("round");
    expect(state.tournament.history).toHaveLength(1);
    expect(state.tournament.points).toEqual({ red: 1, blue: 0 });
    expect(svc.userRepo.increment).not.toHaveBeenCalled();
  });

  it("adds bonuses to the place points", async () => {
    const { svc, state } = tour();
    state.tournament.roundBonus = { red: 2, blue: -1 };
    await svc.endGame(state, "red", "words");
    expect(state.tournament.points).toEqual({ red: 3, blue: -1 });
  });

  it("the last round names the tournament winner", async () => {
    const { svc, state } = tour(3, 3);
    state.tournament.points = { red: 1, blue: 4 };
    state.tournament.turns = { red: 10, blue: 12 };
    await svc.endGame(state, "red", "words");
    // red wins the round (+1 = 2), blue still leads 4
    expect(state.reason).toBe("words");
    expect(state.winner).toBe("blue");
    expect(svc.userRepo.increment).toHaveBeenCalled();
  });

  it("pays bets in points instead of tries", () => {
    const { svc, state } = tour();
    state.clues = [{ team: "red", bet: true, count: 1, guessed: 1, miss: false, text: "x" }];
    svc.settleBet(state);
    expect(state.tournament.roundBonus.red).toBe(2);
    expect(state.bonusTries.red).toBeUndefined();
    state.clues = [{ team: "blue", bet: true, count: 2, guessed: 0, miss: true, text: "y" }];
    svc.settleBet(state);
    expect(state.tournament.roundBonus.blue).toBe(-1);
  });

  it("a Trap costs the squad a point", async () => {
    const { svc, state } = tour();
    svc.pickReplacementWord = jest.fn().mockResolvedValue(null);
    await svc.springTrap(state, "red", 4);
    expect(state.tournament.roundBonus.red).toBe(-1);
  });

  it("counts turns of the round", () => {
    const { svc, state } = tour();
    svc.switchTurn(state);
    expect(state.tournament.roundTurns.red).toBe(4);
  });
});

describe("co-op", () => {
  const coop = (turns = 0, limit = 5) => {
    const made = make([card(1, "red"), card(2, "red"), card(3, "witness"), card(4, "trap")]);
    const { state, svc } = made;
    state.teams = ["red"];
    state.order = ["red"];
    state.settings.mode = "coop";
    state.coop = { turns, limit };
    state.bonusTries = {};
    svc.endGame = GameService.prototype["endGame" as keyof GameService] as any;
    svc.setStatus = jest.fn();
    svc.applyPendingSettings = jest.fn();
    svc.userRepo = { increment: jest.fn() };
    return made;
  };

  it("counts every ended turn and keeps the same squad playing", () => {
    const { svc, state } = coop();
    svc.switchTurn(state);
    expect(state.coop.turns).toBe(1);
    expect(state.turnTeam).toBe("red");
    expect(state.phase).toBe("clue");
  });

  it("a Trap burns one more turn", async () => {
    const { svc, state } = coop();
    svc.pickReplacementWord = jest.fn().mockResolvedValue(null);
    await svc.openCard(1, "ABC123", 4);
    // the Trap ended the turn (+1) and burned another (+1)
    expect(state.coop.turns).toBe(2);
  });

  it("the squad loses when the last turn is over", async () => {
    const { svc, state } = coop(5, 5);
    await svc.checkCoopDefeat(state);
    expect(state.phase).toBe("ended");
    expect(state.reason).toBe("turns");
    expect(state.winner).toBeNull();
  });

  it("is still playing before the limit and after the game has ended", async () => {
    const early = coop(4, 5);
    await early.svc.checkCoopDefeat(early.state);
    expect(early.state.phase).toBe("guess");
    const done = coop(5, 5);
    done.state.phase = "ended";
    done.state.reason = "words";
    await done.svc.checkCoopDefeat(done.state);
    expect(done.state.reason).toBe("words");
  });

  it("finding all words wins as usual", async () => {
    const { svc, state } = coop(1, 5);
    state.cards[0].revealed = true;
    await svc.openCard(1, "ABC123", 2);
    expect(state.winner).toBe("red");
    expect(state.reason).toBe("words");
  });
});

describe("solo handler", () => {
  const solo = (speed = 2) => {
    const made = make([
      card(1, "red"),
      card(2, "red"),
      card(3, "blue"),
      card(4, "blue"),
      card(5, "blue"),
      card(6, "witness"),
    ]);
    const { state, svc } = made;
    // red are the people, blue is the Shadow
    state.teams = ["red", "blue"];
    state.order = ["red", "blue"];
    state.settings.mode = "solo";
    state.settings.modeParams = { speed };
    state.pendingShadow = [];
    svc.endGame = GameService.prototype["endGame" as keyof GameService] as any;
    svc.setStatus = jest.fn();
    svc.applyPendingSettings = jest.fn();
    svc.userRepo = { increment: jest.fn() };
    svc.roomWordsRepo = { update: jest.fn().mockResolvedValue(undefined) };
    return made;
  };
  const closedShadow = (state: any) =>
    state.cards.filter((c: any) => c.kind === "blue" && !c.revealed).length;

  it("the Shadow is the second squad and people never sit in it", () => {
    const { svc, state } = solo();
    expect(svc.shadowTeam(state)).toBe("blue");
    expect(svc.humanTeams(state)).toEqual(["red"]);
    expect(() => svc.seat(state, state.players[1], "blue", "player")).toThrow();
  });

  it("opens its words in the gap between the people's turns", () => {
    const { svc, state } = solo(2);
    svc.switchTurn(state);
    expect(closedShadow(state)).toBe(1);
    expect(state.pendingShadow).toHaveLength(2);
    // and hands the turn straight back to the people
    expect(state.turnTeam).toBe("red");
    expect(state.phase).toBe("clue");
  });

  it("saves and announces the cards it opened", async () => {
    const { svc, state } = solo(1);
    svc.switchTurn(state);
    await svc.settleShadow(state);
    expect(state.pendingShadow).toEqual([]);
    expect(svc.roomWordsRepo.update).toHaveBeenCalledTimes(1);
    expect(svc.emitEvent).toHaveBeenCalledWith("ABC123", "shadow:opened", expect.anything());
    // the game goes on: the people write the next clue
    expect(state.phase).toBe("clue");
  });

  it("the people lose when the Shadow finds its last word", async () => {
    const { svc, state } = solo(3);
    svc.switchTurn(state);
    await svc.settleShadow(state);
    expect(closedShadow(state)).toBe(0);
    expect(state.phase).toBe("ended");
    expect(state.reason).toBe("shadow");
    expect(state.winner).toBe("blue");
  });

  it("the people win by finding their own words first", async () => {
    const { svc, state } = solo();
    state.cards[0].revealed = true;
    await svc.openCard(1, "ABC123", 2);
    expect(state.winner).toBe("red");
    expect(state.reason).toBe("words");
  });

  it("a mistake that opens the Shadow's last word also loses", async () => {
    const { svc, state } = solo();
    state.cards[2].revealed = true;
    state.cards[3].revealed = true;
    await svc.openCard(1, "ABC123", 5);
    expect(state.reason).toBe("shadow");
  });
});
