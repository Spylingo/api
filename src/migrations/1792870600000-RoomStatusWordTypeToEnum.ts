import { MigrationInterface, QueryRunner } from "typeorm";

export class RoomStatusWordTypeToEnum1792870600000
  implements MigrationInterface
{
  name = "RoomStatusWordTypeToEnum1792870600000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    // room_entity.status: FK -> room_status_entity becomes the status name
    await queryRunner.query(
      `ALTER TABLE "room_entity" ADD "statusName" character varying(10)`,
    );
    await queryRunner.query(
      `UPDATE "room_entity" r SET "statusName" = s."typeStatus" FROM "room_status_entity" s WHERE s."id" = r."status"`,
    );
    await queryRunner.query(
      `UPDATE "room_entity" SET "statusName" = 'start' WHERE "statusName" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_entity" DROP CONSTRAINT "FK_ec4a795127c10052df98347e158"`,
    );
    await queryRunner.query(`ALTER TABLE "room_entity" DROP COLUMN "status"`);
    await queryRunner.query(
      `ALTER TABLE "room_entity" RENAME COLUMN "statusName" TO "status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_entity" ALTER COLUMN "status" SET NOT NULL`,
    );

    // room_entity.countWords: FK -> count_word_entity becomes the number itself
    await queryRunner.query(`ALTER TABLE "room_entity" ADD "countValue" integer`);
    await queryRunner.query(
      `UPDATE "room_entity" r SET "countValue" = c."count" FROM "count_word_entity" c WHERE c."id" = r."countWords"`,
    );
    await queryRunner.query(
      `UPDATE "room_entity" SET "countValue" = 24 WHERE "countValue" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_entity" DROP CONSTRAINT "FK_2b4f706c28f6b2eff9e2cfebe87"`,
    );
    await queryRunner.query(`ALTER TABLE "room_entity" DROP COLUMN "countWords"`);
    await queryRunner.query(
      `ALTER TABLE "room_entity" RENAME COLUMN "countValue" TO "countWords"`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_entity" ALTER COLUMN "countWords" SET NOT NULL`,
    );

    // room_words_entity.typeWords: FK -> type_words_entity becomes the type name
    await queryRunner.query(
      `ALTER TABLE "room_words_entity" ADD "typeName" character varying(10)`,
    );
    await queryRunner.query(
      `UPDATE "room_words_entity" w SET "typeName" = t."type" FROM "type_words_entity" t WHERE t."id" = w."typeWords"`,
    );
    await queryRunner.query(
      `UPDATE "room_words_entity" SET "typeName" = 'skip' WHERE "typeName" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_words_entity" DROP CONSTRAINT "FK_487a693547ec5f58a66df9ccb45"`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_words_entity" DROP COLUMN "typeWords"`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_words_entity" RENAME COLUMN "typeName" TO "typeWords"`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_words_entity" ALTER COLUMN "typeWords" SET NOT NULL`,
    );

    await queryRunner.query(`DROP TABLE "room_status_entity"`);
    await queryRunner.query(`DROP TABLE "type_words_entity"`);
    await queryRunner.query(`DROP TABLE "count_word_entity"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "room_status_entity" ("id" SERIAL NOT NULL, "typeStatus" character varying(10) NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_6e561da527ffb5d008181111135" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "type_words_entity" ("id" SERIAL NOT NULL, "type" character varying(30) NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_9ccb0fd9cc393a0b6547f6499ba" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "count_word_entity" ("id" SERIAL NOT NULL, "count" integer NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_e83342d16db9f8951abc939ac52" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `INSERT INTO "room_status_entity" ("typeStatus") VALUES ('start'), ('play'), ('end')`,
    );
    await queryRunner.query(
      `INSERT INTO "type_words_entity" ("type") VALUES ('answer'), ('skip'), ('remove')`,
    );
    await queryRunner.query(
      `INSERT INTO "count_word_entity" ("count") VALUES (20), (24), (28)`,
    );

    await queryRunner.query(`ALTER TABLE "room_entity" ADD "statusId" integer`);
    await queryRunner.query(
      `UPDATE "room_entity" r SET "statusId" = s."id" FROM "room_status_entity" s WHERE s."typeStatus" = r."status"`,
    );
    await queryRunner.query(`ALTER TABLE "room_entity" DROP COLUMN "status"`);
    await queryRunner.query(
      `ALTER TABLE "room_entity" RENAME COLUMN "statusId" TO "status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_entity" ADD CONSTRAINT "FK_ec4a795127c10052df98347e158" FOREIGN KEY ("status") REFERENCES "room_status_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    await queryRunner.query(`ALTER TABLE "room_entity" ADD "countId" integer`);
    await queryRunner.query(
      `UPDATE "room_entity" r SET "countId" = c."id" FROM "count_word_entity" c WHERE c."count" = r."countWords"`,
    );
    await queryRunner.query(`ALTER TABLE "room_entity" DROP COLUMN "countWords"`);
    await queryRunner.query(
      `ALTER TABLE "room_entity" RENAME COLUMN "countId" TO "countWords"`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_entity" ADD CONSTRAINT "FK_2b4f706c28f6b2eff9e2cfebe87" FOREIGN KEY ("countWords") REFERENCES "count_word_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE "room_words_entity" ADD "typeId" integer`,
    );
    await queryRunner.query(
      `UPDATE "room_words_entity" w SET "typeId" = t."id" FROM "type_words_entity" t WHERE t."type" = w."typeWords"`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_words_entity" DROP COLUMN "typeWords"`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_words_entity" RENAME COLUMN "typeId" TO "typeWords"`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_words_entity" ADD CONSTRAINT "FK_487a693547ec5f58a66df9ccb45" FOREIGN KEY ("typeWords") REFERENCES "type_words_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }
}
