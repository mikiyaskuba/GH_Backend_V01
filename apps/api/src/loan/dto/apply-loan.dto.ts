import {
  IsString,
  IsNotEmpty,
  IsNumberString,
  IsInt,
  IsArray,
  ValidateNested,
  Min,
  Max,
  IsUUID,
} from 'class-validator';
import { Type } from 'class-transformer';

export class GuarantorInputDto {
  @IsUUID()
  guarantorMemberId: string;

  /** Amount (ETB) to lock from this guarantor's savings/shares */
  @IsNumberString()
  proposedLockAmount: string;
}

export class ApplyLoanDto {
  /** Member code of the applicant */
  @IsString()
  @IsNotEmpty()
  memberCode: string;

  /** Requested principal amount in ETB (string for BigNumber safety) */
  @IsNumberString()
  principalAmount: string;

  /** Annual interest rate as a decimal, e.g. "0.12" for 12% */
  @IsNumberString()
  interestRate: string;

  /** Loan tenure in months */
  @IsInt()
  @Min(1)
  @Max(120)
  tenureMonths: number;

  @IsString()
  @IsNotEmpty()
  purpose: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GuarantorInputDto)
  guarantors: GuarantorInputDto[];
}
