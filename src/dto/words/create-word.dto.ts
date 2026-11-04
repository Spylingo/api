import {
  IsArray,
  ArrayMinSize,
  ValidateNested,
  IsObject,
  IsNumber,
  IsNotEmpty,
  IsString,
  IsBoolean,
  ValidateIf,
  IsOptional,
  MaxLength,
} from "class-validator";
import { Type } from "class-transformer";
import { errorMessageValidation } from "@utils/constance/errors";
import { Languages } from "@utils/class/languages";

export class CreateWordDto {
  @IsNotEmpty({ message: errorMessageValidation.empty("Lang") })
  @IsBoolean({ message: errorMessageValidation.type("Lang", "boolean") })
  lang: boolean;

  @IsOptional()
  @ValidateIf((o) => !!o.lang)
  @IsString({ message: errorMessageValidation.type("Identifier", "string") })
  @MaxLength(50, { message: errorMessageValidation.max("Identifier", 50) })
  identifier?: string;

  @IsOptional()
  @ValidateIf((o) => !o.lang)
  @IsArray({ message: errorMessageValidation.type("Category list", "array") })
  @IsNumber(
    {},
    {
      each: true,
      message: errorMessageValidation.type("Category list", "number"),
    },
  )
  categories?: number[];

  @IsNotEmpty({ message: errorMessageValidation.empty("Languages") })
  @IsArray({ message: errorMessageValidation.type("Languages", "array") })
  @IsObject({ each: true })
  @ArrayMinSize(1, {
    message: errorMessageValidation.min("Languages", 1),
  })
  @ValidateNested({
    message: errorMessageValidation.arrayParams("Languages params"),
    each: true,
  })
  @Type(() => Languages)
  languages: Languages[];
}
