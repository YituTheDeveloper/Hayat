import { IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

export class LoginDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  loginId!: string;

  @IsString()
  @Matches(/^\d{6}$/, { message: "Password must be exactly six digits." })
  password!: string;
}

export class ChangePasswordDto {
  @IsString() @MinLength(1) @MaxLength(200)
  currentPassword!: string;

  @IsString() @Matches(/^\d{6}$/, { message: "New password must be exactly six digits." })
  newPassword!: string;
}

export class UpdateCredentialsDto {
  @IsString() @MinLength(1) @MaxLength(200)
  currentPassword!: string;

  @IsOptional() @IsString() @MinLength(2) @MaxLength(80)
  loginId?: string;

  @IsOptional() @IsString() @Matches(/^\d{6}$/, { message: "New password must be exactly six digits." })
  newPassword?: string;
}
