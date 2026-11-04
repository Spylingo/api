import { Module } from "@nestjs/common";
import { SocketModule } from "modules/socket.module";
import { TypeOrmModule } from "@nestjs/typeorm";

import { FriendEntity, RequestFriendEntity, UserEntity } from "@entities";
import { BlockEntity } from "entities/block.etity";
import { BlockController } from "controllers/block.controller";
import { BlockService } from "services/block.service";
import { JwtModule } from "@nestjs/jwt";

@Module({
  imports: [
    SocketModule,
    TypeOrmModule.forFeature([
      UserEntity,
      BlockEntity,
      FriendEntity,
      RequestFriendEntity,
    ]),
    JwtModule.register({
      global: true,
      secretOrPrivateKey: process.env.PRIVATE_KEY,
      signOptions: { expiresIn: "30d" },
    }),
  ],
  controllers: [BlockController],
  providers: [BlockService],
  exports: [],
})
export class BlockModule {}
