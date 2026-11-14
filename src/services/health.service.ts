import { Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";

import { RedisService } from "./redis.service";

export type HealthCheck = "up" | "down";

export type HealthReport = {
  status: "ok" | "error";
  uptime: number;
  timestamp: string;
  checks: { database: HealthCheck; redis: HealthCheck };
};

// A dependency that is down often hangs instead of failing (ioredis queues
// commands while it reconnects), so every probe has its own deadline.
const PROBE_TIMEOUT_MS = 2000;

@Injectable()
export class HealthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly redisService: RedisService,
  ) {}

  async check(): Promise<HealthReport> {
    const [database, redis] = await Promise.all([
      this.probe(() => this.dataSource.query("SELECT 1")),
      this.probe(() => this.redisService.ping()),
    ]);

    return {
      status: database === "up" && redis === "up" ? "ok" : "error",
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      checks: { database, redis },
    };
  }

  private async probe(run: () => Promise<unknown>): Promise<HealthCheck> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        run(),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("timeout")),
            PROBE_TIMEOUT_MS,
          );
        }),
      ]);
      return "up";
    } catch {
      return "down";
    } finally {
      clearTimeout(timer);
    }
  }
}
