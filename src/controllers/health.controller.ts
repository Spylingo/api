import { Controller, Get, Header, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Response } from "express";

import { HealthService } from "@services";

@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  /** Public status probe: 200 when the database and Redis answer, else 503. */
  @Get()
  @Header("Cache-Control", "no-store")
  async check(@Res({ passthrough: true }) res: Response) {
    const report = await this.healthService.check();
    res.status(report.status === "ok" ? 200 : 503);
    return report;
  }
}
