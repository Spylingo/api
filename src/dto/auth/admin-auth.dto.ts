import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";

export class AdminLoginDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  username: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  password: string;
}

export class AdminTicketDto {
  @IsString()
  @IsNotEmpty()
  ticket: string;
}

export class AdminTotpDto extends AdminTicketDto {
  @IsOptional()
  @IsString()
  @MaxLength(10)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  backupCode?: string;

  @IsOptional()
  @IsBoolean()
  trust?: boolean;
}

export class AdminTotpConfirmDto extends AdminTicketDto {
  @IsString()
  @MaxLength(10)
  code: string;
}
