import { IsOptional, IsIn } from 'class-validator';

import { FindAllPartDto } from '@utils/class';

type TByFields = 'language' | 'createdAt' | 'id' | 'show' | 'lang';
const byFields: TByFields[] = ['language', 'show', 'lang', 'createdAt', 'id'];

export class FindAllLanguagesDto extends FindAllPartDto {
  @IsIn(byFields)
  @IsOptional()
  sortBy?: TByFields;

  @IsIn(byFields)
  @IsOptional()
  likeBy?: TByFields;
}
