import { IsOptional, IsIn } from "class-validator";

import { FindAllPartDto } from "@utils/class";

type TByFields = "color" | "createdAt" | "id" | "room";
const byFields: TByFields[] = ["color", "createdAt", "id", "room"];

export class FindAllTeamDto extends FindAllPartDto {
  @IsIn(byFields)
  @IsOptional()
  sortBy?: TByFields;

  @IsIn(byFields)
  @IsOptional()
  likeBy?: TByFields;
}
