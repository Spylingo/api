import { MigrationInterface, QueryRunner } from "typeorm";

/** Stage C4: Agency+ subscriptions. */
export class Subscription1792871900000 implements MigrationInterface {
  name = "Subscription1792871900000";

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "subscription_entity" ("id" SERIAL NOT NULL, "userId" integer NOT NULL,
      "provider" character varying(20) NOT NULL, "externalId" character varying(120) NOT NULL,
      "plan" character varying(20) NOT NULL, "status" character varying(20) NOT NULL,
      "cancelAtPeriodEnd" boolean NOT NULL DEFAULT false, "currentPeriodEnd" TIMESTAMP,
      "createdAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "UQ_subscription_external" UNIQUE ("provider", "externalId"), CONSTRAINT "PK_subscription" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_subscription_user" ON "subscription_entity" ("userId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "subscription_entity"`);
  }
}
