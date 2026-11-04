import { PartialType } from '@nestjs/mapped-types';
import { CreateTypeUserDto } from './create-type-user.dto';
import { IsNotEmpty, IsNumber } from 'class-validator';
import { errorMessageValidation } from '@utils/constance/errors';

export class UpdateTypeUserDto extends PartialType(CreateTypeUserDto) {
  @IsNotEmpty({ message: errorMessageValidation.empty('Id') })
  @IsNumber({}, { message: errorMessageValidation.type('Id', 'number') })
  id: number;
}
