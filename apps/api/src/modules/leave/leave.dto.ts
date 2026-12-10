import { IsIn, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from "class-validator";

export class CreateLeaveRequestDto {
  @IsOptional() @IsUUID()
  employeeId?: string;

  @IsString() @Matches(/^\d{4,}-\d{2}-\d{2}$/)
  startDateEt!: string;

  /** First day back at work; the requested leave ends on the previous day. */
  @IsString() @Matches(/^\d{4,}-\d{2}-\d{2}$/)
  returnDateEt!: string;

  @IsString() @MinLength(4) @MaxLength(1000)
  reason!: string;
}

export class ReviewLeaveRequestDto {
  @IsIn(["APPROVE", "REJECT"])
  decision!: "APPROVE" | "REJECT";

  @IsOptional() @IsString() @MaxLength(1000)
  remarks?: string;
}

export class CancelLeaveRequestDto {
  @IsString() @MinLength(3) @MaxLength(1000)
  reason!: string;
}

export class AdjustLeaveAllocationDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(-365) @Max(365)
  amountDays!: number;

  @IsString() @MinLength(4) @MaxLength(1000)
  reason!: string;
}
