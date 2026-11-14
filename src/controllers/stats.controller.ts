import { Controller, Get } from "@nestjs/common";

import { StatsService } from "@services";
import { AdminAuth } from "@middleware";

@Controller("stats")
export class StatsController {
  constructor(private readonly statsService: StatsService) {}

  @AdminAuth(2)
  @Get()
  getStats() {
    return this.statsService.getStats();
  }
}
