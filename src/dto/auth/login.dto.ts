import { IsNotEmpty, Matches } from 'class-validator';
import { loginRegEx, passwordRegEx } from '@utils/constance';
import { errorMessageValidation } from '@utils/constance/errors';

export class LoginDto {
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
}
