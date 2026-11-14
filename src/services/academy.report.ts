/** Pure parts of the Academy reports: what a finished lesson game gives, and the CSV export. */

export interface LessonCard {
  kind: string;
  revealed: boolean;
  texts: { l: number; t: string }[];
}

const TEAM_KINDS = new Set(["red", "blue", "green", "purple"]);

/** Cards that belong to a squad (not Witness / Trap / Double): the words a squad had to find. */
export const teamCards = (cards: LessonCard[]) => cards.filter((c) => TEAM_KINDS.has(c.kind));

/** Stable key of a word for the class statistics: the word in the room's language, lower-cased. */
export const wordKeyOf = (card: LessonCard, languageId: number): string =>
  (card.texts.find((t) => t.l === languageId)?.t ?? card.texts[0]?.t ?? "").toLowerCase().slice(0, 120);

/** Guessed / missed words of one squad, for a student of that squad. */
export const squadResult = (cards: LessonCard[], team: string) => {
  const own = cards.filter((c) => c.kind === team);
  return { guessed: own.filter((c) => c.revealed).length, missed: own.filter((c) => !c.revealed).length };
};

export const accuracy = (guessed: number, missed: number): number =>
  guessed + missed ? Math.round((guessed / (guessed + missed)) * 100) : 0;

export interface WordResult {
  word: string;
  translation: string;
  guessed: number;
  missed: number;
  accuracy: number;
}

/** Words the class struggles with: at least 2 attempts, weakest first. */
export const hardWords = (words: WordResult[], limit = 8): WordResult[] =>
  words
    .filter((w) => w.guessed + w.missed >= 2 && w.accuracy < 60)
    .sort((a, b) => a.accuracy - b.accuracy || b.missed - a.missed)
    .slice(0, limit);

/** Words the class has mastered: over 85% with at least 3 attempts. */
export const masteredWords = (words: WordResult[], limit = 8): WordResult[] =>
  words
    .filter((w) => w.guessed + w.missed >= 3 && w.accuracy > 85)
    .sort((a, b) => b.accuracy - a.accuracy || b.guessed - a.guessed)
    .slice(0, limit);

/** A CSV cell: quoted when needed, and never starts with a formula character (spreadsheet injection). */
export const csvCell = (value: unknown): string => {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const toCsv = (rows: unknown[][]): string => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
