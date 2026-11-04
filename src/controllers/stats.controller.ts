import { Controller, Get } from "@nestjs/common";

import { StatsService } from "@services";
import { Auth } from "@middleware";

@Controller("stats")
export class StatsController {
  constructor(private readonly statsService: StatsService) {}

  @Auth(2)
  @Get()
  getStats() {
    return this.statsService.getStats();
  }
}
