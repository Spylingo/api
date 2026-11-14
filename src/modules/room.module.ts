import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import {
  CategoryWordEntity,
  LanguageEntity,
  RoomEntity,
  RoomWordsEntity,
  TeamEntity,
  UserEntity,
  WordsEntity,
} from "@entities";
import { RoomController } from "@controllers";
import { RoomService } from "@services";
import { RedisModule } from "modules/redis.module";
import { EconomyModule } from "modules/economy.module";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      RoomEntity,
      TeamEntity,
      UserEntity,
      CategoryWordEntity,
      LanguageEntity,
      WordsEntity,
      RoomWordsEntity,
    ]),
    RedisModule,
    EconomyModule,
  ],
  controllers: [RoomController],
  providers: [RoomService],
  exports: [RoomService],
})
export class RoomModule {}
