import { IsNotEmpty, IsString, Matches } from "class-validator";
import { errorMessageValidation } from "@utils/constance";

export class ChartRegistrationUserDto {
  @IsNotEmpty({ message: errorMessageValidation.empty("Year") })
  @IsString({ message: errorMessageValidation.type("Year", "number") })
  @Matches(/^[0-9]+$/, {
    message: errorMessageValidation.count("Year"),
  })
  year: string;
}
