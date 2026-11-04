import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import {
  BlockEntity,
  FriendEntity,
  RoomEntity,
  RoomWordsEntity,
  UserEntity,
} from "@entities";
import { RedisModule } from "modules/redis.module";
import { RoomModule } from "modules/room.module";
import { SocketService } from "services/socket.service";
import { SocketGateway } from "services/socket.gateway";
import { GameService } from "services/game.service";
import { SocialService } from "services/social.service";
import { RoomListService } from "services/room-list.service";
import { RoomListController } from "controllers/room-list.controller";

@Module({
  imports: [
    RedisModule,
    RoomModule,
    TypeOrmModule.forFeature([
      RoomEntity,
      RoomWordsEntity,
      UserEntity,
      FriendEntity,
      BlockEntity,
    ]),
  ],
  controllers: [RoomListController],
  providers: [
    SocketService,
    GameService,
    SocialService,
    RoomListService,
    SocketGateway,
  ],
  exports: [SocketService, GameService, SocialService, SocketGateway],
})
export class SocketModule {}
