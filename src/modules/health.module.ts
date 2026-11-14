import { Module } from "@nestjs/common";

import { HealthController } from "@controllers";
import { HealthService } from "@services";

import { RedisModule } from "./redis.module";

@Module({
  imports: [RedisModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
