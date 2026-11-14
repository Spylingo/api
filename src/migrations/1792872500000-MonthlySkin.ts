import { MigrationInterface, QueryRunner } from "typeorm";

/** Agency+ "image of the month": hidden from the shop (active = false), granted to subscribers. November 2026: Undercover Agent. */
export class MonthlySkin1792872500000 implements MigrationInterface {
  name = "MonthlySkin1792872500000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`INSERT INTO "item_entity" ("sku","slot","name","priceSeals","active","sort","meta") VALUES
      ('skin_m202611','skin','Undercover Agent',0,false,100,'{"source":"monthly","month":"2026-11"}')
      ON CONFLICT ("sku") DO NOTHING`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM "item_entity" WHERE "sku" = 'skin_m202611'`);
  }
}
