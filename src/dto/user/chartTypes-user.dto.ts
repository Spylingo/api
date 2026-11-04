import { IsNotEmpty, IsString, Matches } from "class-validator";
import { errorMessageValidation } from "@utils/constance";

export class ChartTypesUserDto {
  @IsNotEmpty({ message: errorMessageValidation.empty("Year") })
  @IsString({ message: errorMessageValidation.type("Year", "number") })
  @Matches(/^[0-9]+$/, {
    message: errorMessageValidation.count("Year"),
  })
  year: string;

  @IsNotEmpty({ message: errorMessageValidation.empty("Month") })
  @IsString({ message: errorMessageValidation.type("Month", "number") })
  @Matches(/^[0-9]+$/, {
    message: errorMessageValidation.count("Month"),
  })
  month: string;
}
