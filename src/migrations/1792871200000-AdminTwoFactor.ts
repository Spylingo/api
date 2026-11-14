import { MigrationInterface, QueryRunner } from "typeorm";

/** 2FA (TOTP) for the admin panel: user columns, recovery codes and the audit log. */
export class AdminTwoFactor1792871200000 implements MigrationInterface {
  name = "AdminTwoFactor1792871200000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "user_entity" ADD "totpSecret" text`);
    await queryRunner.query(
      `ALTER TABLE "user_entity" ADD "totpEnabled" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `CREATE TABLE "admin_backup_code_entity" (
        "id" SERIAL NOT NULL,
        "userId" integer NOT NULL,
        "codeHash" character varying(64) NOT NULL,
        "usedAt" TIMESTAMP,
        "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_admin_backup_code_entity" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_admin_backup_code_user" ON "admin_backup_code_entity" ("userId")`,
    );
    await queryRunner.query(
      `CREATE TABLE "admin_audit_log_entity" (
        "id" SERIAL NOT NULL,
        "userId" integer,
        "action" character varying(40) NOT NULL,
        "resource" character varying(255),
        "ip" character varying(64),
        "userAgent" character varying(255),
        "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_admin_audit_log_entity" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_admin_audit_log_user" ON "admin_audit_log_entity" ("userId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "admin_audit_log_entity"`);
    await queryRunner.query(`DROP TABLE "admin_backup_code_entity"`);
    await queryRunner.query(`ALTER TABLE "user_entity" DROP COLUMN "totpEnabled"`);
    await queryRunner.query(`ALTER TABLE "user_entity" DROP COLUMN "totpSecret"`);
  }
}
