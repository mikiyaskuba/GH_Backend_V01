import { IsNumberString, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class RepayLoanDto {
  /** Total repayment amount in ETB (string to preserve BigNumber precision) */
  @ApiProperty({
    description: 'Total repayment amount in ETB (string to preserve BigNumber precision)',
    example: '2500',
  })
  @IsNumberString()
  amount: string;

  @ApiPropertyOptional({
    description: 'Optional client-supplied reference / receipt id',
    example: 'REF-2024-0001',
  })
  @IsOptional()
  @IsString()
  referenceId?: string;
}
