import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from "class-validator";

export class WordRowDto {
  @IsString() @MaxLength(60) w: string;
  @IsString() @MaxLength(120) t: string;
  @IsOptional() @IsString() @MaxLength(40) topic?: string;
}

export class CreateClassDto {
  @IsString() @IsNotEmpty() @MaxLength(60) name: string;
  @IsString() @MaxLength(8) language: string;
  @IsString() @MaxLength(8) translation: string;
  @IsOptional() @IsIn(["translator", "coop"]) mode?: string;
  @IsOptional() @IsInt() wordListId?: number;
}

export class AddStudentsDto {
  @IsString() @MaxLength(20000) text: string;
}

export class CsvDto {
  @IsString() @MaxLength(200000) text: string;
}

export class CreateListDto {
  @IsString() @IsNotEmpty() @MaxLength(80) name: string;
  @IsOptional() @IsIn(["A1", "A2", "B1", "B2"]) level?: string;
  @IsString() @MaxLength(8) language: string;
  @IsString() @MaxLength(8) translation: string;
  @IsArray() @ArrayMaxSize(600) @ValidateNested({ each: true }) @Type(() => WordRowDto) words: WordRowDto[];
}

export class UpdateListDto {
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsOptional() @IsIn(["A1", "A2", "B1", "B2"]) level?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(600) @ValidateNested({ each: true }) @Type(() => WordRowDto) words?: WordRowDto[];
}

export class MissionDto {
  @IsInt() target: number;
  @IsOptional() @IsInt() wordListId?: number;
  @IsOptional() @IsIn(["translator", "coop"]) mode?: string;
}

export class JoinLookupDto {
  @IsString() @MaxLength(12) code: string;
}

export class JoinLoginDto extends JoinLookupDto {
  @IsInt() studentId: number;
  @IsString() @Matches(/^\d{4}$/) pin: string;
}

export class NickDto {
  @IsString() @MaxLength(40) nick: string;
}

export class ClassListDto {
  @IsOptional() @IsInt() wordListId?: number | null;
}
