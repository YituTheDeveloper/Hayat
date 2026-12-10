import { IsEmail, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from "class-validator";

export class CreateEmployeeDto {
  @IsString() @MinLength(2) @MaxLength(180)
  fullName!: string;

  @IsString() @MaxLength(40)
  gender!: string;

  @IsString() @Matches(/^\d{4,}-\d{2}-\d{2}$/)
  employmentDateEt!: string;

  @IsUUID()
  departmentId!: string;

  @IsString() @MinLength(2) @MaxLength(120)
  profession!: string;

  @IsOptional() @IsString() @MaxLength(160)
  education?: string;

  @IsOptional() @IsString() @MaxLength(160)
  specialization?: string;

  @IsOptional() @IsString() @MaxLength(40)
  telephone?: string;
}

export class UpdateEmployeeDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(180)
  fullName?: string;

  @IsOptional() @IsString() @MaxLength(40)
  gender?: string;

  @IsOptional() @IsUUID()
  departmentId?: string;

  @IsOptional() @IsString() @MinLength(2) @MaxLength(120)
  profession?: string;

  @IsOptional() @IsString() @MaxLength(160)
  education?: string | null;

  @IsOptional() @IsString() @MaxLength(160)
  specialization?: string | null;

  @IsOptional() @IsString() @MaxLength(40)
  telephone?: string | null;

  @IsOptional() @IsIn(["ACTIVE", "ON_LEAVE", "SUSPENDED", "TERMINATED"])
  employmentStatus?: "ACTIVE" | "ON_LEAVE" | "SUSPENDED" | "TERMINATED";
}

export class EmployeeQueryDto {
  @IsOptional() @IsString() @MaxLength(100)
  q?: string;

  @IsOptional() @IsUUID()
  departmentId?: string;

  @IsOptional() @IsIn(["ACTIVE", "ON_LEAVE", "SUSPENDED", "TERMINATED"])
  employmentStatus?: "ACTIVE" | "ON_LEAVE" | "SUSPENDED" | "TERMINATED";
}
