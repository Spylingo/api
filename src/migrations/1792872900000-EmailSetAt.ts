import { MigrationInterface, QueryRunner } from "typeorm";

export class EmailSetAt1792872900000 implements MigrationInterface {
  name = "EmailSetAt1792872900000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user_entity" ADD "emailSetAt" TIMESTAMP`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user_entity" DROP COLUMN "emailSetAt"`);
  }
}
