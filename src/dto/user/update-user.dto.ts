import { PartialType } from "@nestjs/mapped-types";
import {
  IsDate,
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
} from "class-validator";

import { CreateUserDto } from "./create-user.dto";
import { errorMessageValidation } from "@utils/constance/errors";
import { loginRegEx, passwordRegEx } from "@utils/constance";

export class UpdateUserDto {
  @IsNotEmpty({ message: errorMessageValidation.empty("Id") })
  @IsNumber({}, { message: errorMessageValidation.type("Id", "number") })
  id: number;

  @IsOptional()
  @Matches(loginRegEx, {
    message: errorMessageValidation.usernameUser,
  })
  username?: string;

  @IsOptional()
  @Matches(passwordRegEx, {
    message: errorMessageValidation.passwordUser,
  })
  password?: string;

  @IsOptional()
  @IsNumber({}, { message: errorMessageValidation.type("Type", "number") })
  type?: number;

  @IsOptional()
  @IsString({ message: errorMessageValidation.type("Avatar", "number") })
  avatar?: string;

  @IsOptional()
  @IsString({ message: errorMessageValidation.type("Color", "number") })
  color?: string;

  @IsOptional()
  @IsString({ message: errorMessageValidation.type("Status", "number") })
  status?: string;

  @IsOptional()
  @IsNumber({}, { message: errorMessageValidation.type("Scores", "number") })
  scores?: number;

  @IsOptional()
  @IsNumber({}, { message: errorMessageValidation.type("Wins", "number") })
  wins?: number;

  @IsOptional()
  @IsNumber({}, { message: errorMessageValidation.type("Lose", "number") })
  lose?: number;

  @IsOptional()
  @IsDateString(
    {},
    { message: errorMessageValidation.type("Date recover", "date") },
  )
  dateRecover?: Date;
}
