import { MigrationInterface, QueryRunner } from "typeorm";

/** Stage C4: custom word sets, word packs for sale, one-time entitlements. */
export class WordSets1792872000000 implements MigrationInterface {
  name = "WordSets1792872000000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "word_set_entity" ("id" SERIAL NOT NULL, "kind" character varying(10) NOT NULL,
      "ownerId" integer, "name" character varying(80) NOT NULL, "level" character varying(4),
      "language" character varying(8) NOT NULL, "translation" character varying(8) NOT NULL,
      "words" jsonb NOT NULL, "priceUsdCents" integer, "active" boolean NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "PK_word_set" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_word_set_owner" ON "word_set_entity" ("ownerId")`);
    await q.query(`CREATE TABLE "user_word_pack_entity" ("id" SERIAL NOT NULL, "userId" integer NOT NULL, "setId" integer NOT NULL,
      "acquiredAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_user_word_pack" UNIQUE ("userId", "setId"), CONSTRAINT "PK_user_word_pack" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_user_word_pack_user" ON "user_word_pack_entity" ("userId")`);
    await q.query(`CREATE TABLE "entitlement_entity" ("id" SERIAL NOT NULL, "userId" integer NOT NULL, "key" character varying(30) NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_entitlement" UNIQUE ("userId", "key"), CONSTRAINT "PK_entitlement" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_entitlement_user" ON "entitlement_entity" ("userId")`);
    await q.query(`ALTER TABLE "category_word_entity" ADD "wordSetId" integer`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "category_word_entity" DROP COLUMN "wordSetId"`);
    await q.query(`DROP TABLE "entitlement_entity"`);
    await q.query(`DROP TABLE "user_word_pack_entity"`);
    await q.query(`DROP TABLE "word_set_entity"`);
  }
}
