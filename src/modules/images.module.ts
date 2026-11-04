import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { JwtModule } from "@nestjs/jwt";

import { ImagesEntity, UserEntity } from "@entities";
import { ImagesController } from "@controllers";
import { ImagesService } from "@services";

@Module({
  imports: [
    TypeOrmModule.forFeature([UserEntity, ImagesEntity]),
    JwtModule.register({
      global: true,
      secretOrPrivateKey: process.env.PRIVATE_KEY,
      signOptions: { expiresIn: "30d" },
    }),
  ],
  controllers: [ImagesController],
  providers: [ImagesService],
  exports: [JwtModule, ImagesService],
})
export class ImagesModule {}
