import {
  IsBoolean,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";
import { errorMessageValidation } from "@utils/constance/errors";

export class CreateLanguageDto {
  @IsNotEmpty({ message: errorMessageValidation.empty("Language") })
  @IsString({ message: errorMessageValidation.type("Language", "string") })
  language: string;

  @IsNotEmpty({ message: errorMessageValidation.empty("Lang") })
  @IsString({ message: errorMessageValidation.type("Lang", "string") })
  @MaxLength(3, { message: errorMessageValidation.max("Lang", 3) })
  @MinLength(2, { message: errorMessageValidation.min("Lang", 2) })
  lang: string;

  @IsNotEmpty({ message: errorMessageValidation.empty("Show") })
  @IsBoolean({ message: errorMessageValidation.type("Show", "boolean") })
  show: boolean;
}
