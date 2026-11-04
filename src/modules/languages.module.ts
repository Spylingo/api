import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { LanguageEntity, WordsEntity } from '@entities';
import { LanguagesController } from '@controllers';
import { LanguagesService } from '@services';

@Module({
  imports: [TypeOrmModule.forFeature([LanguageEntity, WordsEntity])],
  controllers: [LanguagesController],
  providers: [LanguagesService],
})
export class LanguagesModule {}
