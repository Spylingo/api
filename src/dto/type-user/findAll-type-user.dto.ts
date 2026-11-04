import { IsOptional, IsIn } from "class-validator";

import { FindAllPartDto } from "@utils/class";

type TByFields = "type" | "createdAt" | "id" | "level";
const byFields: TByFields[] = ["type", "createdAt", "id", "level"];

export class FindAllTypeUserDto extends FindAllPartDto {
  @IsIn(byFields)
  @IsOptional()
  sortBy?: TByFields;

  @IsIn(byFields)
  @IsOptional()
  likeBy?: TByFields;
}
