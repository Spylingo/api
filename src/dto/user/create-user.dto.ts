import {
  IsDate,
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsString,
  Matches,
} from "class-validator";
import { loginRegEx, passwordRegEx } from "@utils/constance";
import { errorMessageValidation } from "@utils/constance/errors";

export class CreateUserDto {
  @IsNotEmpty({ message: errorMessageValidation.empty("Username") })
  @Matches(loginRegEx, {
    message: errorMessageValidation.usernameUser,
  })
  username: string;

  @IsNotEmpty({ message: errorMessageValidation.empty("Password") })
  @Matches(passwordRegEx, {
    message: errorMessageValidation.passwordUser,
  })
  password: string;

  @IsNotEmpty({ message: errorMessageValidation.empty("Type") })
  @IsNumber({}, { message: errorMessageValidation.type("Type", "number") })
  type: number;

  @IsNotEmpty({ message: errorMessageValidation.empty("Date recovery") })
  @IsDateString(
    {},
    { message: errorMessageValidation.type("Date recovery", "date") },
  )
  dateRecover: Date;

  @IsNotEmpty({ message: errorMessageValidation.empty("Color") })
  @IsString({ message: errorMessageValidation.type("Color", "string") })
  color: string;

  @IsNotEmpty({ message: errorMessageValidation.empty("Status") })
  @IsString({ message: errorMessageValidation.type("Status", "string") })
  status: string;

  @IsNotEmpty({ message: errorMessageValidation.empty("Scores") })
  @IsNumber({}, { message: errorMessageValidation.type("Scores", "number") })
  scores: string;

  @IsNotEmpty({ message: errorMessageValidation.empty("Wins") })
  @IsNumber({}, { message: errorMessageValidation.type("Wins", "number") })
  wins: string;

  @IsNotEmpty({ message: errorMessageValidation.empty("Lose") })
  @IsNumber({}, { message: errorMessageValidation.type("Lose", "number") })
  lose: string;
}
