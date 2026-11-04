import { errorMessageValidation as m } from "@utils/constance/errors";

import { de } from "./errorTranslations/de";
import { es } from "./errorTranslations/es";
import { fr } from "./errorTranslations/fr";
import { it } from "./errorTranslations/it";
import { ja } from "./errorTranslations/ja";
import { ko } from "./errorTranslations/ko";
import { nb } from "./errorTranslations/nb";
import { nl } from "./errorTranslations/nl";
import { pl } from "./errorTranslations/pl";
import { pt } from "./errorTranslations/pt";
import { sv } from "./errorTranslations/sv";
import { tr } from "./errorTranslations/tr";
import { uk } from "./errorTranslations/uk";
import { zh } from "./errorTranslations/zh";
import type {
  ErrorDictionary,
  SentenceKey,
  TemplateKey,
} from "./errorTranslations/types";

const DICTIONARIES = { uk, de, fr, es, pt, it, pl, nl, sv, nb, tr, ja, ko, zh };

export type ErrorLang = "en" | keyof typeof DICTIONARIES;

/** Browser language codes that differ from the dictionary code. */
const ALIASES: Record<string, ErrorLang> = { no: "nb", nn: "nb" };

/** Picks the UI language from the `Accept-Language` header; English by default. */
export const resolveErrorLang = (header?: string | string[]): ErrorLang => {
  const value = Array.isArray(header) ? header[0] : header;
  for (const part of (value ?? "").split(",")) {
    const tag = part.split(";")[0].trim().slice(0, 2).toLowerCase();
    const code = ALIASES[tag] ?? tag;
    if (code in DICTIONARIES) return code as ErrorLang;
  }
  return "en";
};

// Fixed sentences from errors.ts and the guards, by English text.
const SENTENCES: Record<string, SentenceKey> = {
  [m.wrong]: "wrong",
  [m.invalidCredentials]: "invalidCredentials",
  [m.currentPasswordRequired]: "currentPasswordRequired",
  [m.passwordUser]: "passwordUser",
  [m.usernameUser]: "usernameUser",
  [m.oldPasswordUser]: "oldPasswordUser",
  [m.passwordRoom]: "passwordRoom",
  [m.imageUserSize]: "imageUserSize",
  [m.imageUserType]: "imageUserType",
  [m.arrayDifferent]: "arrayDifferent",
  "Your session has expired. Please sign in again": "sessionExpired",
  "You do not have permission to do this": "noPermission",
  "Internal server error": "internal",
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const fill = (template: string, ...values: string[]) =>
  template.replace(/\{(\d)\}/g, (_, i) => values[+i] ?? "");

// Templates from errors.ts (English patterns), kept in the same order as the
// functions there; the target-language sentence comes from the dictionary.
const TEMPLATES: Array<
  [RegExp, TemplateKey, (d: ErrorDictionary, ...g: string[]) => string[]]
> = [
  [/^(.+) is required$/, "required", (d, v) => [word(d, v)]],
  [/^(.+) must be at most (\d+) characters$/, "maxLength", (d, v, n) => [word(d, v), n]],
  [/^(.+) must be at least (\d+) characters$/, "minLength", (d, v, n) => [word(d, v), n]],
  [/^(.+) must contain only numbers$/, "onlyNumbers", (d, v) => [word(d, v)]],
  [/^(.+) must contain only (.+)$/, "onlyChars", (d, v, c) => [word(d, v), c]],
  [/^(.+) is missing required fields$/, "missingFields", (d, v) => [word(d, v)]],
  [/^(.+) must be (.+)$/, "mustBe", (d, v, t) => [word(d, v), d.types[t.toLowerCase()] ?? t]],
  [/^This (.+) already exists$/, "exists", (d, v) => [word(d, v)]],
  [/^The (.+) was not found$/, "notFound", (d, v) => [word(d, v)]],
  [/^The (.+) is incorrect$/, "incorrect", (d, v) => [word(d, v)]],
  [/^This item is in use by (.+) and cannot be removed$/, "inUse", (d, t) => [word(d, t)]],
  [/^The (.+) must be empty$/, "mustBeEmpty", (d, v) => [word(d, v)]],
  [/^The (.+) is blocked$/, "blocked", (d, v) => [word(d, v)]],
  // old literals still used by a couple of DTOs
  [/^typeStatus can`t be empty$/, "typeStatusRequired", () => []],
  [/^typeStatus must be number$/, "typeStatusNumber", () => []],
  [/^Id is require field$/, "idRequired", () => []],
  [/^Id must be number$/, "idNumber", () => []],
];

/** Words that fill the `{0}` slots; unknown words are left as they are. */
const word = (d: ErrorDictionary, w: string) =>
  d.words[w.trim().toLowerCase()] ?? w;

const translateOne = (message: string, d: ErrorDictionary): string => {
  const fixed = SENTENCES[message];
  if (fixed) return d.sentences[fixed];
  for (const [re, key, values] of TEMPLATES) {
    const match = message.match(re);
    if (match) {
      const text = fill(d.templates[key], ...values(d, ...match.slice(1)));
      return key === "exists" || key === "notFound" ? cap(text) : text;
    }
  }
  return message;
};

/** Translates a server error message; unknown messages stay as they are. */
export const translateError = (message: string, lang: ErrorLang): string => {
  if (lang === "en" || typeof message !== "string") return message;
  const dictionary = DICTIONARIES[lang];
  const fixed = SENTENCES[message];
  if (fixed) return dictionary.sentences[fixed];
  // validation errors arrive joined with ". "
  return message
    .split(". ")
    .map((part) => translateOne(part, dictionary))
    .join(". ");
};
