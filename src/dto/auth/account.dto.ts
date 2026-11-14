import { Equals, IsBoolean, IsDateString, IsEmail, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { Transform } from "class-transformer";
import { NICKNAME_RE, normalizeEmail } from "../../services/account.rules";

const email = () => Transform(({ value }) => (typeof value === "string" ? normalizeEmail(value) : value));
const PASSWORD_RE = /^(?=.*\p{L})(?=.*\d).{8,100}$/u;

export class RegisterAccountDto {
  @email()
  @IsEmail()
  @MaxLength(255)
  email: string;

  @Matches(NICKNAME_RE, { message: "Nickname: 3-20 characters, letters, digits, _ and ." })
  nickname: string;

  @IsDateString()
  birthDate: string;

  @Matches(PASSWORD_RE, { message: "Password: at least 8 characters, a letter and a digit" })
  password: string;

  @IsString()
  @MinLength(7)
  @MaxLength(7)
  color: string;

  @Equals(true, { message: "Consent is required" })
  consent: true;

  @IsOptional()
  @IsString()
  turnstileToken?: string;
}

export class LoginAccountDto {
  /** email or nickname */
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  login: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  password: string;

  @IsOptional()
  @IsBoolean()
  remember?: boolean;
}

export class VerifyDto {
  @email()
  @IsEmail()
  email: string;

  @Matches(/^\d{6}$/, { message: "Code is 6 digits" })
  code: string;
}

export class ResetRequestDto {
  @IsOptional()
  @email()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  nickname?: string;

  @IsOptional()
  @IsString()
  turnstileToken?: string;
}

export class ResetVerifyDto {
  @IsOptional()
  @IsString()
  ticket?: string;

  @IsOptional()
  @email()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  nickname?: string;

  @Matches(/^\d{6}$/, { message: "Code is 6 digits" })
  code: string;
}

export class ResetCompleteDto {
  @IsNotEmpty()
  @IsString()
  ticket: string;

  @Matches(PASSWORD_RE, { message: "Password: at least 8 characters, a letter and a digit" })
  password: string;

  @IsOptional()
  @IsBoolean()
  logoutOthers?: boolean;
}

/** `/auth/login`: `login` is an email or a nickname; `username` is the old field name. */
export class SignInDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  login?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  username?: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  password: string;

  @IsOptional()
  @IsBoolean()
  remember?: boolean;
}

export class MigrateDto {
  @IsNotEmpty()
  @IsString()
  ticket: string;

  @email()
  @IsEmail()
  email: string;

  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @IsOptional()
  @IsString()
  turnstileToken?: string;
}

export class GoogleDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(4096)
  idToken: string;
}

export class GoogleCompleteDto {
  @IsNotEmpty()
  @IsString()
  ticket: string;

  @Matches(NICKNAME_RE, { message: "Nickname: 3-20 characters, letters, digits, _ and ." })
  nickname: string;

  @IsDateString()
  birthDate: string;

  @IsString()
  @MinLength(7)
  @MaxLength(7)
  color: string;

  @Equals(true, { message: "Consent is required" })
  consent: true;

  @IsOptional()
  @IsBoolean()
  newsOptIn?: boolean;
}

export class GoogleLinkDto {
  @IsNotEmpty()
  @IsString()
  ticket: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  password: string;
}
