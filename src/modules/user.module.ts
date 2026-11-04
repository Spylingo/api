import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { TypeUserEntity, UserEntity } from "@entities";
import { UserController } from "@controllers";
import { ImagesService, UserService } from "@services";
import { ImagesModule } from "modules/images.module";

@Module({
  imports: [
    TypeOrmModule.forFeature([UserEntity, TypeUserEntity]),
    ImagesModule,
  ],
  controllers: [UserController],
  providers: [UserService],
})
export class UserModule {}
