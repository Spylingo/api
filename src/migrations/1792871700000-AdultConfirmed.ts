import { MigrationInterface, QueryRunner } from "typeorm";

/** Stage C3a: date of the "I am 18+" confirmation (purchases need it). */
export class AdultConfirmed1792871700000 implements MigrationInterface {
  name = "AdultConfirmed1792871700000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user_entity" ADD "adultConfirmedAt" TIMESTAMP`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user_entity" DROP COLUMN "adultConfirmedAt"`);
  }
}
