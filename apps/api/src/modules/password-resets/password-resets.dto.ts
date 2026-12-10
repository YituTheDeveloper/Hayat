import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, MaxLength } from "class-validator";

export class SubmitResetRequestDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^HH\/EMP\/\d{3,}$/)
  employeeId!: string;

  @IsIn(["TELEGRAM", "EMAIL"])
  contactMethod!: "TELEGRAM" | "EMAIL";

  @IsString() @IsNotEmpty() @MaxLength(255)
  contactAddress!: string;
}

export class ReviewResetRequestDto {
  @IsIn(["APPROVED", "REJECTED"])
  status!: "APPROVED" | "REJECTED";

  @IsString() @IsOptional() @MaxLength(1000)
  remarks?: string;
}

export class MarkRequestSentDto {
  @IsUUID()
  id!: string;
}
