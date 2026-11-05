// Pure game rules (no I/O, no path aliases).
// NOTE: TEAM_COLORS, WORDS_COUNTS and maxTeamsForWords are duplicated in the
// client package (client/src/utils/...); keep both copies in sync.

export const TEAM_COLORS = ["red", "blue", "green", "purple"] as const;
export type TeamColor = (typeof TEAM_COLORS)[number];

/** Card counts a room can be created with. */
export const WORDS_COUNTS = [20, 24, 28, 32, 36, 40] as const;

export type DealCard = (
  | { kind: "team"; team: number }
  | { kind: "witness" }
  | { kind: "trap" }
  | { kind: "double" }
) & {
  /** a word of its team that grants one more clue when it is the first one guessed */
  safe?: boolean;
  /** shown in another language until it is opened */
  cipher?: boolean;
};

export interface DealOptions {
  traps: boolean;
  double: boolean;
  safe: boolean;
  cipher: boolean;
}

/** Everything off but the Traps: the classic deal. */
export const CLASSIC_DEAL: DealOptions = { traps: true, double: false, safe: false, cipher: false };

export const dealOptionsFor = (m: Mechanics): DealOptions => ({
  traps: m.trap,
  double: m.dbl,
  safe: m.safe,
  cipher: m.ciph,
});

/** Optional mechanics a room can switch on or off (stage B). */
export const MECHANIC_KEYS = ["trap", "dbl", "safe", "ciph", "bet", "part", "icp"] as const;
export type MechanicKey = (typeof MECHANIC_KEYS)[number];
export type Mechanics = Record<MechanicKey, boolean>;

/** New rooms start with every mechanic on. */
export const DEFAULT_MECHANICS: Mechanics = {
  trap: true, dbl: true, safe: true, ciph: true, bet: true, part: true, icp: true,
};

/** Rooms created before the mechanics existed play the old rules, with Traps in place of assassins. */
export const LEGACY_MECHANICS: Mechanics = {
  trap: true, dbl: false, safe: false, ciph: false, bet: false, part: false, icp: false,
};

/** Merges a stored/partial value over `base`; unknown keys and non-booleans are dropped. */
export const normalizeMechanics = (value: unknown, base: Mechanics = LEGACY_MECHANICS): Mechanics => {
  const out = { ...base };
  if (value && typeof value === "object") {
    for (const key of MECHANIC_KEYS) {
      const v = (value as Record<string, unknown>)[key];
      if (typeof v === "boolean") out[key] = v;
    }
  }
  return out;
};

export const GAME_MODES = ["classic", "tournament", "translator", "solo", "coop"] as const;
export type GameMode = (typeof GAME_MODES)[number];
export const isGameMode = (v: unknown): v is GameMode =>
  typeof v === "string" && (GAME_MODES as readonly string[]).includes(v);

const STARTER_CARDS: Record<number, number> = { 20: 8, 24: 9, 28: 10 };

export const maxTeamsForWords = (words: number): 2 | 3 | 4 => {
  if (words >= 36) return 4;
  if (words >= 28) return 3;
  return 2;
};

/** A team seats 1 leader + 5 agents. */
export const maxPlayersFor = (teams: number): number =>
  teams === 1 ? 12 : 6 * teams;

/** Agents a squad seats besides its handler; the single squad of the Co-op mode is bigger. */
export const maxAgentsFor = (teams: number): number => (teams === 1 ? 11 : 5);

export const assassinsFor = (teams: number): number => teams - 1;

export const dealCounts = (
  words: number,
  teams: number,
  opts: Pick<DealOptions, "traps" | "double"> = CLASSIC_DEAL,
): { starter: number; other: number; witness: number; traps: number; double: number } => {
  // the single squad of the Co-op mode meets two Traps
  const trapCount = opts.traps ? (teams === 1 ? 2 : assassinsFor(teams)) : 0;
  let starter: number;
  let other: number;
  if (teams <= 2) {
    starter = STARTER_CARDS[words] ?? Math.floor(words * 0.36);
    other = starter - 1;
  } else {
    const base = Math.floor(words / (teams + 1));
    starter = base + 1;
    other = base;
  }
  // the Double agent takes the place of one Witness
  const double = opts.double ? 1 : 0;
  const witness = words - starter - other * (teams - 1) - trapCount - double;
  return { starter, other, witness, traps: trapCount, double };
};

