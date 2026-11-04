import { MigrationInterface, QueryRunner } from "typeorm";

export class TeamColorToString1792870500000 implements MigrationInterface {
  name = "TeamColorToString1792870500000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "team_entity" ADD "color" character varying(20)`,
    );
    await queryRunner.query(
      `UPDATE "team_entity" t SET "color" = c."color" FROM "color_team_entity" c WHERE c."id" = t."colorTeam"`,
    );
    await queryRunner.query(
      `UPDATE "team_entity" SET "color" = 'red' WHERE "color" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "team_entity" ALTER COLUMN "color" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "team_entity" DROP CONSTRAINT "FK_9c62c3480d0f163b32d19c36306"`,
    );
    await queryRunner.query(`ALTER TABLE "team_entity" DROP COLUMN "colorTeam"`);
    await queryRunner.query(`DROP TABLE "color_team_entity"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "color_team_entity" ("id" SERIAL NOT NULL, "color" character varying(7) NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_b5ac6feb60d28665329c5aa2747" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `INSERT INTO "color_team_entity" ("color") SELECT DISTINCT "color" FROM "team_entity"`,
    );
    await queryRunner.query(`ALTER TABLE "team_entity" ADD "colorTeam" integer`);
    await queryRunner.query(
      `UPDATE "team_entity" t SET "colorTeam" = c."id" FROM "color_team_entity" c WHERE c."color" = t."color"`,
    );
    await queryRunner.query(
      `ALTER TABLE "team_entity" ADD CONSTRAINT "FK_9c62c3480d0f163b32d19c36306" FOREIGN KEY ("colorTeam") REFERENCES "color_team_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(`ALTER TABLE "team_entity" DROP COLUMN "color"`);
  }
}
