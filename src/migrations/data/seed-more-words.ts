import birds from "./words/birds";
import body from "./words/body";
import clothing from "./words/clothing";
import colors from "./words/colors";
import countries from "./words/countries";
import fantasy from "./words/fantasy";
import feelings from "./words/feelings";
import hobbies from "./words/hobbies";
import holidays from "./words/holidays";
import home from "./words/home";
import insects from "./words/insects";
import kitchen from "./words/kitchen";
import music from "./words/music";
import nature from "./words/nature";
import places from "./words/places";
import produce from "./words/produce";
import professions from "./words/professions";
import school from "./words/school";
import space from "./words/space";
import sport from "./words/sport";
import technology from "./words/technology";
import tools from "./words/tools";
import transport from "./words/transport";

// Column order of every row in ./words/*: one text per language.
export const WORD_LANGS = [
  "uk", "en", "de", "fr", "es", "pt", "it", "pl", "nl", "sv", "nb", "tr", "ja", "ko", "zh",
] as const;

export type WordRow = Record<(typeof WORD_LANGS)[number], string>;

const parseRow = (line: string): WordRow => {
  const parts = line.split("|");
  if (parts.length !== WORD_LANGS.length) {
    throw new Error(`Bad seed row (${parts.length} fields): ${line}`);
  }
  return Object.fromEntries(WORD_LANGS.map((lang, i) => [lang, parts[i].trim()])) as WordRow;
};

const parseCategory = (raw: string) => {
  const [name, ...words] = raw.trim().split("\n").map(parseRow);
  return { name, words };
};

export const MORE_CATEGORIES = [birds, body, clothing, colors, countries, fantasy, feelings, hobbies, holidays, home, insects, kitchen, music, nature, places, produce, professions, school, space, sport, technology, tools, transport].map(parseCategory);
