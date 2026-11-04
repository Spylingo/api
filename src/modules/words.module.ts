import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import {
  CategoryListWordsEntity,
  CategoryWordEntity,
  LanguageEntity,
  RoomWordsEntity,
  WordsEntity,
  WordsLanguageEntity,
} from "@entities";
import { WordsController } from "@controllers";
import { WordsService } from "@services";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      WordsEntity,
      WordsLanguageEntity,
      CategoryWordEntity,
      CategoryListWordsEntity,
      LanguageEntity,
      RoomWordsEntity,
    ]),
  ],
  controllers: [WordsController],
  providers: [WordsService],
})
export class WordsModule {}
