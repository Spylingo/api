import { MigrationInterface, QueryRunner } from "typeorm";

import { MORE_CATEGORIES, WORD_LANGS } from "./data/seed-more-words";

export class SeedMoreWords1792870800000 implements MigrationInterface {
  name = "SeedMoreWords1792870800000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Some seeded texts (multi-word phrases in other languages) are longer than
    // the 30 characters the first schema allowed; without this a fresh database
    // fails here. Widening an already wide column is harmless.
    await queryRunner.query(
      `ALTER TABLE "words_language_entity" ALTER COLUMN "text" TYPE character varying(255)`,
    );
    const languages: { id: number; lang: string }[] = await queryRunner.query(
      `SELECT id, lang FROM "language_entity" WHERE "lang" = ANY($1)`,
      [WORD_LANGS],
    );
    const languageId = new Map(languages.map(({ id, lang }) => [lang, id]));
    for (const lang of WORD_LANGS) {
      if (!languageId.has(lang)) throw new Error(`Language "${lang}" is not seeded`);
    }
    const en = languageId.get("en")!;

    // English texts that already exist, so re-seeding never duplicates a word.
    const existing = async (isCategory: boolean) =>
      new Set<string>(
        (
          await queryRunner.query(
            `SELECT lower(wl."text") AS text FROM "words_language_entity" wl
               JOIN "words_entity" w ON w.id = wl."word"
              WHERE wl."language" = $1 AND w."lang" = $2`,
            [en, isCategory],
          )
        ).map((row: { text: string }) => row.text),
      );
    const knownWords = await existing(false);
    const knownCategories = await existing(true);

    const insertWord = async (isCategory: boolean, row: Record<string, string>) => {
      const [{ id }] = await queryRunner.query(
        `INSERT INTO "words_entity" ("lang") VALUES ($1) RETURNING id`,
        [isCategory],
      );
      const values = WORD_LANGS.flatMap((lang) => [languageId.get(lang), id, row[lang]]);
      const placeholders = WORD_LANGS.map((_, i) => `($${i * 3 + 1}, $${i * 3 + 2}, $${i * 3 + 3})`).join(", ");
      await queryRunner.query(
        `INSERT INTO "words_language_entity" ("language", "word", "text") VALUES ${placeholders}`,
        values,
      );
      return id as number;
    };

    for (const category of MORE_CATEGORIES) {
      if (knownCategories.has(category.name.en.toLowerCase())) continue;
      const categoryWordId = await insertWord(true, category.name);
      const [{ id: categoryId }] = await queryRunner.query(
        `INSERT INTO "category_word_entity" ("word") VALUES ($1) RETURNING id`,
        [categoryWordId],
      );
      for (const row of category.words) {
        const key = row.en.toLowerCase();
        if (knownWords.has(key)) continue;
        knownWords.add(key);
        const wordId = await insertWord(false, row);
        await queryRunner.query(
          `INSERT INTO "category_list_words_entity" ("category", "word") VALUES ($1, $2)`,
          [categoryId, wordId],
        );
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const englishTexts = MORE_CATEGORIES.flatMap(({ name, words }) => [name, ...words]).map((row) => row.en);
    await queryRunner.query(
      `DELETE FROM "category_list_words_entity" WHERE "word" IN (${this.wordIds()})`,
      [englishTexts],
    );
    await queryRunner.query(
      `DELETE FROM "category_word_entity" WHERE "word" IN (${this.wordIds()})`,
      [englishTexts],
    );
    await queryRunner.query(`DELETE FROM "words_entity" WHERE id IN (${this.wordIds()})`, [englishTexts]);
  }

  private wordIds() {
    return `SELECT wl."word" FROM "words_language_entity" wl
              JOIN "language_entity" l ON l.id = wl."language" AND l."lang" = 'en'
             WHERE wl."text" = ANY($1)`;
  }
}
