import { MigrationInterface, QueryRunner } from "typeorm";

export class Schools1792872700000 implements MigrationInterface {
  name = "Schools1792872700000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "school_entity" (
      "id" SERIAL NOT NULL, "name" character varying(120) NOT NULL, "seats" integer NOT NULL DEFAULT 20,
      "paidUntil" TIMESTAMP, "inviteCode" character varying(24) NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_school_invite" UNIQUE ("inviteCode"), CONSTRAINT "PK_school" PRIMARY KEY ("id"))`);
    await q.query(`CREATE TABLE "school_member_entity" (
      "id" SERIAL NOT NULL, "schoolId" integer NOT NULL, "userId" integer NOT NULL,
      "role" character varying(10) NOT NULL DEFAULT 'teacher', "joinedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_school_member_user" UNIQUE ("userId"), CONSTRAINT "PK_school_member" PRIMARY KEY ("id"),
      CONSTRAINT "FK_school_member_school" FOREIGN KEY ("schoolId") REFERENCES "school_entity"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX "IDX_school_member_school" ON "school_member_entity" ("schoolId")`);
    await q.query(`CREATE TABLE "school_lead_entity" (
      "id" SERIAL NOT NULL, "institution" character varying(120) NOT NULL, "city" character varying(80) NOT NULL,
      "teachers" integer NOT NULL, "contactName" character varying(80) NOT NULL, "position" character varying(80) NOT NULL,
      "email" character varying(120) NOT NULL, "comment" character varying(1000) NOT NULL DEFAULT '',
      "consent" boolean NOT NULL DEFAULT false, "handled" boolean NOT NULL DEFAULT false,
      "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "PK_school_lead" PRIMARY KEY ("id"))`);
    await q.query(`ALTER TABLE "academy_word_list_entity" ADD "schoolId" integer`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "academy_word_list_entity" DROP COLUMN "schoolId"`);
    await q.query(`DROP TABLE "school_lead_entity"`);
    await q.query(`DROP TABLE "school_member_entity"`);
    await q.query(`DROP TABLE "school_entity"`);
  }
}
