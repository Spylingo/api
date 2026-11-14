import type { GameState, TeamColor } from "./game.types";
import type { ProgressEvent } from "./progress.rules";

export interface ProgressRecord {
  userId: number;
  event: ProgressEvent;
  eventKey: string;
  languageId?: number;
}

export const gameKeyOf = (state: GameState): string => state.gameKey ?? state.code;

const seated = (state: GameState) => Object.values(state.players).filter((p) => p.team);

/** The humans of a squad that took part (the Shadow has none). */
const members = (state: GameState, team: TeamColor) =>
  Object.values(state.players).filter((p) => p.team === team);

/**
 * What a finished game gives to each player. Called once from `endGame`; the keys
 * contain the game key, so a replayed call changes nothing.
 */
export const gameEndRecords = (state: GameState): ProgressRecord[] => {
  const key = gameKeyOf(state);
  const out: ProgressRecord[] = [];
  const { winner, reason } = state;
  const mode = state.settings.mode;
  const final = !!winner && reason !== "round";
  // an operation that fell apart is not a played game
  const played = reason !== "abandoned";
  const people = seated(state);

  for (const p of people) {
    const team = p.team as TeamColor;
    const rec = (event: ProgressRecord["event"]) =>
      out.push({ userId: p.id, event, eventKey: `${key}:${event}` });

    if (played && reason !== "round") rec("game_played");
    if (mode === "translator" && played && reason !== "round") rec("translator_played");

    const mine = state.clues.filter((c) => c.team === team);
    const trapped = mine.some((c) => c.trapped);
    const won = final && winner === team && reason === "words";

    if (won) {
      rec("game_won");
      if (mode === "translator") rec("translator_won");
      if (mode === "tournament") rec("tournament_won");
      if (mode === "solo" && Number(state.settings.modeParams?.speed) === 3) rec("solo_lvl3_won");
      if (p.role === "leader" && mine.length && mine.every((c) => c.count === 1)) {
        rec("win_one_word_clues");
      }
    }
    // Co-op is won by finding the words in time, which ends with `words` too
    if (won && mode === "coop") rec("coop_won");

    if (played && reason !== "round" && !trapped) {
      rec(p.role === "leader" ? "game_clean_leader" : "game_clean_agent");
    }
  }

  if (played && reason !== "round" && people.length >= 12) {
    for (const p of people) {
      out.push({ userId: p.id, event: "full_squad", eventKey: `${key}:full_squad` });
    }
  }
  return out;
};

/** Own words of each squad that nobody opened, for the Agent coach / language table. */
export const missedWords = (state: GameState, team: TeamColor) => {
  const lang = state.settings.languageWords.id;
  return state.cards
    .filter((c) => c.kind === team && !c.revealed)
    .map((c) => {
      const text = c.texts.find((t) => t.l === lang)?.t ?? c.texts[0]?.t ?? "";
      return { key: text.toLowerCase().slice(0, 120), texts: c.texts };
    })
    .filter((w) => w.key);
};

export const guessersOf = (state: GameState, team: TeamColor) =>
  members(state, team).filter((p) => p.role === "player");

/**
 * "Welcome, newbies": a player above the Recruit rank who sat in a finished game with a Recruit.
 * The key holds the newcomer, so each new agent counts once however many games they play together.
 */
export const newbieRecords = (state: GameState): ProgressRecord[] => {
  if (state.reason === "abandoned" || state.reason === "round") return [];
  const people = seated(state);
  const out: ProgressRecord[] = [];
  for (const p of people) {
    if (!p.badges || p.badges.rank === "recruit") continue;
    for (const other of people) {
      if (other.id !== p.id && other.badges?.rank === "recruit") {
        out.push({ userId: p.id, event: "game_with_newbie", eventKey: `newbie:${other.id}` });
      }
    }
  }
  return out;
};
