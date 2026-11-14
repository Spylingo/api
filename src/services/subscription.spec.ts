import { isPlusActive } from "./economy.rules";
import { SubscriptionService } from "./subscription.service";

const now = new Date("2026-11-11T00:00:00Z");
const day = (n: number) => new Date(now.getTime() + n * 86400000);

describe("isPlusActive", () => {
  it("is on for active and trialing", () => {
    expect(isPlusActive({ status: "active", currentPeriodEnd: null }, now)).toBe(true);
    expect(isPlusActive({ status: "trialing", currentPeriodEnd: day(3) }, now)).toBe(true);
  });
  it("after a cancellation lasts until the end of the paid period", () => {
    expect(isPlusActive({ status: "canceled", currentPeriodEnd: day(5) }, now)).toBe(true);
    expect(isPlusActive({ status: "canceled", currentPeriodEnd: day(-1) }, now)).toBe(false);
    expect(isPlusActive({ status: "canceled", currentPeriodEnd: null }, now)).toBe(false);
  });
  it("is off for past_due, paused and no subscription", () => {
    expect(isPlusActive({ status: "past_due", currentPeriodEnd: day(5) }, now)).toBe(false);
    expect(isPlusActive({ status: "paused", currentPeriodEnd: day(5) }, now)).toBe(false);
    expect(isPlusActive(null, now)).toBe(false);
  });
});

describe("SubscriptionService.apply", () => {
  const rows: any[] = [];
  const repo = {
    findOne: jest.fn(async ({ where }: any) => rows.find((r) => r.externalId === where.externalId) ?? null),
    create: jest.fn((x: any) => ({ ...x })),
    save: jest.fn(async (r: any) => { if (!rows.includes(r)) rows.push(r); return r; }),
    find: jest.fn(async () => rows),
  };
  const svc = new SubscriptionService(repo as any);
  const ev = (over = {}) => ({ externalId: "sub_1", userId: 5, plan: "plus_month", status: "active", cancelAtPeriodEnd: false, currentPeriodEnd: day(30), ...over });

  it("is idempotent and keeps the period end when a later event has none", async () => {
    await svc.apply("paddle", ev());
    await svc.apply("paddle", ev());
    await svc.apply("paddle", ev({ status: "canceled", currentPeriodEnd: null }));
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("canceled");
    expect(rows[0].currentPeriodEnd).toEqual(day(30));
  });
  it("rejects an unknown plan", async () => {
    await expect(svc.apply("paddle", ev({ plan: "gold" }))).rejects.toBeDefined();
  });
});

describe("Academy subscription", () => {
  const rows: any[] = [];
  const repo = {
    findOne: jest.fn(async ({ where }: any) => rows.find((r) => r.externalId === where.externalId) ?? null),
    create: jest.fn((x: any) => ({ ...x })),
    save: jest.fn(async (r: any) => { if (!rows.includes(r)) rows.push(r); return r; }),
    find: jest.fn(async ({ where }: any) => rows.filter((r) => r.userId === where.userId)),
  };
  const teachers: any[] = [];
  const trepo = {
    findOne: jest.fn(async ({ where }: any) => teachers.find((t) => t.userId === where.userId) ?? null),
    save: jest.fn(async (t: any) => { if (!teachers.includes(t)) teachers.push(t); return t; }),
  };
  const svc = new SubscriptionService(repo as any, trepo as any);
  const ev = (over = {}) => ({ externalId: "sub_a", userId: 9, plan: "academy_month", status: "active", cancelAtPeriodEnd: false, currentPeriodEnd: day(30), ...over });

  it("makes the teacher paid while active, until the period end after cancel, free when lapsed", async () => {
    await svc.apply("paddle", ev());
    expect(teachers[0]).toMatchObject({ userId: 9, plan: "academy", planUntil: null });
    await svc.apply("paddle", ev({ status: "canceled" }));
    expect(teachers[0]).toMatchObject({ plan: "academy", planUntil: day(30) });
    await svc.apply("paddle", ev({ status: "past_due" }));
    expect(teachers[0]).toMatchObject({ plan: "free", planUntil: null });
  });
  it("does not count as Agency+ and leaves a manual school plan alone", async () => {
    await svc.apply("paddle", ev({ status: "active" }));
    expect(await svc.isPlus(9)).toBe(false);
    expect(await svc.hasAcademy(9)).toBe(true);
    teachers[0].plan = "school";
    await svc.apply("paddle", ev({ status: "past_due" }));
    expect(teachers[0].plan).toBe("school");
  });
});
