import { Global, Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { TypeOrmModule } from "@nestjs/typeorm";

import {
  BlockEntity,
  FriendEntity,
  TypeUserEntity,
  UserEntity,
} from "@entities";
import { AuthController } from "@controllers";
import { AuthService, AuthSessionService } from "@services";
import { BlockModule } from "modules/block.module";
import { FriendModule } from "modules/friend.module";
import { SocketModule } from "modules/socket.module";

@Global()
@Module({
  imports: [
    SocketModule,
    TypeOrmModule.forFeature([
      UserEntity,
      TypeUserEntity,
      BlockEntity,
      FriendEntity,
    ]),
    JwtModule.register({
      global: true,
      secretOrPrivateKey: process.env.PRIVATE_KEY,
      
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, AuthSessionService],
  exports: [JwtModule, AuthSessionService],
})
export class AuthModule {}
