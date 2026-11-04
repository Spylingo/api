import { Module } from "@nestjs/common";
import { RedisService } from "@services";

@Module({
  providers: [RedisService],
  exports: [RedisService], // 👈 Должен быть экспортирован!
})
export class RedisModule {}