const shuffle = <T>(items: T[]): T[] => {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
};

export const buildDeal = (
  words: number,
  teams: number,
  starterIndex: number,
  opts: DealOptions = CLASSIC_DEAL,
): DealCard[] => {
  const c = dealCounts(words, teams, opts);
  const deal: DealCard[] = [];
  for (let t = 0; t < teams; t++) {
    const n = t === starterIndex ? c.starter : c.other;
    for (let i = 0; i < n; i++) deal.push({ kind: "team", team: t });
  }
  for (let i = 0; i < c.witness; i++) deal.push({ kind: "witness" });
  for (let i = 0; i < c.traps; i++) deal.push({ kind: "trap" });
  for (let i = 0; i < c.double; i++) deal.push({ kind: "double" });
  shuffle(deal);

  if (opts.safe) {
    // one Safe among the words of every team
    for (let t = 0; t < teams; t++) {
      const own = deal.filter((d) => d.kind === "team" && d.team === t);
      shuffle([...own])[0].safe = true;
    }
  }
  if (opts.cipher) {
    // 2–3 ciphers on any card but a Trap
    const pool = shuffle(deal.filter((d) => d.kind !== "trap"));
    const n = 2 + Math.floor(Math.random() * 2);
    for (const card of pool.slice(0, n)) card.cipher = true;
  }
  return deal;
};

export const aliveTeams = <T>(order: T[], eliminated: T[]): T[] =>
  order.filter((t) => !eliminated.includes(t));

/** Next alive team after `current` in turn order; null iff no team other than `current` is alive. */
export const nextAliveTeam = <T>(order: T[], eliminated: T[], current: T): T | null => {
  const idx = order.indexOf(current);
  for (let step = 1; step < order.length; step++) {
    const candidate = order[(idx + step) % order.length];
    if (candidate !== current && !eliminated.includes(candidate)) return candidate;
  }
  return null;
};

/** `list` rotated so that it starts at `first`; unchanged when `first` is not in it. */
export const rotateTo = <T>(list: T[], first: T): T[] => {
  const idx = list.indexOf(first);
  return idx <= 0 ? [...list] : [...list.slice(idx), ...list.slice(0, idx)];
};

/** Unopened cards of an eliminated team play as neutral ones; the stored kind stays. */
export const effectiveKind = <K extends string>(kind: K, eliminated: string[]): K | "neutral" =>
  eliminated.includes(kind) ? "neutral" : kind;

/**
 * Why the game ends when only one team is left standing: a classic two-team game
 * lost on the assassin keeps "assassin", anything else is "last".
 */
export const lastStandingReason = (teams: number, byAssassin: boolean): "assassin" | "last" =>
  teams === 2 && byAssassin ? "assassin" : "last";

// ---------------------------------------------------------------- clues (stage B)

export const CLUE_TYPES = ["word", "letters", "rhyme", "category"] as const;
export type ClueType = (typeof CLUE_TYPES)[number];
export const isClueType = (v: unknown): v is ClueType =>
  typeof v === "string" && (CLUE_TYPES as readonly string[]).includes(v);

/** Each partial cipher (everything but a plain word) can be used this many times per game and squad. */
export const PARTIAL_CLUE_USES = 2;

export type PartialClueType = Exclude<ClueType, "word">;

export const freshClueTypesLeft = (): Record<PartialClueType, number> => ({
  letters: PARTIAL_CLUE_USES,
  rhyme: PARTIAL_CLUE_USES,
  category: PARTIAL_CLUE_USES,
});

/** Tries of a clue: the number + 1, plus the squad's bonus from a bet, never fewer than one. */
export const clueTries = (count: number, bonus: number): number =>
  Math.max(1, count + 1 + bonus);

/**
 * Result of a bet when the turn ends: +1 try next turn when every announced card
 * was found, −1 when not. A Trap burns the bet.
 */
export const betDelta = (clue: {
  bet?: boolean;
  count: number;
  guessed: number;
  trapped?: boolean;
}): -1 | 0 | 1 => {
  if (!clue.bet || clue.trapped) return 0;
  return clue.guessed >= clue.count ? 1 : -1;
};

/**
 * Checks a clue against its type. Returns an error code or null.
 * `boardWords` are the words of the board in every language (lower case).
 */
