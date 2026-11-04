import { IsOptional, IsIn } from 'class-validator';

import { FindAllPartDto } from '@utils/class';

type TByFields = 'createdAt' | 'id' | 'languages' | 'identifier';
const byFields: TByFields[] = ['createdAt', 'id', 'languages', 'identifier'];

export class FindTranslateWordDto extends FindAllPartDto {
  @IsIn(byFields)
  @IsOptional()
  sortBy?: TByFields;

  @IsIn(byFields)
  @IsOptional()
  likeBy?: TByFields;
}
