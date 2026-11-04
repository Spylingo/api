import { MigrationInterface, QueryRunner } from "typeorm";

export class AddGuestUser1792870300000 implements MigrationInterface {
  name = "AddGuestUser1792870300000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_entity" ADD "guestKeyHash" character varying(64)`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_user_guest_key_hash" ON "user_entity" ("guestKeyHash")`,
    );
    await queryRunner.query(
      `INSERT INTO "type_user_entity" ("type", "level") VALUES ('guest', 0)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "user_entity" WHERE "type" IN (SELECT "id" FROM "type_user_entity" WHERE "type" = 'guest')`,
    );
    await queryRunner.query(
      `DELETE FROM "type_user_entity" WHERE "type" = 'guest'`,
    );
    await queryRunner.query(`DROP INDEX "IDX_user_guest_key_hash"`);
    await queryRunner.query(`ALTER TABLE "user_entity" DROP COLUMN "guestKeyHash"`);
  }
}
