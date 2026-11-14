import { randomInt } from "crypto";

/** Pure rules of the Academy (stage C2): plans, class codes, rosters, PINs, word lists. */

/** A uniform number in [0, 1) from the OS CSPRNG; class codes and PINs are secrets, so never `Math.random`. */
const secureRandom = (): number => randomInt(0, 2 ** 47) / 2 ** 47;

export type AcademyPlan = "free" | "academy" | "school";

/** Free: 1 class × 30 students × 3 word lists. Paid plans have no limits (HANDOFF §15.1). */
export const PLAN_LIMITS: Record<AcademyPlan, { classes: number; students: number; lists: number; missions: boolean }> = {
  free: { classes: 1, students: 30, lists: 3, missions: false },
  academy: { classes: Infinity, students: Infinity, lists: Infinity, missions: true },
  school: { classes: Infinity, students: Infinity, lists: Infinity, missions: true },
};

export const MAX_PIN_FAILS = 5;
export const MIN_LIST_WORDS = 25;
export const MAX_LIST_WORDS = 500;
export const MAX_STUDENTS_PER_ADD = 100;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0, 1

/** 6 characters, shown as `4KQ-72M`. */
export const generateClassCode = (random: () => number = secureRandom): string =>
  Array.from({ length: 6 }, () => CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)]).join("");

export const normalizeClassCode = (input: string): string =>
  String(input ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);

export const formatClassCode = (code: string): string => `${code.slice(0, 3)}-${code.slice(3)}`;

export const generatePin = (random: () => number = secureRandom): string =>
  String(Math.floor(random() * 10000)).padStart(4, "0");

export const isPin = (value: unknown): value is string => /^\d{4}$/.test(String(value));

/**
 * A roster line becomes "First name + first letter of the surname": minimal data by design.
 * `Олена Петрівна Коваль` → `Олена К.` is not guessable, so the LAST word is the surname.
 */
export const normalizeStudentName = (line: string): string | null => {
  const words = line
    .replace(/[,;\t]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return null;
  const first = words[0].slice(0, 30);
  if (words.length === 1) return first;
  const surname = words[words.length - 1].replace(/\./g, "");
  return `${first} ${surname[0].toUpperCase()}.`;
};

/** Pasted list or CSV of names: one student per line, duplicates get a number, empties are dropped. */
export const parseRoster = (text: string): string[] => {
  const seen = new Map<string, number>();
  const out: string[] = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const name = normalizeStudentName(raw.split(/[,;\t]/).length > 2 ? raw.split(/[,;\t]/).slice(0, 2).join(" ") : raw);
    if (!name) continue;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    out.push(n === 1 ? name : `${name} ${n}`);
  }
  return out;
};

export interface WordRow {
  w: string;
  t: string;
  topic?: string;
}

export interface WordIssue {
  row: number;
  problem: "duplicate" | "no_translation" | "empty_word";
}

/** `harbour,гавань,місто` per line; the third column (topic) is optional. A header line is skipped. */
export const parseWordCsv = (text: string): WordRow[] => {
  const rows: WordRow[] = [];
  const lines = String(text ?? "").split(/\r?\n/).filter((l) => l.trim());
  lines.forEach((line, i) => {
    const cells = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ""));
    if (i === 0 && /^(word|слово|wort|mot)$/i.test(cells[0])) return;
    rows.push({ w: cells[0] ?? "", t: cells[1] ?? "", ...(cells[2] ? { topic: cells[2] } : {}) });
  });
  return rows;
};

/** Problems that block saving a list: repeats, empty translations, empty words. */
export const wordListIssues = (words: WordRow[]): WordIssue[] => {
  const issues: WordIssue[] = [];
  const seen = new Set<string>();
  words.forEach((row, i) => {
    const key = row.w.trim().toLowerCase();
    if (!key) issues.push({ row: i + 1, problem: "empty_word" });
    else if (seen.has(key)) issues.push({ row: i + 1, problem: "duplicate" });
    seen.add(key);
    if (key && !row.t.trim()) issues.push({ row: i + 1, problem: "no_translation" });
  });
  return issues;
};

const ADJECTIVES: Record<string, string[]> = {
  uk: ["Сміливий", "Тихий", "Швидкий", "Хитрий", "Хоробрий", "Мудрий", "Зірковий", "Сонячний"],
  en: ["Brave", "Quiet", "Swift", "Sly", "Bold", "Wise", "Starry", "Sunny"],
};
const ANIMALS: Record<string, string[]> = {
  uk: ["Їжак", "Бобер", "Лис", "Борсук", "Сокіл", "Видра", "Кіт", "Вовк"],
  en: ["Hedgehog", "Beaver", "Fox", "Badger", "Falcon", "Otter", "Cat", "Wolf"],
};

/** Call-sign options for a student; `lang` is `uk` or anything else (English). */
export const nickOptions = (lang: string, count = 3, random: () => number = secureRandom): string[] => {
  const l = lang === "uk" ? "uk" : "en";
  const out = new Set<string>();
  while (out.size < count) {
    const a = ADJECTIVES[l][Math.floor(random() * ADJECTIVES[l].length)];
    const n = ANIMALS[l][Math.floor(random() * ANIMALS[l].length)];
    out.add(`${a} ${n}`);
  }
  return [...out];
};

export const ADJECTIVES_ALL: string[] = Object.values(ADJECTIVES).flat();
export const ANIMALS_ALL: string[] = Object.values(ANIMALS).flat();
