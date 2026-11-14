import { MigrationInterface, QueryRunner } from "typeorm";

/** Stage C2: Academy (teachers, classes, students, word lists, weekly missions). */
export class Academy1792871400000 implements MigrationInterface {
  name = "Academy1792871400000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "academy_teacher_entity" (
      "id" SERIAL NOT NULL, "userId" integer NOT NULL, "plan" character varying(10) NOT NULL DEFAULT 'free',
      "planUntil" TIMESTAMP, CONSTRAINT "PK_academy_teacher" PRIMARY KEY ("id"))`);
    await q.query(`CREATE UNIQUE INDEX "IDX_academy_teacher_user" ON "academy_teacher_entity" ("userId")`);
    await q.query(`CREATE TABLE "academy_word_list_entity" (
      "id" SERIAL NOT NULL, "teacherId" integer NOT NULL, "name" character varying(80) NOT NULL,
      "level" character varying(4), "language" character varying(8) NOT NULL, "translation" character varying(8) NOT NULL,
      "words" jsonb NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "PK_academy_word_list" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_academy_list_teacher" ON "academy_word_list_entity" ("teacherId")`);
    await q.query(`CREATE TABLE "academy_class_entity" (
      "id" SERIAL NOT NULL, "teacherId" integer NOT NULL, "name" character varying(60) NOT NULL,
      "code" character varying(6) NOT NULL, "language" character varying(8) NOT NULL,
      "translation" character varying(8) NOT NULL, "mode" character varying(12) NOT NULL DEFAULT 'translator',
      "wordListId" integer, "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "PK_academy_class" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_academy_class_teacher" ON "academy_class_entity" ("teacherId")`);
    await q.query(`CREATE UNIQUE INDEX "IDX_academy_class_code" ON "academy_class_entity" ("code")`);
    await q.query(`CREATE TABLE "academy_student_entity" (
      "id" SERIAL NOT NULL, "classId" integer NOT NULL, "name" character varying(40) NOT NULL,
      "nick" character varying(40), "pinHash" character varying(80) NOT NULL, "pinFails" integer NOT NULL DEFAULT 0,
      "locked" boolean NOT NULL DEFAULT false, "lastLoginAt" TIMESTAMP,
      CONSTRAINT "PK_academy_student" PRIMARY KEY ("id"),
      CONSTRAINT "FK_academy_student_class" FOREIGN KEY ("classId") REFERENCES "academy_class_entity"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX "IDX_academy_student_class" ON "academy_student_entity" ("classId")`);
    await q.query(`CREATE TABLE "academy_mission_entity" (
      "id" SERIAL NOT NULL, "classId" integer NOT NULL, "weekKey" character varying(10) NOT NULL,
      "wordListId" integer, "mode" character varying(12) NOT NULL DEFAULT 'translator', "target" integer NOT NULL DEFAULT 3,
      CONSTRAINT "UQ_academy_mission" UNIQUE ("classId", "weekKey"), CONSTRAINT "PK_academy_mission" PRIMARY KEY ("id"),
      CONSTRAINT "FK_academy_mission_class" FOREIGN KEY ("classId") REFERENCES "academy_class_entity"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX "IDX_academy_mission_class" ON "academy_mission_entity" ("classId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ["academy_mission_entity", "academy_student_entity", "academy_class_entity", "academy_word_list_entity", "academy_teacher_entity"]) {
      await q.query(`DROP TABLE "${t}"`);
    }
  }
}
