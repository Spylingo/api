import { FindAllPartDto } from "@utils/class";
import { OmitType } from "@nestjs/mapped-types";
import { IsBoolean, IsIn, IsOptional } from "class-validator";
import { errorMessageValidation } from "@utils/constance";

type TByFields = "createdAt" | "id" | "block";
const byFields: TByFields[] = ["block", "createdAt", "id"];

export class FindAllBlockUser extends FindAllPartDto {
  @IsIn(byFields)
  @IsOptional()
  sortBy?: TByFields;

  @IsIn(byFields)
  @IsOptional()
  likeBy?: TByFields;
}
