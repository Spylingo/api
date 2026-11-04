import { Module } from "@nestjs/common";
import { SocketModule } from "modules/socket.module";

import { FriendController } from "@controllers";
import { FriendService } from "@services";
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
      FriendEntity,
      RequestFriendEntity,
      UserEntity,
      BlockEntity,
    ]),
    JwtModule.register({
      global: true,
      secretOrPrivateKey: process.env.PRIVATE_KEY,
      signOptions: { expiresIn: "30d" },
    }),
  ],
  controllers: [FriendController],
  providers: [FriendService],
  exports: [FriendService],
})
export class FriendModule {}
