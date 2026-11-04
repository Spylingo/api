import { Module } from "@nestjs/common";
import { SocketModule } from "modules/socket.module";

import { RequestFriendController } from "@controllers";
import { RequestFriendService } from "@services";
import { TypeOrmModule } from "@nestjs/typeorm";
import {
  BlockEntity,
  FriendEntity,
  RequestFriendEntity,
  UserEntity,
} from "@entities";
import { JwtModule } from "@nestjs/jwt";

@Module({
  imports: [
    SocketModule,
    TypeOrmModule.forFeature([
      RequestFriendEntity,
      UserEntity,
      FriendEntity,
      BlockEntity,
    ]),
    JwtModule.register({
      global: true,
      secretOrPrivateKey: process.env.PRIVATE_KEY,
      signOptions: { expiresIn: "30d" },
    }),
  ],
  controllers: [RequestFriendController],
  providers: [RequestFriendService],
  exports: [RequestFriendService],
})
export class RequestFriendModule {}
