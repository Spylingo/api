import { IsOptional, IsIn } from 'class-validator';

import { FindAllPartDto } from '@utils/class';

type TByFields = 'createdAt' | 'id' | 'languages' | 'categories' | 'identifier';
const byFields: TByFields[] = [
  'createdAt',
  'id',
  'languages',
  'categories',
  'identifier',
];

export class FindAllWordDto extends FindAllPartDto {
  @IsIn(byFields)
  @IsOptional()
  sortBy?: TByFields;

  @IsIn(byFields)
  @IsOptional()
  likeBy?: TByFields;
}
