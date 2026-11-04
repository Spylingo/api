import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import {
  CategoryWordEntity,
  LanguageEntity,
  WordsEntity,
  WordsLanguageEntity,
} from "@entities";
import { CategoryWordsController } from "@controllers";
import { CategoryWordsService } from "@services";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CategoryWordEntity,
      WordsEntity,
      WordsLanguageEntity,
      LanguageEntity,
    ]),
  ],
  controllers: [CategoryWordsController],
  providers: [CategoryWordsService],
})
export class CategoryWordsModule {}
