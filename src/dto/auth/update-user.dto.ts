import {
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { passwordRegEx } from '@utils/constance';
import { errorMessageValidation } from '@utils/constance/errors';

export class UpdateUserDto {
  @IsNotEmpty({ message: errorMessageValidation.empty('Id') })
  @IsNumber({}, { message: errorMessageValidation.type('Id', 'number') })
  id: number;

  @IsOptional()
  @IsString({ message: errorMessageValidation.type('Status', 'string') })
  @MinLength(1, { message: errorMessageValidation.min('Status', 1) })
  status?: string;

  @IsOptional()
  @IsString({ message: errorMessageValidation.type('Username', 'string') })
  // Loose check here; the service applies the stricter rule to real accounts.
  @Matches(/^[\p{L}\p{N} _.#-]{2,30}$/u, {
    message: errorMessageValidation.usernameUser,
  })
  username?: string;

  @ValidateIf((o) => o.newPassword && o.password)
  @Matches(passwordRegEx, {
    message: errorMessageValidation.passwordUser,
  })
  password?: string;

  @ValidateIf((o) => o.newPassword && o.password)
  @Matches(passwordRegEx, {
    message: errorMessageValidation.oldPasswordUser,
  })
  newPassword?: string;

  @IsOptional()
  @IsString({ message: errorMessageValidation.type('Color', 'string') })
  @MinLength(7, { message: errorMessageValidation.min('Color', 7) })
  color?: string;

  @ValidateIf((o) => o.dateRecover && o.password)
  @IsDateString(
    {},
    { message: errorMessageValidation.type('Date recover', 'date') },
  )
  dateRecover?: Date;
}
