/** Pure rules of the Agent progress (stage C1): ranks, XP, missions, achievements. */

export type RankId = "recruit" | "agent" | "special" | "resident";

export const RANKS: { id: RankId; from: number }[] = [
  { id: "recruit", from: 0 },
  { id: "agent", from: 500 },
  { id: "special", from: 2000 },
  { id: "resident", from: 6000 },
];

export const rankFor = (xp: number) => {
  let index = 0;
  RANKS.forEach((r, i) => {
    if (xp >= r.from) index = i;
  });
  const next = RANKS[index + 1] ?? null;
  return {
    id: RANKS[index].id,
    index,
    from: RANKS[index].from,
    next: next ? { id: next.id, from: next.from, left: next.from - xp } : null,
    pct: next
      ? Math.round(((xp - RANKS[index].from) / (next.from - RANKS[index].from)) * 100)
      : 100,
  };
};

/** Things that happen in a game and count towards XP, missions and achievements. */
export type ProgressEvent =
  | "game_played"
  | "game_won"
  | "word_guessed"
  | "bet_hit"
  | "intercept_hit"
  | "safe_opened"
  | "double_turned"
  | "last_second_guess"
  | "snipe4"
  | "clue_rhyme"
  | "win_one_word_clues"
  | "game_clean_leader"
  | "game_clean_agent"
  | "translator_played"
  | "translator_won"
  | "coop_won"
  | "tournament_won"
  | "solo_lvl3_won"
  | "full_squad"
  | "game_created"
  | "game_with_friend"
  | "game_with_newbie"
  | "review_day";

/** XP of an event (missions pay on their own). */
export const XP_BY_EVENT: Partial<Record<ProgressEvent, number>> = {
  game_won: 40,
  game_played: 15,
  word_guessed: 3,
  bet_hit: 10,
  intercept_hit: 8,
};
export const XP_DAILY_MISSION = 30;
export const XP_WEEKLY_MISSION = 120;

// ---- missions ---------------------------------------------------------------

export interface MissionDef {
  key: string;
  event: ProgressEvent;
  target: number;
  coins: number;
  weekly?: boolean;
}

export const DAILY_MISSIONS: MissionDef[] = [
  { key: "guess6", event: "word_guessed", target: 6, coins: 10 },
  { key: "translator", event: "translator_played", target: 1, coins: 10 },
  { key: "bet2", event: "bet_hit", target: 2, coins: 15 },
  { key: "win1", event: "game_won", target: 1, coins: 10 },
  { key: "intercept1", event: "intercept_hit", target: 1, coins: 10 },
  { key: "play2", event: "game_played", target: 2, coins: 10 },
  { key: "safe1", event: "safe_opened", target: 1, coins: 10 },
];

export const WEEKLY_MISSION: MissionDef = {
  key: "win5",
  event: "game_won",
  target: 5,
  coins: 50,
  weekly: true,
};

/** Day (`YYYY-MM-DD`) of `at` in the player's time zone; unknown zones fall back to UTC. */
export const dayKey = (at: Date, tz: string): string => {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
};

/** Monday (`YYYY-MM-DD`) of the week of `at` in the player's time zone. */
export const weekKey = (at: Date, tz: string): string => {
  const [y, m, d] = dayKey(at, tz).split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const back = (date.getUTCDay() + 6) % 7; // Monday = 0
  date.setUTCDate(date.getUTCDate() - back);
  return date.toISOString().slice(0, 10);
};

/** Seconds until 00:00 of the next day in the player's time zone. */
export const secondsToMidnight = (at: Date, tz: string): number => {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .format(at)
      .split(":")
      .map(Number);
    return 86400 - (parts[0] * 3600 + parts[1] * 60 + parts[2]);
  } catch {
    return 86400 - (at.getUTCHours() * 3600 + at.getUTCMinutes() * 60 + at.getUTCSeconds());
  }
};

