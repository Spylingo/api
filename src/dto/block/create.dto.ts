import {
  IsNotEmpty,
  Matches,
  MinLength,
  IsDateString,
  IsNumber,
} from "class-validator";
import { loginRegEx, passwordRegEx } from "@utils/constance";
import { errorMessageValidation } from "@utils/constance/errors";

export class CreateDto {
  @IsNotEmpty({ message: errorMessageValidation.empty("User") })
  @IsNumber(
    {},
    {
      message: errorMessageValidation.type("User", "number"),
    },
  )
  user: number;

  @IsNotEmpty({ message: errorMessageValidation.empty("Id") })
  @IsNumber(
    {},
    {
      message: errorMessageValidation.type("Block", "Block"),
    },
  )
  block: number;
}
