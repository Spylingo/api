import { MigrationInterface, QueryRunner } from "typeorm";

export class AccountMail1792872800000 implements MigrationInterface {
  name = "AccountMail1792872800000";

  public async up(q: QueryRunner): Promise<void> {
    // user: new columns
    await q.query(`ALTER TABLE "user_entity" ADD "email" character varying(255)`);
    await q.query(`ALTER TABLE "user_entity" ADD "emailVerifiedAt" TIMESTAMP`);
    await q.query(`ALTER TABLE "user_entity" ADD "birthDate" date`);
    await q.query(`ALTER TABLE "user_entity" ADD "googleSub" character varying(64)`);
    await q.query(`ALTER TABLE "user_entity" ADD "newsOptIn" boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE "user_entity" ADD "emailStatus" character varying(12) NOT NULL DEFAULT 'ok'`);
    await q.query(`ALTER TABLE "user_entity" ADD CONSTRAINT "UQ_user_google_sub" UNIQUE ("googleSub")`);
    await q.query(`ALTER TABLE "user_entity" ALTER COLUMN "password" DROP NOT NULL`);
    await q.query(`ALTER TABLE "user_entity" ALTER COLUMN "dateRecover" DROP NOT NULL`);
    // the old recovery date becomes the birth date
    await q.query(`UPDATE "user_entity" SET "birthDate" = "dateRecover" WHERE "dateRecover" IS NOT NULL`);

    // nicknames must be unique ignoring case: rename later duplicates with an id suffix
    await q.query(`UPDATE "user_entity" u SET "username" = left(u."username", 30 - length('_' || u."id"::text)) || '_' || u."id"::text
      WHERE u."id" NOT IN (SELECT min("id") FROM "user_entity" GROUP BY lower("username"))`);
    await q.query(`CREATE UNIQUE INDEX "UQ_user_username_lower" ON "user_entity" (lower("username"))`);
    await q.query(`CREATE UNIQUE INDEX "UQ_user_email_lower" ON "user_entity" (lower("email")) WHERE "email" IS NOT NULL`);

    await q.query(`CREATE TABLE "email_code_entity" (
      "id" SERIAL NOT NULL, "userId" integer NOT NULL, "purpose" character varying(10) NOT NULL,
      "codeHash" character varying(64) NOT NULL, "expiresAt" TIMESTAMP NOT NULL, "attempts" integer NOT NULL DEFAULT 0,
      "consumedAt" TIMESTAMP, "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "PK_email_code" PRIMARY KEY ("id"),
      CONSTRAINT "FK_email_code_user" FOREIGN KEY ("userId") REFERENCES "user_entity"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX "IDX_email_code_user" ON "email_code_entity" ("userId")`);

    await q.query(`CREATE TABLE "email_send_log_entity" (
      "id" SERIAL NOT NULL, "address" character varying(255), "nickname" character varying(30),
      "ip" character varying(64), "kind" character varying(20) NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "PK_email_send_log" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_email_send_log_address" ON "email_send_log_entity" ("address")`);
    await q.query(`CREATE INDEX "IDX_email_send_log_nickname" ON "email_send_log_entity" ("nickname")`);
    await q.query(`CREATE INDEX "IDX_email_send_log_ip" ON "email_send_log_entity" ("ip")`);

    await q.query(`CREATE TABLE "mail_thread_entity" (
      "id" SERIAL NOT NULL, "subject" character varying(300) NOT NULL DEFAULT '',
      "peerEmail" character varying(255) NOT NULL, "peerUserId" integer,
      "label" character varying(10) NOT NULL DEFAULT 'support', "status" character varying(10) NOT NULL DEFAULT 'new',
      "lastAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "PK_mail_thread" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_mail_thread_peer" ON "mail_thread_entity" ("peerEmail")`);
    await q.query(`CREATE INDEX "IDX_mail_thread_last" ON "mail_thread_entity" ("lastAt")`);

    await q.query(`CREATE TABLE "mail_message_entity" (
      "id" SERIAL NOT NULL, "threadId" integer NOT NULL, "direction" character varying(3) NOT NULL,
      "resendEmailId" character varying(80), "messageId" character varying(400),
      "from" character varying(255) NOT NULL, "to" character varying(255) NOT NULL,
      "subject" character varying(300) NOT NULL DEFAULT '', "html" text, "text" text,
      "deliveryStatus" character varying(12), "authorId" integer,
      "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_mail_message_resend" UNIQUE ("resendEmailId"), CONSTRAINT "PK_mail_message" PRIMARY KEY ("id"),
      CONSTRAINT "FK_mail_message_thread" FOREIGN KEY ("threadId") REFERENCES "mail_thread_entity"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX "IDX_mail_message_thread" ON "mail_message_entity" ("threadId")`);

    await q.query(`CREATE TABLE "mail_attachment_entity" (
      "id" SERIAL NOT NULL, "messageId" integer NOT NULL, "name" character varying(255) NOT NULL,
      "contentType" character varying(120) NOT NULL, "size" integer NOT NULL DEFAULT 0,
      "path" character varying(500) NOT NULL, CONSTRAINT "PK_mail_attachment" PRIMARY KEY ("id"),
      CONSTRAINT "FK_mail_attachment_message" FOREIGN KEY ("messageId") REFERENCES "mail_message_entity"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX "IDX_mail_attachment_message" ON "mail_attachment_entity" ("messageId")`);

    await q.query(`CREATE TABLE "mail_campaign_entity" (
      "id" SERIAL NOT NULL, "subject" character varying(300) NOT NULL, "preheader" character varying(300) NOT NULL DEFAULT '',
      "body" text NOT NULL, "kind" character varying(10) NOT NULL DEFAULT 'service', "audience" jsonb NOT NULL DEFAULT '{}',
      "scheduledAt" TIMESTAMP, "sentAt" TIMESTAMP, "status" character varying(10) NOT NULL DEFAULT 'draft',
      "total" integer NOT NULL DEFAULT 0, "delivered" integer NOT NULL DEFAULT 0, "opened" integer NOT NULL DEFAULT 0,
      "bounced" integer NOT NULL DEFAULT 0, "authorId" integer,
      "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "PK_mail_campaign" PRIMARY KEY ("id"))`);

    await q.query(`ALTER TABLE "school_lead_entity" ADD "threadId" integer`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "school_lead_entity" DROP COLUMN "threadId"`);
    await q.query(`DROP TABLE "mail_campaign_entity"`);
    await q.query(`DROP TABLE "mail_attachment_entity"`);
    await q.query(`DROP TABLE "mail_message_entity"`);
    await q.query(`DROP TABLE "mail_thread_entity"`);
    await q.query(`DROP TABLE "email_send_log_entity"`);
    await q.query(`DROP TABLE "email_code_entity"`);
    await q.query(`DROP INDEX "UQ_user_email_lower"`);
    await q.query(`DROP INDEX "UQ_user_username_lower"`);
    // restore the NOT NULL columns (fill the gaps first; guests/Google accounts may have none)
    await q.query(`UPDATE "user_entity" SET "dateRecover" = COALESCE("dateRecover", "birthDate", CURRENT_DATE)`);
    await q.query(`ALTER TABLE "user_entity" ALTER COLUMN "dateRecover" SET NOT NULL`);
    await q.query(`UPDATE "user_entity" SET "password" = '' WHERE "password" IS NULL`);
    await q.query(`ALTER TABLE "user_entity" ALTER COLUMN "password" SET NOT NULL`);
    await q.query(`ALTER TABLE "user_entity" DROP CONSTRAINT "UQ_user_google_sub"`);
    for (const c of ["emailStatus", "newsOptIn", "googleSub", "birthDate", "emailVerifiedAt", "email"]) {
      await q.query(`ALTER TABLE "user_entity" DROP COLUMN "${c}"`);
    }
  }
}
