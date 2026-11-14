import { Global, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import {
  AdminAuditLogEntity,
  AdminBackupCodeEntity,
  UserEntity,
} from "@entities";
import { AdminAuthController } from "@controllers";
import { AdminAuthService } from "@services";
import { RedisModule } from "modules/redis.module";

@Global()
@Module({
  imports: [
    RedisModule,
    TypeOrmModule.forFeature([UserEntity, AdminBackupCodeEntity, AdminAuditLogEntity]),
  ],
  controllers: [AdminAuthController],
  providers: [AdminAuthService],
  exports: [AdminAuthService],
})
export class AdminAuthModule {}
