import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { WordsLanguageEntity } from '@entities';

@Module({
  imports: [TypeOrmModule.forFeature([WordsLanguageEntity])],
})
export class WordsLanguageModule {}
