import { IsNotEmpty, IsNumber } from 'class-validator';
import { errorMessageValidation } from '@utils/constance/errors';

export class DefaultIdDto {
  @IsNotEmpty({ message: errorMessageValidation.empty('Id') })
  @IsNumber({}, { message: errorMessageValidation.type('Id', 'number') })
  id: number;
}
