import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { TypeUserEntity, UserEntity } from "@entities";
import { TypeUserController } from "@controllers";
import { TypeUserService } from "@services";

@Module({
  imports: [TypeOrmModule.forFeature([TypeUserEntity, UserEntity])],
  controllers: [TypeUserController],
  providers: [TypeUserService],
})
export class TypeUserModule {}
