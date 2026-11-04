import { CreateCategoryWordDto } from "./create-category-word.dto";
import {
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsObject,
  ValidateNested,
} from "class-validator";
import { errorMessageValidation } from "@utils/constance/errors";
import { Type } from "class-transformer";
import { Languages } from "@utils/class";

export class UpdateCategoryWordDto extends CreateCategoryWordDto {
  @IsNotEmpty({ message: errorMessageValidation.empty("Id") })
  @IsNumber({}, { message: errorMessageValidation.type("Id", "number") })
  id: number;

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
