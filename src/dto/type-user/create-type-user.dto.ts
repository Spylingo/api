import {
  IsNotEmpty,
  IsNumber,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";
import { errorMessageValidation } from "@utils/constance/errors";

export class CreateTypeUserDto {
  @IsNotEmpty({ message: errorMessageValidation.empty("Type") })
  @IsString({ message: errorMessageValidation.type("Type", "string") })
  @MaxLength(30, { message: errorMessageValidation.max("Type", 30) })
  @MinLength(1, { message: errorMessageValidation.min("Type", 1) })
  type: string;

  @IsNotEmpty({ message: errorMessageValidation.empty("Level") })
  @IsNumber({}, { message: errorMessageValidation.type("Level", "number") })
  level: number;
}
