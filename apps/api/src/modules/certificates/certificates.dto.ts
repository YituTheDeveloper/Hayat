import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from "class-validator";

export class CreateCertificateDto {
  @IsString() @MinLength(2) @MaxLength(180)
  certificateName!: string;

  @IsIn(["EDUCATION", "PROFESSIONAL_LICENSE", "CLINICAL_TRAINING", "FIRST_AID_NURSING_ANESTHESIA_LAB", "OTHER"])
  category!: "EDUCATION" | "PROFESSIONAL_LICENSE" | "CLINICAL_TRAINING" | "FIRST_AID_NURSING_ANESTHESIA_LAB" | "OTHER";

  @IsString() @MinLength(2) @MaxLength(180)
  qualificationTitle!: string;

  @IsString() @MinLength(2) @MaxLength(180)
  issuingInstitution!: string;

  @IsString() @MinLength(2) @MaxLength(180)
  issuingAuthority!: string;

  @IsString() @MinLength(1) @MaxLength(100)
  certificateNumber!: string;

  @IsString() @Matches(/^\d{4,}-\d{2}-\d{2}$/)
  issueDateEt!: string;

  @IsOptional() @IsString() @Matches(/^\d{4,}-\d{2}-\d{2}$/)
  expiresOnEt?: string;

  @IsOptional() @IsUUID()
  supersedesId?: string;
}
