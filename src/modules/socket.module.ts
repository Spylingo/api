import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import {
  BlockEntity,
  FriendEntity,
  RoomEntity,
  RoomWordsEntity,
  UserAchievementEntity,
  UserEntity,
  UserLanguageStatEntity,
  UserMissionEntity,
  UserWordEntity,
  UserXpEntity,
} from "@entities";
import { RedisModule } from "modules/redis.module";
import { RoomModule } from "modules/room.module";
import { AcademyModule } from "modules/academy.module";
import { SocketService } from "services/socket.service";
import { SocketGateway } from "services/socket.gateway";
import { GameService } from "services/game.service";
import { SocialService } from "services/social.service";
import { RoomListService } from "services/room-list.service";
import { RoomListController } from "controllers/room-list.controller";
import { ProgressController } from "controllers/progress.controller";
import { ProgressService } from "services/progress.service";
import { EconomyModule } from "modules/economy.module";

@Module({
  imports: [
    RedisModule,
    RoomModule,
    AcademyModule,
    EconomyModule,
    TypeOrmModule.forFeature([
      RoomEntity,
      RoomWordsEntity,
      UserEntity,
      FriendEntity,
      BlockEntity,
      UserXpEntity,
      UserAchievementEntity,
      UserMissionEntity,
      UserLanguageStatEntity,
      UserWordEntity,
    ]),
  ],
  controllers: [RoomListController, ProgressController],
  providers: [
    SocketService,
    GameService,
    SocialService,
    RoomListService,
    ProgressService,
    SocketGateway,
  ],
  exports: [SocketService, GameService, SocialService, SocketGateway],
})
export class SocketModule {}
