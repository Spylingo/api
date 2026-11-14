import { MigrationInterface, QueryRunner } from "typeorm";

/** The rest of the in-game cosmetics from CosmeticsInGame (CSS only, no art). Placeholder prices; the owner sets the real ones. */
export class CosmeticsCatalog1792872400000 implements MigrationInterface {
  name = "CosmeticsCatalog1792872400000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`INSERT INTO "item_entity" ("sku","slot","name","priceSeals","sort") VALUES
      ('back_chevron','back','Chevron back',400,3),
      ('back_gold','back','Gold clearance back',600,4),
      ('back_envelope','back','Envelope back',400,5),
      ('stamp_archive','stamp','Archive stamp',500,3),
      ('stamp_double','stamp','Double frame stamp',600,4),
      ('field_garden','field','Garden field',600,3)
      ON CONFLICT ("sku") DO NOTHING`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM "item_entity" WHERE "sku" IN ('back_chevron','back_gold','back_envelope','stamp_archive','stamp_double','field_garden')`);
  }
}
