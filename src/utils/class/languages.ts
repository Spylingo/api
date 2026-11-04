import { IsNotEmpty, IsNumber, IsString } from 'class-validator';
import { errorMessageValidation } from '@utils/constance/errors';

export class Languages {
  @IsNotEmpty({ message: errorMessageValidation.empty('Id') })
  @IsNumber({}, { message: errorMessageValidation.type('Id', 'number') })
  id: number;

  @IsNotEmpty({ message: errorMessageValidation.empty('Text') })
  @IsString({ message: errorMessageValidation.type('Text', 'string') })
  text: string;
}
