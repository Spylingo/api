import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Cipher cards remember the language they are shown in. The Double agent and
 * the Safe need no schema change: they are new values of `typeWords`
 * (a varchar), `double` and `safe`.
 */
export class AddCardSpecials1792871100000 implements MigrationInterface {
  name = "AddCardSpecials1792871100000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "room_words_entity" ADD "cipherLang" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // rows of the new kinds go back to the closest old ones
    await queryRunner.query(
      `UPDATE "room_words_entity" SET "typeWords" = 'skip' WHERE "typeWords" = 'double'`,
    );
    await queryRunner.query(
      `UPDATE "room_words_entity" SET "typeWords" = 'answer' WHERE "typeWords" = 'safe'`,
    );
    await queryRunner.query(
      `ALTER TABLE "room_words_entity" DROP COLUMN "cipherLang"`,
    );
  }
}
