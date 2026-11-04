import { IsOptional, IsIn } from "class-validator";

import { FindAllPartDto } from "@utils/class";

type TByFields =
  | "username"
  | "color"
  | "scores"
  | "wins"
  | "lose"
  | "createdAt"
  | "id"
  | "type";

const byFields: TByFields[] = [
  "username",
  "color",
  "scores",
  "wins",
  "lose",
  "createdAt",
  "id",
  "type",
];

export class FindAllUserDto extends FindAllPartDto {
  @IsIn(byFields)
  @IsOptional()
  sortBy?: TByFields;

  @IsIn(byFields)
  @IsOptional()
  likeBy?: TByFields;
}
