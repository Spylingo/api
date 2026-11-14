import { MigrationInterface, QueryRunner } from "typeorm";

export class Companies1792872600000 implements MigrationInterface {
  name = "Companies1792872600000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "company_entity" (
      "id" SERIAL NOT NULL, "ownerId" integer NOT NULL, "name" character varying(60) NOT NULL,
      "inviteCode" character varying(24) NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_company_invite" UNIQUE ("inviteCode"), CONSTRAINT "PK_company" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_company_owner" ON "company_entity" ("ownerId")`);
    await q.query(`CREATE TABLE "company_member_entity" (
      "id" SERIAL NOT NULL, "companyId" integer NOT NULL, "userId" integer NOT NULL,
      "joinedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_company_member" UNIQUE ("companyId","userId"), CONSTRAINT "PK_company_member" PRIMARY KEY ("id"),
      CONSTRAINT "FK_company_member_company" FOREIGN KEY ("companyId") REFERENCES "company_entity"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX "IDX_company_member_company" ON "company_member_entity" ("companyId")`);
    await q.query(`CREATE INDEX "IDX_company_member_user" ON "company_member_entity" ("userId")`);
    await q.query(`CREATE TABLE "company_game_entity" (
      "id" SERIAL NOT NULL, "companyId" integer NOT NULL, "gameKey" character varying(80) NOT NULL,
      "mode" character varying(20) NOT NULL, "teamsCount" integer NOT NULL DEFAULT 2, "agents" integer NOT NULL DEFAULT 0,
      "durationSec" integer NOT NULL DEFAULT 0, "winner" character varying(10), "reason" character varying(20),
      "traps" integer NOT NULL DEFAULT 0, "found" integer NOT NULL DEFAULT 0, "total" integer NOT NULL DEFAULT 0,
      "words" jsonb NOT NULL DEFAULT '[]', "endedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_company_game" UNIQUE ("companyId","gameKey"), CONSTRAINT "PK_company_game" PRIMARY KEY ("id"),
      CONSTRAINT "FK_company_game_company" FOREIGN KEY ("companyId") REFERENCES "company_entity"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX "IDX_company_game_company" ON "company_game_entity" ("companyId")`);
    await q.query(`CREATE INDEX "IDX_company_game_ended" ON "company_game_entity" ("endedAt")`);
    await q.query(`CREATE TABLE "company_game_player_entity" (
      "id" SERIAL NOT NULL, "gameId" integer NOT NULL, "companyId" integer NOT NULL, "userId" integer NOT NULL,
      "team" character varying(10) NOT NULL, "role" character varying(10) NOT NULL, "won" boolean NOT NULL DEFAULT false,
      "clueFound" integer NOT NULL DEFAULT 0, "clueCount" integer NOT NULL DEFAULT 0,
      "teamFound" integer NOT NULL DEFAULT 0, "teamTotal" integer NOT NULL DEFAULT 0,
      CONSTRAINT "UQ_company_game_player" UNIQUE ("gameId","userId"), CONSTRAINT "PK_company_game_player" PRIMARY KEY ("id"),
      CONSTRAINT "FK_company_game_player_game" FOREIGN KEY ("gameId") REFERENCES "company_game_entity"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX "IDX_company_game_player_game" ON "company_game_player_entity" ("gameId")`);
    await q.query(`CREATE INDEX "IDX_company_game_player_company" ON "company_game_player_entity" ("companyId")`);
    await q.query(`ALTER TABLE "room_entity" ADD "companyId" integer`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "room_entity" DROP COLUMN "companyId"`);
    await q.query(`DROP TABLE "company_game_player_entity"`);
    await q.query(`DROP TABLE "company_game_entity"`);
    await q.query(`DROP TABLE "company_member_entity"`);
    await q.query(`DROP TABLE "company_entity"`);
  }
}
