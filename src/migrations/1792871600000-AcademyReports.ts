import { MigrationInterface, QueryRunner } from "typeorm";

/** Stage C2: lesson reports (games, per-student results, per-word results). */
export class AcademyReports1792871600000 implements MigrationInterface {
  name = "AcademyReports1792871600000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "academy_game_entity" (
      "id" SERIAL NOT NULL, "classId" integer NOT NULL, "gameKey" character varying(60) NOT NULL,
      "wordListId" integer, "mode" character varying(12) NOT NULL, "guessed" integer NOT NULL DEFAULT 0,
      "missed" integer NOT NULL DEFAULT 0, "playedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_academy_game" UNIQUE ("classId", "gameKey"), CONSTRAINT "PK_academy_game" PRIMARY KEY ("id"),
      CONSTRAINT "FK_academy_game_class" FOREIGN KEY ("classId") REFERENCES "academy_class_entity"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX "IDX_academy_game_class" ON "academy_game_entity" ("classId")`);
    await q.query(`CREATE TABLE "academy_game_student_entity" (
      "id" SERIAL NOT NULL, "gameId" integer NOT NULL, "studentId" integer NOT NULL,
      "guessed" integer NOT NULL DEFAULT 0, "missed" integer NOT NULL DEFAULT 0,
      CONSTRAINT "PK_academy_game_student" PRIMARY KEY ("id"),
      CONSTRAINT "FK_academy_game_student_game" FOREIGN KEY ("gameId") REFERENCES "academy_game_entity"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX "IDX_academy_gs_game" ON "academy_game_student_entity" ("gameId")`);
    await q.query(`CREATE INDEX "IDX_academy_gs_student" ON "academy_game_student_entity" ("studentId")`);
    await q.query(`CREATE TABLE "academy_word_stat_entity" (
      "id" SERIAL NOT NULL, "classId" integer NOT NULL, "wordKey" character varying(120) NOT NULL,
      "texts" jsonb NOT NULL, "guessed" integer NOT NULL DEFAULT 0, "missed" integer NOT NULL DEFAULT 0,
      CONSTRAINT "UQ_academy_word_stat" UNIQUE ("classId", "wordKey"), CONSTRAINT "PK_academy_word_stat" PRIMARY KEY ("id"),
      CONSTRAINT "FK_academy_word_stat_class" FOREIGN KEY ("classId") REFERENCES "academy_class_entity"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX "IDX_academy_word_stat_class" ON "academy_word_stat_entity" ("classId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ["academy_word_stat_entity", "academy_game_student_entity", "academy_game_entity"]) {
      await q.query(`DROP TABLE "${t}"`);
    }
  }
}
