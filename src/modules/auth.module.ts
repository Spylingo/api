import { Global, Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { TypeOrmModule } from "@nestjs/typeorm";

import {
  BlockEntity,
  EmailCodeEntity,
  EmailSendLogEntity,
  FriendEntity,
  TypeUserEntity,
  UserEntity,
} from "@entities";
import { AuthController } from "@controllers";
import {
  AccountService,
  AuthService,
  AuthSessionService,
  EmailCodeService,
  GoogleAuthService,
  MailService,
  TurnstileService,
} from "@services";
import { BlockModule } from "modules/block.module";
import { FriendModule } from "modules/friend.module";
import { SocketModule } from "modules/socket.module";
import { RedisModule } from "modules/redis.module";

@Global()
@Module({
  imports: [
    SocketModule,
    RedisModule,
    TypeOrmModule.forFeature([
      UserEntity,
      TypeUserEntity,
      BlockEntity,
      FriendEntity,
      EmailCodeEntity,
      EmailSendLogEntity,
    ]),
    JwtModule.register({
      global: true,
      secretOrPrivateKey: process.env.PRIVATE_KEY,
      
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthSessionService,
    AccountService,
    EmailCodeService,
    MailService,
    TurnstileService,
    GoogleAuthService,
  ],
  exports: [JwtModule, AuthSessionService, MailService],
})
export class AuthModule {}
