// Pure Codenames rules (no I/O, no path aliases).
// NOTE: TEAM_COLORS, WORDS_COUNTS and maxTeamsForWords are duplicated in the
// client package (client/src/utils/...); keep both copies in sync.

export const TEAM_COLORS = ["red", "blue", "green", "purple"] as const;
export type TeamColor = (typeof TEAM_COLORS)[number];

/** Card counts a room can be created with. */
export const WORDS_COUNTS = [20, 24, 28, 32, 36, 40] as const;

export type DealCard =
  | { kind: "team"; team: number }
  | { kind: "neutral" }
  | { kind: "assassin" };

const STARTER_CARDS: Record<number, number> = { 20: 8, 24: 9, 28: 10 };

export const maxTeamsForWords = (words: number): 2 | 3 | 4 => {
  if (words >= 36) return 4;
  if (words >= 28) return 3;
  return 2;
};

/** A team seats 1 leader + 5 agents. */
export const maxPlayersFor = (teams: number): number => 6 * teams;

export const assassinsFor = (teams: number): number => teams - 1;

export const dealCounts = (
  words: number,
  teams: number,
): { starter: number; other: number; neutral: number; assassins: number } => {
  const assassins = assassinsFor(teams);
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
  const neutral = words - starter - other * (teams - 1) - assassins;
  return { starter, other, neutral, assassins };
};

const shuffle = <T>(items: T[]): T[] => {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
};

export const buildDeal = (words: number, teams: number, starterIndex: number): DealCard[] => {
  const c = dealCounts(words, teams);
  const deal: DealCard[] = [];
  for (let t = 0; t < teams; t++) {
    const n = t === starterIndex ? c.starter : c.other;
    for (let i = 0; i < n; i++) deal.push({ kind: "team", team: t });
  }
  for (let i = 0; i < c.neutral; i++) deal.push({ kind: "neutral" });
  for (let i = 0; i < c.assassins; i++) deal.push({ kind: "assassin" });
  return shuffle(deal);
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
