import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Game mode and optional mechanics of a room. Rooms that already exist keep
 * playing the old rules: classic mode, Traps (the former assassins) only.
 */
export class AddRoomMode1792871000000 implements MigrationInterface {
  name = "AddRoomMode1792871000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "room_entity" ADD "mode" character varying(12) NOT NULL DEFAULT 'classic'`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_entity" ADD "modeParams" jsonb NOT NULL DEFAULT '{}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_entity" ADD "mechanics" jsonb NOT NULL DEFAULT '{"trap":true,"dbl":false,"safe":false,"ciph":false,"bet":false,"part":false,"icp":false}'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "room_entity" DROP COLUMN "mechanics"`);
    await queryRunner.query(`ALTER TABLE "room_entity" DROP COLUMN "modeParams"`);
    await queryRunner.query(`ALTER TABLE "room_entity" DROP COLUMN "mode"`);
  }
}
