import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";
import { errorMessageValidation } from "@utils/constance/errors";

export class UpdateLanguageDto {
  @IsNotEmpty({ message: errorMessageValidation.empty("Id") })
  @IsNumber({}, { message: errorMessageValidation.type("Id", "number") })
  id: number;

  @IsOptional()
  @IsString({ message: errorMessageValidation.type("Language", "string") })
  language?: string;

  @IsOptional()
  @IsString({ message: errorMessageValidation.type("Lang", "string") })
  @MaxLength(3, { message: errorMessageValidation.max("Lang", 3) })
  @MinLength(2, { message: errorMessageValidation.min("Lang", 2) })
  lang?: string;

  @IsOptional()
  @IsBoolean({ message: errorMessageValidation.type("Show", "boolean") })
  show?: boolean;
}
