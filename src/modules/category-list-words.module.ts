import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CategoryListWordsEntity } from '@entities';

@Module({
  imports: [TypeOrmModule.forFeature([CategoryListWordsEntity])],
})
export class CategoryListWordsModule {}
