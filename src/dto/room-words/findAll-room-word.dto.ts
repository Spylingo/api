import { IsOptional, IsIn } from "class-validator";

import { FindAllPartDto } from "@utils/class";

type TByFields =
  | "type"
  | "createdAt"
  | "id"
  | "team"
  | "room"
  | "text"
  | "guess";
const byFields: TByFields[] = [
  "type",
  "createdAt",
  "id",
  "team",
  "room",
  "text",
  "guess",
];

export class FindAllRoomWordDto extends FindAllPartDto {
  @IsIn(byFields)
  @IsOptional()
  sortBy?: TByFields;

  @IsIn(byFields)
  @IsOptional()
  likeBy?: TByFields;
}
