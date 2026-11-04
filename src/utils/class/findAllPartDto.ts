import { IsIn, IsOptional, IsString, Matches } from "class-validator";
import { IsMinStringNumber } from "@utils/helpers";
import { errorMessageValidation } from "@utils/constance/errors";

export class FindAllPartDto {
  @IsOptional()
  @IsString({ message: errorMessageValidation.type("Page", "string") })
  @Matches(/^[0-9]+$/, { message: errorMessageValidation.count("Page") })
  @IsMinStringNumber(0, { message: errorMessageValidation.min("Page", 0) })
  page?: number;

  @IsOptional()
  @IsString({ message: errorMessageValidation.type("Count", "string") })
  @Matches(/^[0-9]+$/, {
    message: errorMessageValidation.count("Count"),
  })
  @IsIn(["5", "10", "25", "50"], {
    message: errorMessageValidation.containArr("Count", "5, 10, 25, 50"),
  })
  count?: number;

  @IsOptional()
  @IsIn(["ASC", "DESC"], {
    message: errorMessageValidation.containArr("Sort way", "ASC or DESC"),
  })
  @IsString({ message: errorMessageValidation.type("Count", "string") })
  sortWay?: "ASC" | "DESC" = "ASC";

  @IsOptional()
  @IsString({ message: errorMessageValidation.type("Like", "string") })
  like?: string;
}