const hash = (text: string): number => {
  let h = 2166136261;
  for (const ch of text) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

/** The same three missions for a player all day; different players get different mixes. */
export const pickDailyMissions = (userId: number, day: string, count = 3): MissionDef[] => {
  const pool = [...DAILY_MISSIONS];
  const picked: MissionDef[] = [];
  let seed = hash(`${userId}:${day}`);
  while (picked.length < count && pool.length) {
    const i = seed % pool.length;
    picked.push(pool.splice(i, 1)[0]);
    seed = hash(`${seed}:${picked.length}`);
  }
  return picked;
};

// ---- achievements ------------------------------------------------------------

export type Branch = "cur" | "agt" | "lng" | "cmp";

export interface AchievementDef {
  key: string;
  branch: Branch;
  target: number;
  /** counted from this event; `derived` ones are computed from other tables */
  event?: ProgressEvent;
  derived?: "languages" | "dictionary" | "level_b1" | "native" | "streak";
  rare?: boolean;
  /** no source of data yet: shown as closed */
  soon?: boolean;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { key: "sniper", branch: "cur", target: 1, event: "snipe4" },
  { key: "allin", branch: "cur", target: 5, event: "bet_hit", rare: true },
  { key: "oneword", branch: "cur", target: 3, event: "win_one_word_clues" },
  { key: "rhymer", branch: "cur", target: 10, event: "clue_rhyme" },
  { key: "notrap", branch: "cur", target: 20, event: "game_clean_leader" },
  { key: "cipher", branch: "cur", target: 1, event: "solo_lvl3_won", rare: true },
  { key: "interceptor", branch: "agt", target: 10, event: "intercept_hit" },
  { key: "safecracker", branch: "agt", target: 5, event: "safe_opened" },
  { key: "coldhead", branch: "agt", target: 50, event: "game_clean_agent" },
  { key: "luckyguess", branch: "agt", target: 1, event: "last_second_guess", rare: true },
  { key: "doubleplay", branch: "agt", target: 5, event: "double_turned" },
  { key: "hundred", branch: "agt", target: 100, event: "word_guessed" },
  { key: "polyglot", branch: "lng", target: 5, derived: "languages" },
  { key: "translator", branch: "lng", target: 10, event: "translator_won" },
  { key: "dictionary", branch: "lng", target: 200, derived: "dictionary" },
  { key: "streak7", branch: "lng", target: 7, derived: "streak" },
  { key: "levelb1", branch: "lng", target: 1, derived: "level_b1" },
  { key: "native", branch: "lng", target: 500, derived: "native", rare: true },
  { key: "soul", branch: "cmp", target: 20, event: "game_with_friend" },
  { key: "fullsquad", branch: "cmp", target: 1, event: "full_squad" },
  { key: "organizer", branch: "cmp", target: 10, event: "game_created" },
  { key: "tournament", branch: "cmp", target: 1, event: "tournament_won", rare: true },
  { key: "newbies", branch: "cmp", target: 5, event: "game_with_newbie" },
  { key: "coop", branch: "cmp", target: 5, event: "coop_won" },
];

// ---- languages ------------------------------------------------------------------

/** Rough level from how many words in a language were guessed. */
export const LANGUAGE_LEVELS: [string, number][] = [
  ["A1", 0],
  ["A2", 50],
  ["B1", 150],
  ["B2", 400],
  ["C1", 1000],
];

export const levelFor = (guessed: number): string => {
  let level = LANGUAGE_LEVELS[0][0];
  for (const [name, from] of LANGUAGE_LEVELS) if (guessed >= from) level = name;
  return level;
};

export const levelAtLeast = (guessed: number, level: string): boolean =>
  guessed >= (LANGUAGE_LEVELS.find(([n]) => n === level)?.[1] ?? Infinity);

/** Spaced repetition (Leitner): days until the next review for each box. */
export const REVIEW_INTERVAL_DAYS = [1, 2, 4, 8, 16, 32];
/** A session is about two minutes: this many words. */
export const REVIEW_SESSION_SIZE = 12;

/** The box and due date after an answer: known goes one box up, forgotten goes back to the start. */
export const nextReview = (box: number, known: boolean, now: Date): { box: number; dueAt: Date } => {
  const next = known ? Math.min(box + 1, REVIEW_INTERVAL_DAYS.length - 1) : 0;
  // a forgotten word returns in the same day's next session
  const days = known ? REVIEW_INTERVAL_DAYS[next] : 0;
  return { box: next, dueAt: new Date(now.getTime() + days * 86_400_000) };
};

/** The current run of consecutive days with a review: it may end today or yesterday. `days` are `dayKey`s. */
export const streakDays = (days: string[], today: string): number => {
  const set = new Set(days);
  const step = (key: string, by: number) => {
    const d = new Date(`${key}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + by);
    return d.toISOString().slice(0, 10);
  };
  let cursor = set.has(today) ? today : step(today, -1);
  let run = 0;
  while (set.has(cursor)) {
    run += 1;
    cursor = step(cursor, -1);
  }
  return run;
};
