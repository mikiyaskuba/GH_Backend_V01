import { IsString, IsNotEmpty, IsNumberString, IsInt, Min, Max, IsOptional } from 'class-validator';

/**
 * Member self-service loan request DTO.
 * Used by the mobile app (MEMBER role) to submit a loan application.
 * Unlike ApplyLoanDto, this does NOT require guarantor UUIDs — the member
 * provides a guarantor member code and the backend resolves it to a UUID.
 * A STAFF/ADMIN will then review and formally create the ApplyLoanDto record.
 */
export class RequestLoanDto {
  /** Requested principal amount in ETB */
  @IsNumberString()
  principalAmount: string;

  /** Loan tenure in months (1 – 108) */
  @IsInt()
  @Min(1)
  @Max(108)
  tenureMonths: number;

  /** Loan purpose / product name (e.g. "Personal", "Business Expansion") */
  @IsString()
  @IsNotEmpty()
  purpose: string;

  /** Optional guarantor member code (resolved by backend) */
  @IsOptional()
  @IsString()
  guarantorMemberCode?: string;
}
