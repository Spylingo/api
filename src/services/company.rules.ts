import type { GameState } from "./game.types";
import { gameKeyOf } from "./progress.hooks";
import { teamCards, wordKeyOf } from "./academy.report";

export const COMPANY_MAX_MEMBERS = 24;
export const COMPANIES_PER_OWNER = 3;
/** An agent appears in the ranking after this many games in the company. */
export const RANK_MIN_GAMES = 3;

export type Period = "w" | "m" | "y" | "all";

export const periodStart = (p: Period, now = new Date()): Date | null => {
  const day = 86400000;
  if (p === "w") return new Date(now.getTime() - 7 * day);
  if (p === "m") return new Date(now.getTime() - 30 * day);
  if (p === "y") return new Date(now.getTime() - 365 * day);
  return null;
};

export interface GameRow {
  game: { mode: string; teamsCount: number; agents: number; durationSec: number; winner: string | null; reason: string | null; traps: number; found: number; total: number; words: { w: string; f: 0 | 1 }[]; endedAt: Date };
  players: { userId: number; team: string; role: string; won: boolean; clueFound: number; clueCount: number; teamFound: number; teamTotal: number }[];
}

/** What a finished game leaves in the company tables (null when it does not count). */
export const companyGameRecord = (state: GameState, companyId: number, now = Date.now()) => {
  if (state.reason === "abandoned" || state.reason === "round") return null;
  const people = Object.values(state.players).filter((p) => p.team && p.role);
  if (!people.length) return null;
  const lang = state.settings.languageWords.id;
  const own = teamCards(state.cards as never);
  const started = Number(String(gameKeyOf(state)).split(":")[1]);
  const traps = state.cards.filter((c) => c.kind === "trap" || (c.kind as string) === "assassin").filter((c) => c.revealed).length;
  const final = !!state.winner && state.reason === "words";
  return {
    game: {
      companyId,
      gameKey: gameKeyOf(state),
      mode: state.settings.mode,
      teamsCount: state.teams.length,
      agents: people.filter((p) => p.role === "player").length,
      durationSec: Number.isFinite(started) ? Math.max(0, Math.round((now - started) / 1000)) : 0,
      winner: state.winner,
      reason: state.reason,
      traps,
      found: own.filter((c) => c.revealed).length,
      total: own.length,
      words: own.map((c) => ({ w: wordKeyOf(c as never, lang), f: (c.revealed ? 1 : 0) as 0 | 1 })).filter((w) => w.w),
    },
    players: people.map((p) => {
      const mine = state.cards.filter((c) => c.kind === p.team);
      const clues = state.clues.filter((c) => c.team === p.team && c.userId === p.id);
      return {
        userId: p.id,
        team: p.team as string,
        role: p.role as string,
        won: final && state.winner === p.team,
        clueFound: clues.reduce((n, c) => n + (c.guessed ?? 0), 0),
        clueCount: clues.reduce((n, c) => n + (c.count ?? 0), 0),
        teamFound: mine.filter((c) => c.revealed).length,
        teamTotal: mine.length,
      };
    }),
  };
};

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** Everything the statistics screen shows, from the games of the period. */
export const companyStats = (rows: GameRow[], names: Map<number, string>) => {
  const games = rows.length;
  const total = rows.reduce((n, r) => n + r.game.total, 0);
  const found = rows.reduce((n, r) => n + r.game.found, 0);
  const traps = rows.reduce((n, r) => n + r.game.traps, 0);
  const seconds = rows.reduce((n, r) => n + r.game.durationSec, 0);

  type Acc = { userId: number; games: number; wins: number; curFound: number; curCount: number; agtFound: number; agtTotal: number; curGames: number; agtGames: number };
  const byUser = new Map<number, Acc>();
  for (const r of rows) {
    for (const p of r.players) {
      const a = byUser.get(p.userId) ?? { userId: p.userId, games: 0, wins: 0, curFound: 0, curCount: 0, agtFound: 0, agtTotal: 0, curGames: 0, agtGames: 0 };
      a.games++;
      if (p.won) a.wins++;
      if (p.role === "leader") {
        a.curGames++;
        a.curFound += p.clueFound;
        a.curCount += p.clueCount;
      } else {
        a.agtGames++;
        a.agtFound += p.teamFound;
        a.agtTotal += p.teamTotal;
      }
      byUser.set(p.userId, a);
    }
  }
  const agents = [...byUser.values()]
    .filter((a) => a.games >= RANK_MIN_GAMES)
    .map((a) => ({
      userId: a.userId,
      username: names.get(a.userId) ?? "",
      games: a.games,
      wins: a.wins,
      leaderAccuracy: a.curGames ? pct(a.curFound, a.curCount) : null,
      agentAccuracy: a.agtGames ? pct(a.agtFound, a.agtTotal) : null,
    }));

  const pairMap = new Map<string, { leader: number; agent: number; games: number; wins: number }>();
  for (const r of rows) {
    for (const l of r.players.filter((p) => p.role === "leader")) {
      for (const a of r.players.filter((p) => p.role === "player" && p.team === l.team)) {
        const key = `${l.userId}:${a.userId}`;
        const x = pairMap.get(key) ?? { leader: l.userId, agent: a.userId, games: 0, wins: 0 };
        x.games++;
        if (l.won) x.wins++;
        pairMap.set(key, x);
      }
    }
  }
  const pairs = [...pairMap.values()]
    .filter((p) => p.games >= 2)
    .sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games)
    .slice(0, 5)
    .map((p) => ({ ...p, leaderName: names.get(p.leader) ?? "", agentName: names.get(p.agent) ?? "" }));

  const wordMap = new Map<string, { seen: number; found: number }>();
  for (const r of rows) for (const w of r.game.words) {
    const x = wordMap.get(w.w) ?? { seen: 0, found: 0 };
    x.seen++;
    x.found += w.f;
    wordMap.set(w.w, x);
  }
  const hardWords = [...wordMap.entries()]
    .filter(([, v]) => v.seen >= 2)
    .map(([word, v]) => ({ word, seen: v.seen, rate: pct(v.found, v.seen) }))
    .sort((a, b) => a.rate - b.rate || b.seen - a.seen)
    .slice(0, 10);

  return {
    games,
    avgMinutes: games ? Math.round(seconds / games / 60) : 0,
    found,
    foundPct: pct(found, total),
    traps,
    agents,
    pairs,
    hardWords,
  };
};
