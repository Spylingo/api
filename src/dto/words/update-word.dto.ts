import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { errorMessageValidation } from "@utils/constance/errors";
import { Type } from "class-transformer";
import { Languages } from "@utils/class/languages";

export class UpdateWordDto {
  @IsNotEmpty({ message: "typeStatus can`t be empty" })
  @IsNumber({}, { message: "typeStatus must be number" })
  id: number;

  @IsBoolean({ message: errorMessageValidation.type("Lang", "boolean") })
  lang: boolean;

  @IsOptional()
  @ValidateIf((o) => !!o.lang)
  @IsString({ message: errorMessageValidation.type("Identifier", "string") })
  @MaxLength(50, { message: errorMessageValidation.max("Identifier", 50) })
  identifier: string;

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
  @ArrayMinSize(1, {
    message: errorMessageValidation.min("Category list", 1),
  })
  categories?: number[];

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
