import { MigrationInterface, QueryRunner } from "typeorm";

import { WORD_LANGS } from "./data/seed-more-words";

const ALL_CATEGORIES: Record<(typeof WORD_LANGS)[number], string> = {
  uk: "Усі категорії",
  en: "All categories",
  de: "Alle Kategorien",
  fr: "Toutes les catégories",
  es: "Todas las categorías",
  pt: "Todas as categorias",
  it: "Tutte le categorie",
  pl: "Wszystkie kategorie",
  nl: "Alle categorieën",
  sv: "Alla kategorier",
  nb: "Alle kategorier",
  tr: "Tüm kategoriler",
  ja: "すべてのカテゴリ",
  ko: "모든 카테고리",
  zh: "所有类别",
};

export class AllCategories1792870900000 implements MigrationInterface {
  name = "AllCategories1792870900000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "category_word_entity" ADD "isAll" boolean NOT NULL DEFAULT false`,
    );

    const languages: { id: number; lang: string }[] = await queryRunner.query(
      `SELECT id, lang FROM "language_entity" WHERE "lang" = ANY($1)`,
      [WORD_LANGS],
    );
    const languageId = new Map(languages.map(({ id, lang }) => [lang, id]));
    for (const lang of WORD_LANGS) {
      if (!languageId.has(lang)) throw new Error(`Language "${lang}" is not seeded`);
    }

    const [{ id: wordId }] = await queryRunner.query(
      `INSERT INTO "words_entity" ("lang") VALUES (true) RETURNING id`,
    );
    const values = WORD_LANGS.flatMap((lang) => [languageId.get(lang), wordId, ALL_CATEGORIES[lang]]);
    const placeholders = WORD_LANGS.map((_, i) => `($${i * 3 + 1}, $${i * 3 + 2}, $${i * 3 + 3})`).join(", ");
    await queryRunner.query(
      `INSERT INTO "words_language_entity" ("language", "word", "text") VALUES ${placeholders}`,
      values,
    );
    await queryRunner.query(
      `INSERT INTO "category_word_entity" ("word", "isAll") VALUES ($1, true)`,
      [wordId],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const rows: { word: number }[] = await queryRunner.query(
      `SELECT "word" FROM "category_word_entity" WHERE "isAll" = true`,
    );
    const ids = rows.map((r) => r.word);
    await queryRunner.query(`DELETE FROM "category_word_entity" WHERE "isAll" = true`);
    if (ids.length) {
      await queryRunner.query(`DELETE FROM "words_language_entity" WHERE "word" = ANY($1)`, [ids]);
      await queryRunner.query(`DELETE FROM "words_entity" WHERE id = ANY($1)`, [ids]);
    }
    await queryRunner.query(`ALTER TABLE "category_word_entity" DROP COLUMN "isAll"`);
  }
}