export const clueProblem = (
  type: ClueType,
  text: string,
  boardWords: string[],
): "CLUE_INVALID" | null => {
  const clean = text.trim();
  if (!clean) return "CLUE_INVALID";
  if (type === "word") return null;
  if (type === "letters" && !/^\p{L}{2}$/u.test(clean)) return "CLUE_INVALID";
  // a rhyme or a category must not be a word of the board; two letters must not spell one
  if (boardWords.includes(clean.toLowerCase())) return "CLUE_INVALID";
  return null;
};

/** After a clue the other squads have this long to try to intercept it. */
export const INTERCEPT_WINDOW_MS = 10_000;

// ------------------------------------------------------------- tournament

export const TOURNAMENT_ROUNDS = { min: 2, max: 5, default: 3 } as const;

export const tournamentRounds = (params: unknown): number => {
  const raw = (params as { rounds?: unknown } | null | undefined)?.rounds;
  const n = typeof raw === "number" ? Math.round(raw) : TOURNAMENT_ROUNDS.default;
  return Math.min(TOURNAMENT_ROUNDS.max, Math.max(TOURNAMENT_ROUNDS.min, n));
};

/** Points for a place: 3/2/1/0 with four squads, 2/1/0 with three, 1/0 with two. */
export const placePoints = (squads: number, place: number): number =>
  Math.max(0, squads - 1 - place);

export interface SquadScore<T> {
  team: T;
  /** words still to find */
  remaining: number;
  /** turns taken */
  turns: number;
}

/** Order of a finished round: the squad that finished first, then fewer words left, then fewer turns. */
export const rankRound = <T>(scores: SquadScore<T>[], winner: T | null): T[] =>
  scores
    .map((s, i) => ({ ...s, i }))
    .sort(
      (a, b) =>
        Number(b.team === winner) - Number(a.team === winner) ||
        a.remaining - b.remaining ||
        a.turns - b.turns ||
        a.i - b.i,
    )
    .map((s) => s.team);

/** Tournament winner: most points, ties broken by fewer turns; null when still level. */
export const tournamentWinner = <T>(
  rows: { team: T; points: number; turns: number }[],
): T | null => {
  const sorted = [...rows].sort((a, b) => b.points - a.points || a.turns - b.turns);
  if (!sorted.length) return null;
  const [first, second] = sorted;
  const tied = second && second.points === first.points && second.turns === first.turns;
  return tied ? null : first.team;
};

// -------------------------------------------------------------- translator

/**
 * The Translator board is in the language being learned (`languageId`), the
 * translation shown after a card opens is in the players' own language.
 * Needs both, and they must differ. Returns a problem name or null.
 */
export const translatorProblem = (
  translationCard: boolean,
  languageId: number | null | undefined,
  translationId: number | null | undefined,
): "translation" | null => {
  if (!translationCard || !translationId || !languageId) return "translation";
  return Number(translationId) === Number(languageId) ? "translation" : null;
};

// -------------------------------------------------------------------- co-op

export const COOP_TURNS = { min: 5, max: 14, default: 9 } as const;

export const coopTurns = (params: unknown): number => {
  const raw = (params as { turns?: unknown } | null | undefined)?.turns;
  const n = typeof raw === "number" ? Math.round(raw) : COOP_TURNS.default;
  return Math.min(COOP_TURNS.max, Math.max(COOP_TURNS.min, n));
};

// -------------------------------------------------------------------- solo

export const SHADOW_SPEED = { min: 1, max: 3, default: 2 } as const;

/** Cards the Shadow opens each turn (1–3). */
export const shadowSpeed = (params: unknown): number => {
  const raw = (params as { speed?: unknown } | null | undefined)?.speed;
  const n = typeof raw === "number" ? Math.round(raw) : SHADOW_SPEED.default;
  return Math.min(SHADOW_SPEED.max, Math.max(SHADOW_SPEED.min, n));
};

/** Which of the Shadow's closed cards it opens this turn: `speed` random ones. */
export const pickShadowCards = (
  closedIds: number[],
  speed: number,
  random: () => number = Math.random,
): number[] => {
  const pool = [...closedIds];
  const picked: number[] = [];
  while (picked.length < speed && pool.length) {
    picked.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
  }
  return picked;
};
