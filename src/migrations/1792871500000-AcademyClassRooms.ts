import { MigrationInterface, QueryRunner } from "typeorm";

/** Stage C2: class rooms. A word list becomes a hidden category; a student gets a hidden guest user. */
export class AcademyClassRooms1792871500000 implements MigrationInterface {
  name = "AcademyClassRooms1792871500000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "category_word_entity" ADD "academyListId" integer`);
    await q.query(`ALTER TABLE "room_entity" ADD "classId" integer`);
    await q.query(`ALTER TABLE "academy_student_entity" ADD "userId" integer`);
    await q.query(`CREATE INDEX "IDX_academy_student_user" ON "academy_student_entity" ("userId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "IDX_academy_student_user"`);
    await q.query(`ALTER TABLE "academy_student_entity" DROP COLUMN "userId"`);
    await q.query(`ALTER TABLE "room_entity" DROP COLUMN "classId"`);
    await q.query(`ALTER TABLE "category_word_entity" DROP COLUMN "academyListId"`);
  }
}
