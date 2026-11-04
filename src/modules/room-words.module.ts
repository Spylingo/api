import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { RoomWordsEntity, WordsLanguageEntity } from "@entities";
import { RoomWordsController } from "@controllers";
import { RoomWordsService } from "@services";

@Module({
  imports: [TypeOrmModule.forFeature([RoomWordsEntity, WordsLanguageEntity])],
  controllers: [RoomWordsController],
  providers: [RoomWordsService],
})
export class RoomWordsModule {}
