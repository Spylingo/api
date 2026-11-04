import { MigrationInterface, QueryRunner } from "typeorm";

export class RoomTeamsCount1792870700000 implements MigrationInterface {
  name = "RoomTeamsCount1792870700000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "room_entity" ADD "teamsCount" integer NOT NULL DEFAULT 2`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "room_entity" DROP COLUMN "teamsCount"`);
  }
}
