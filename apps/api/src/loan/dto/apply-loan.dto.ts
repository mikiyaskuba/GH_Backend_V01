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
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class GuarantorInputDto {
  @ApiProperty({
    description: 'UUID of the member acting as guarantor',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @IsUUID()
  guarantorMemberId: string;

  /** Amount (ETB) to lock from this guarantor's savings/shares */
  @ApiProperty({
    description: 'Amount (ETB) to lock from this guarantor\'s savings/shares',
    example: '5000',
  })
  @IsNumberString()
  proposedLockAmount: string;
}

export class ApplyLoanDto {
  /** Member code of the applicant */
  @ApiProperty({ description: 'Member code of the applicant', example: 'M-000001' })
  @IsString()
  @IsNotEmpty()
  memberCode: string;

  /** Requested principal amount in ETB (string for BigNumber safety) */
  @ApiProperty({
    description: 'Requested principal amount in ETB (string for BigNumber safety)',
    example: '50000',
  })
  @IsNumberString()
  principalAmount: string;

  /** Annual interest rate as a decimal, e.g. "0.12" for 12% */
  @ApiProperty({
    description: 'Annual interest rate as a decimal, e.g. "0.12" for 12%',
    example: '0.12',
  })
  @IsNumberString()
  interestRate: string;

  /** Loan tenure in months */
  @ApiProperty({
    description: 'Loan tenure in months',
    example: 12,
    minimum: 1,
    maximum: 120,
  })
  @IsInt()
  @Min(1)
  @Max(120)
  tenureMonths: number;

  @ApiProperty({
    description: 'Loan purpose / product name',
    example: 'Business Expansion',
  })
  @IsString()
  @IsNotEmpty()
  purpose: string;

  @ApiProperty({
    description: 'Guarantors for the loan',
    type: [GuarantorInputDto],
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GuarantorInputDto)
  guarantors: GuarantorInputDto[];
}
