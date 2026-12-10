import { ArrayMaxSize, ArrayMinSize, Equals, IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from "class-validator";

export class UpdateLeavePolicyDto {
  @IsOptional() @IsIn(["PROGRESSIVE_16_17_18"])
  entitlementSchedule?: "PROGRESSIVE_16_17_18";

  @IsOptional() @IsInt() @Equals(2)
  expirationYears?: 2;

  @IsOptional() @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true })
  weeklyRestDays?: number[];

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @IsIn(["DEPARTMENT", "HR", "FINAL"], { each: true })
  approvalStages?: ("DEPARTMENT" | "HR" | "FINAL")[];
}

export class UpsertHolidayDto {
  @IsString() @MinLength(2) @MaxLength(100)
  name!: string;

  @IsString() @MaxLength(20)
  dateEt!: string;
}
