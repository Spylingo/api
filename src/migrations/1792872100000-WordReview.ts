import { MigrationInterface, QueryRunner } from "typeorm";

/** "Repeat · 2 min": spaced repetition state on the dictionary words. */
export class WordReview1792872100000 implements MigrationInterface {
  name = "WordReview1792872100000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user_word_entity" ADD "box" integer NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "user_word_entity" ADD "dueAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`);
    await q.query(`CREATE INDEX "IDX_user_word_due" ON "user_word_entity" ("userId", "dueAt")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "IDX_user_word_due"`);
    await q.query(`ALTER TABLE "user_word_entity" DROP COLUMN "dueAt"`);
    await q.query(`ALTER TABLE "user_word_entity" DROP COLUMN "box"`);
  }
}
