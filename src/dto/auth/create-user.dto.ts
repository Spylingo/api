import { IsNotEmpty, Matches, MinLength, IsDateString } from 'class-validator';
import { loginRegEx, passwordRegEx } from '@utils/constance';
import { errorMessageValidation } from '@utils/constance/errors';

export class CreateUserDto {
  @IsNotEmpty({ message: errorMessageValidation.empty('Username') })
  @Matches(loginRegEx, {
    message: errorMessageValidation.usernameUser,
  })
  username: string;

  @IsNotEmpty({ message: errorMessageValidation.empty('Password') })
  @Matches(passwordRegEx, {
    message: errorMessageValidation.passwordUser,
  })
  password: string;

  @IsNotEmpty({ message: errorMessageValidation.empty('Color') })
  @MinLength(7, { message: errorMessageValidation.min('Color', 7) })
  color: string;

  @IsNotEmpty({ message: errorMessageValidation.empty('Date') })
  @IsDateString(
    {},
    { message: errorMessageValidation.type('Date recover', 'date') },
  )
  dateRecover: Date;
}
