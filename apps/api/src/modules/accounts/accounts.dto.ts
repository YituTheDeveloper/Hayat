import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from "class-validator";

export class CreateAccountDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80)
  loginId?: string;

  @IsString() @Matches(/^\d{6}$/, { message: "Temporary password must be exactly six digits." })
  temporaryPassword!: string;

  @IsIn(["EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "ADMIN", "SUPER_ADMIN"])
  role!: "EMPLOYEE" | "DEPARTMENT_HEAD" | "HR_ADMIN" | "ADMIN" | "SUPER_ADMIN";

  @IsOptional() @IsUUID()
  employeeId?: string;
}

export class UpdateAccountDto {
  @IsOptional() @IsIn(["EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "ADMIN", "SUPER_ADMIN"])
  role?: "EMPLOYEE" | "DEPARTMENT_HEAD" | "HR_ADMIN" | "ADMIN" | "SUPER_ADMIN";

  @IsOptional() @IsString() @Matches(/^\d{6}$/, { message: "Temporary password must be exactly six digits." })
  temporaryPassword?: string;
}

export class AccountStatusDto { @IsBoolean() active!: boolean; }
