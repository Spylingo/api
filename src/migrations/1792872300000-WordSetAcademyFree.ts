import { MigrationInterface, QueryRunner } from "typeorm";

/** A ready pack can be flagged as free for Academy teachers (they copy it into their own lists). */
export class WordSetAcademyFree1792872300000 implements MigrationInterface {
  name = "WordSetAcademyFree1792872300000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "word_set_entity" ADD COLUMN IF NOT EXISTS "academyFree" boolean NOT NULL DEFAULT false`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "word_set_entity" DROP COLUMN IF EXISTS "academyFree"`);
  }
}
