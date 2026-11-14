import { TurnstileService } from "./turnstile.service";

describe("TurnstileService without a secret", () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it("lets any token through in development", async () => {
    delete process.env.TURNSTILE_SECRET;
    process.env.NODE_ENV = "development";
    expect(await new TurnstileService().verify("anything")).toBe(true);
  });

  it("refuses everything in production, so a forgotten secret cannot switch the IP limit off", async () => {
    delete process.env.TURNSTILE_SECRET;
    process.env.NODE_ENV = "production";
    expect(await new TurnstileService().verify("anything")).toBe(false);
    expect(await new TurnstileService().verify(undefined)).toBe(false);
  });
});
