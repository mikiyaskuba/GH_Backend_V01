import { IsString, IsNotEmpty, IsNumberString, IsInt, Min, Max, IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Member self-service loan request DTO.
 * Used by the mobile app (MEMBER role) to submit a loan application.
 * Unlike ApplyLoanDto, this does NOT require guarantor UUIDs — the member
 * provides a guarantor member code and the backend resolves it to a UUID.
 * A STAFF/ADMIN will then review and formally create the ApplyLoanDto record.
 */
export class RequestLoanDto {
  /** Requested principal amount in ETB */
  @ApiProperty({
    description: 'Requested principal amount in ETB',
    example: '50000',
  })
  @IsNumberString()
  principalAmount: string;

  /** Loan tenure in months (1 – 108) */
  @ApiProperty({
    description: 'Loan tenure in months',
    example: 12,
    minimum: 1,
    maximum: 108,
  })
  @IsInt()
  @Min(1)
  @Max(108)
  tenureMonths: number;

  /** Loan purpose / product name (e.g. "Personal", "Business Expansion") */
  @ApiProperty({
    description: 'Loan purpose / product name (e.g. "Personal", "Business Expansion")',
    example: 'Personal',
  })
  @IsString()
  @IsNotEmpty()
  purpose: string;

  /** Optional guarantor member code (resolved by backend) */
  @ApiPropertyOptional({
    description: 'Optional guarantor member code (resolved by backend)',
    example: 'M-000005',
  })
  @IsOptional()
  @IsString()
  guarantorMemberCode?: string;
}
