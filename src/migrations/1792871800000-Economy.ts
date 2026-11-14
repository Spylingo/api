import { MigrationInterface, QueryRunner } from "typeorm";

/** Stage C3b: Seals economy (wallet, ledger), shop catalog, inventory, purchases, payments. */
export class Economy1792871800000 implements MigrationInterface {
  name = "Economy1792871800000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "wallet_entity" ("userId" integer NOT NULL, "balance" integer NOT NULL DEFAULT 0,
      CONSTRAINT "PK_wallet" PRIMARY KEY ("userId"),
      CONSTRAINT "CK_wallet_balance" CHECK ("balance" >= 0))`);
    await q.query(`CREATE TABLE "ledger_entity" ("id" SERIAL NOT NULL, "userId" integer NOT NULL, "delta" integer NOT NULL,
      "balanceAfter" integer NOT NULL, "reason" character varying(20) NOT NULL, "refKey" character varying(120) NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_ledger_ref" UNIQUE ("refKey"), CONSTRAINT "PK_ledger" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_ledger_user" ON "ledger_entity" ("userId")`);
    await q.query(`CREATE TABLE "item_entity" ("id" SERIAL NOT NULL, "sku" character varying(60) NOT NULL,
      "slot" character varying(10) NOT NULL, "name" character varying(80) NOT NULL, "priceSeals" integer NOT NULL,
      "active" boolean NOT NULL DEFAULT true, "sort" integer NOT NULL DEFAULT 0, "meta" jsonb NOT NULL DEFAULT '{}',
      CONSTRAINT "UQ_item_sku" UNIQUE ("sku"), CONSTRAINT "PK_item" PRIMARY KEY ("id"))`);
    await q.query(`CREATE TABLE "user_item_entity" ("id" SERIAL NOT NULL, "userId" integer NOT NULL, "itemId" integer NOT NULL,
      "acquiredAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_user_item" UNIQUE ("userId", "itemId"), CONSTRAINT "PK_user_item" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_user_item_user" ON "user_item_entity" ("userId")`);
    await q.query(`CREATE TABLE "equipped_slot_entity" ("id" SERIAL NOT NULL, "userId" integer NOT NULL,
      "slot" character varying(10) NOT NULL, "itemId" integer NOT NULL,
      CONSTRAINT "UQ_equipped_slot" UNIQUE ("userId", "slot"), CONSTRAINT "PK_equipped_slot" PRIMARY KEY ("id"))`);
    await q.query(`CREATE TABLE "purchase_entity" ("id" SERIAL NOT NULL, "userId" integer NOT NULL, "itemId" integer NOT NULL,
      "price" integer NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "PK_purchase" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_purchase_user" ON "purchase_entity" ("userId")`);
    await q.query(`CREATE TABLE "payment_entity" ("id" SERIAL NOT NULL, "userId" integer NOT NULL,
      "provider" character varying(20) NOT NULL, "externalId" character varying(120) NOT NULL,
      "sku" character varying(40) NOT NULL, "seals" integer NOT NULL, "amountCents" integer NOT NULL,
      "currency" character varying(8) NOT NULL DEFAULT 'USD', "status" character varying(12) NOT NULL DEFAULT 'pending',
      "confirmations" integer NOT NULL DEFAULT 0, "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "paidAt" TIMESTAMP,
      CONSTRAINT "UQ_payment_external" UNIQUE ("provider", "externalId"), CONSTRAINT "PK_payment" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_payment_user" ON "payment_entity" ("userId")`);

    // starter catalog (cosmetic placeholders; art and final prices are edited in the admin panel later)
    await q.query(`INSERT INTO "item_entity" ("sku","slot","name","priceSeals","sort") VALUES
      ('back_classic_blue','back','Classic blue back',300,1),
      ('back_night','back','Night back',450,2),
      ('stamp_fox_gold','stamp','Golden fox stamp',400,1),
      ('stamp_owl_ink','stamp','Ink owl stamp',600,2),
      ('skin_detective','skin','Detective in a coat',1600,1),
      ('skin_ninja','skin','Ninja',1800,2),
      ('skin_astronaut','skin','Astronaut',2000,3),
      ('emotes_retro','emotes','Retro stickers',700,1),
      ('field_paper','field','Paper field',500,1),
      ('field_neon','field','Neon field',800,2)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of [
      "payment_entity",
      "purchase_entity",
      "equipped_slot_entity",
      "user_item_entity",
      "item_entity",
      "ledger_entity",
      "wallet_entity",
    ]) {
      await q.query(`DROP TABLE "${t}"`);
    }
  }
}
