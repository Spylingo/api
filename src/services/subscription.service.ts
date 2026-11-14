import { HttpException, HttpStatus, Injectable, Optional } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { AcademyTeacherEntity, SubscriptionEntity } from "@entities";
import { ACADEMY_PLANS, isAcademyPlan, isPlusActive, planById, SUBSCRIPTION_PLANS } from "./economy.rules";
import { EconomyService } from "./economy.service";
import type { SubscriptionEvent } from "./payments/payment-provider";

/** Agency+ state of a player. Written by Paddle `subscription.*` webhooks; the latest event wins. */
@Injectable()
export class SubscriptionService {
  constructor(
    @InjectRepository(SubscriptionEntity) private readonly subs: Repository<SubscriptionEntity>,
    @Optional() @InjectRepository(AcademyTeacherEntity) private readonly teachers?: Repository<AcademyTeacherEntity>,
    @Optional() private readonly economy?: EconomyService,
  ) {}

  /** Idempotent: a repeated or reordered delivery of the same state leaves one row with the newest data. */
  async apply(provider: string, e: SubscriptionEvent) {
    if (!planById(e.plan)) throw new HttpException({ message: "BAD_PLAN", code: "BAD_PLAN" }, HttpStatus.BAD_REQUEST);
    const row = (await this.subs.findOne({ where: { provider, externalId: e.externalId } })) ?? this.subs.create({ provider, externalId: e.externalId, userId: e.userId });
    row.plan = e.plan;
    row.status = e.status;
    row.cancelAtPeriodEnd = e.cancelAtPeriodEnd;
    row.currentPeriodEnd = e.currentPeriodEnd ?? row.currentPeriodEnd ?? null;
    row.updatedAt = new Date();
    await this.subs.save(row);
    if (isAcademyPlan(e.plan)) await this.syncTeacher(e.userId, row);
    else if (isPlusActive(row)) await this.economy?.grantMonthly(e.userId);
    return { subscription: row.status };
  }

  /**
   * An Academy subscription sets the teacher's plan: active -> "academy" without an end date (every renewal event
   * keeps it so), canceled -> "academy" until the paid period ends, lapsed -> "free". A manual "school" plan is left alone.
   */
  private async syncTeacher(userId: number, s: SubscriptionEntity) {
    if (!this.teachers) return;
    const teacher = (await this.teachers.findOne({ where: { userId } })) ?? ({ userId, plan: "free" } as AcademyTeacherEntity);
    if (teacher.plan === "school") return;
    if (isPlusActive(s)) {
      teacher.plan = "academy";
      teacher.planUntil = s.status === "canceled" ? s.currentPeriodEnd : null;
    } else {
      teacher.plan = "free";
      teacher.planUntil = null;
    }
    await this.teachers.save(teacher);
  }

  private plusRows<T extends { plan: string }>(rows: T[]) {
    return rows.filter((r) => !isAcademyPlan(r.plan));
  }

  /** The subscription that currently counts for the player, if any. */
  async current(userId: number) {
    const rows = this.plusRows(await this.subs.find({ where: { userId }, order: { updatedAt: "DESC" } }));
    return rows.find((r) => isPlusActive(r)) ?? rows[0] ?? null;
  }

  async isPlus(userId: number): Promise<boolean> {
    return isPlusActive(await this.current(userId));
  }

  async status(userId: number) {
    const s = await this.current(userId);
    return {
      plus: isPlusActive(s),
      plan: s?.plan ?? null,
      status: s?.status ?? null,
      cancelAtPeriodEnd: s?.cancelAtPeriodEnd ?? false,
      currentPeriodEnd: s?.currentPeriodEnd ?? null,
      plans: SUBSCRIPTION_PLANS,
    };
  }

  /** Has an active Academy subscription (the checkout refuses a second one). */
  async hasAcademy(userId: number): Promise<boolean> {
    const rows = await this.subs.find({ where: { userId } });
    return rows.some((r) => isAcademyPlan(r.plan) && isPlusActive(r));
  }

  academyPlans() {
    return ACADEMY_PLANS;
  }
}
