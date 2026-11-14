import { HealthService } from "./health.service";

const make = (query: () => Promise<unknown>, ping: () => Promise<unknown>) =>
  new HealthService({ query } as any, { ping } as any);

describe("HealthService", () => {
  afterEach(() => jest.useRealTimers());

  it("is ok when the database and redis answer", async () => {
    const report = await make(
      async () => [{ "?column?": 1 }],
      async () => "PONG",
    ).check();
    expect(report.status).toBe("ok");
    expect(report.checks).toEqual({ database: "up", redis: "up" });
    expect(typeof report.uptime).toBe("number");
  });

  it("reports the dependency that fails", async () => {
    const report = await make(
      async () => {
        throw new Error("ECONNREFUSED");
      },
      async () => "PONG",
    ).check();
    expect(report.status).toBe("error");
    expect(report.checks).toEqual({ database: "down", redis: "up" });
  });

  it("treats a hanging probe as down", async () => {
    jest.useFakeTimers();
    const pending = make(
      async () => 1,
      () => new Promise(() => undefined),
    ).check();
    await jest.advanceTimersByTimeAsync(2000);
    const report = await pending;
    expect(report.checks).toEqual({ database: "up", redis: "down" });
  });
});
