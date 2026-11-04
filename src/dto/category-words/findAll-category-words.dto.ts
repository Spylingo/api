import { IsOptional, IsIn } from 'class-validator';

import { FindAllPartDto } from '@utils/class';

type TByFields = 'createdAt' | 'id' | 'text';
const byFields: TByFields[] = ['createdAt', 'id', 'text'];

export class FindAllCategoryWordsDto extends FindAllPartDto {
  @IsIn(byFields)
  @IsOptional()
  sortBy?: TByFields;

  @IsIn(byFields)
  @IsOptional()
  likeBy?: TByFields;
}
