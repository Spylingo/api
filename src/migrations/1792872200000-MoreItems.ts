import { MigrationInterface, QueryRunner } from "typeorm";

/** More catalog items now that the skin art exists (placeholder prices; the owner sets the real ones). */
export class MoreItems1792872200000 implements MigrationInterface {
  name = "MoreItems1792872200000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`INSERT INTO "item_entity" ("sku","slot","name","priceSeals","sort") VALUES
      ('skin_spy60','skin','Spy ''60s',1800,4),
      ('skin_undercover','skin','Undercover',1800,5),
      ('skin_waiter','skin','Waiter',1600,6),
      ('emotes_office','emotes','Office stickers',700,2),
      ('emotes_party','emotes','Party stickers',700,3),
      ('emotes_winter','emotes','Winter stickers',700,4)
      ON CONFLICT ("sku") DO NOTHING`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM "item_entity" WHERE "sku" IN ('skin_spy60','skin_undercover','skin_waiter','emotes_office','emotes_party','emotes_winter')`);
  }
}
