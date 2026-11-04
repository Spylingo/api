import { MigrationInterface, QueryRunner } from "typeorm";

import { categories } from "./1792870200000-SeedReferenceData";
import { WORD_TRANSLATIONS } from "./data/seed-words-translations";

const LANGUAGES: [string, string][] = [
  ["Deutsch", "de"],
  ["Français", "fr"],
  ["Español", "es"],
  ["Português", "pt"],
  ["Italiano", "it"],
  ["Polski", "pl"],
  ["Nederlands", "nl"],
  ["Svenska", "sv"],
  ["Norsk", "nb"],
  ["Türkçe", "tr"],
  ["日本語", "ja"],
  ["한국어", "ko"],
  ["中文", "zh"],
];

export class AddInterfaceLanguages1792870400000 implements MigrationInterface {
  name = "AddInterfaceLanguages1792870400000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [language, lang] of LANGUAGES) {
      await queryRunner.query(
        `INSERT INTO "language_entity" ("language", "show", "lang")
         SELECT $1::text, true, $2::text WHERE NOT EXISTS (SELECT 1 FROM "language_entity" WHERE "lang" = $2::text)`,
        [language, lang],
      );
    }

    // the seeded game words (matched by their English text) in every new language
    const [en] = await queryRunner.query(
      `SELECT id FROM "language_entity" WHERE "lang" = 'en'`,
    );
    const wordIdByEnglish = async (text: string, isCategory: boolean) => {
      const [row] = await queryRunner.query(
        `SELECT w.id FROM "words_entity" w
           JOIN "words_language_entity" wl ON wl."word" = w.id
          WHERE wl."language" = $1 AND wl."text" = $2 AND w."lang" = $3`,
        [en.id, text, isCategory],
      );
      return row?.id as number | undefined;
    };
    const addText = async (lang: string, wordId: number, text: string) => {
      const [language] = await queryRunner.query(
        `SELECT id FROM "language_entity" WHERE "lang" = $1`,
        [lang],
      );
      await queryRunner.query(
        `INSERT INTO "words_language_entity" ("language", "word", "text")
         SELECT $1::int, $2::int, $3::text WHERE NOT EXISTS (
           SELECT 1 FROM "words_language_entity" WHERE "language" = $1::int AND "word" = $2::int)`,
        [language.id, wordId, text],
      );
    };

    for (const [lang, translated] of Object.entries(WORD_TRANSLATIONS)) {
      for (const [index, category] of categories.entries()) {
        const target = translated[index];
        const categoryId = await wordIdByEnglish(category.name[1], true);
        if (categoryId) await addText(lang, categoryId, target.category);
        for (const [i, pair] of category.words.entries()) {
          const wordId = await wordIdByEnglish(pair[1], false);
          if (wordId) await addText(lang, wordId, target.words[i]);
        }
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [, lang] of LANGUAGES) {
      await queryRunner.query(
        `DELETE FROM "words_language_entity" WHERE "language" IN (SELECT id FROM "language_entity" WHERE "lang" = $1)`,
        [lang],
      );
      await queryRunner.query(
        `DELETE FROM "language_entity" WHERE "lang" = $1`,
        [lang],
      );
    }
  }
}
