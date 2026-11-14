import { MigrationInterface, QueryRunner } from "typeorm";

/** Stage C1: XP, achievements, missions, language stats and "My dictionary". */
export class AgentProgress1792871300000 implements MigrationInterface {
  name = "AgentProgress1792871300000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user_entity" ADD "timezone" character varying(40) NOT NULL DEFAULT 'UTC'`);
    await q.query(`CREATE TABLE "user_xp_entity" (
      "id" SERIAL NOT NULL, "userId" integer NOT NULL, "eventKey" character varying(120) NOT NULL,
      "kind" character varying(30) NOT NULL, "amount" integer NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_user_xp_event" UNIQUE ("userId", "eventKey"), CONSTRAINT "PK_user_xp_entity" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_user_xp_user" ON "user_xp_entity" ("userId")`);
    await q.query(`CREATE TABLE "user_achievement_entity" (
      "id" SERIAL NOT NULL, "userId" integer NOT NULL, "key" character varying(40) NOT NULL,
      "progress" integer NOT NULL DEFAULT 0, "unlockedAt" TIMESTAMP,
      CONSTRAINT "UQ_user_achievement" UNIQUE ("userId", "key"), CONSTRAINT "PK_user_achievement_entity" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_user_achievement_user" ON "user_achievement_entity" ("userId")`);
    await q.query(`CREATE TABLE "user_mission_entity" (
      "id" SERIAL NOT NULL, "userId" integer NOT NULL, "periodKey" character varying(12) NOT NULL,
      "missionKey" character varying(40) NOT NULL, "progress" integer NOT NULL DEFAULT 0,
      "completedAt" TIMESTAMP, "coins" integer NOT NULL DEFAULT 0,
      CONSTRAINT "UQ_user_mission" UNIQUE ("userId", "periodKey", "missionKey"), CONSTRAINT "PK_user_mission_entity" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_user_mission_user" ON "user_mission_entity" ("userId")`);
    await q.query(`CREATE TABLE "user_language_stat_entity" (
      "id" SERIAL NOT NULL, "userId" integer NOT NULL, "languageId" integer NOT NULL,
      "guessed" integer NOT NULL DEFAULT 0, "missed" integer NOT NULL DEFAULT 0,
      CONSTRAINT "UQ_user_language" UNIQUE ("userId", "languageId"), CONSTRAINT "PK_user_language_stat_entity" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_user_language_user" ON "user_language_stat_entity" ("userId")`);
    await q.query(`CREATE TABLE "user_word_entity" (
      "id" SERIAL NOT NULL, "userId" integer NOT NULL, "key" character varying(120) NOT NULL, "texts" jsonb NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_user_word" UNIQUE ("userId", "key"), CONSTRAINT "PK_user_word_entity" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_user_word_user" ON "user_word_entity" ("userId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ["user_word_entity", "user_language_stat_entity", "user_mission_entity", "user_achievement_entity", "user_xp_entity"]) {
      await q.query(`DROP TABLE "${t}"`);
    }
    await q.query(`ALTER TABLE "user_entity" DROP COLUMN "timezone"`);
  }
}
