import { IsEnum, IsNumberString, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountType } from '@app/database';

export class DepositDto {
  /** Target savings account type (REGULAR_SAVINGS, MINOR_SAVINGS, TIME_DEPOSIT). */
  @ApiProperty({
    description:
      'Target savings account type (REGULAR_SAVINGS, MINOR_SAVINGS, TIME_DEPOSIT)',
    enum: AccountType,
    example: AccountType.REGULAR_SAVINGS,
  })
  @IsEnum(AccountType)
  accountType: AccountType;

  /** Deposit amount in ETB, transported as a string to preserve BigNumber precision. */
  @ApiProperty({
    description:
      'Deposit amount in ETB, transported as a string to preserve BigNumber precision',
    example: '1000',
  })
  @IsNumberString()
  amount: string;

  /** Optional client-supplied idempotency key; duplicate referenceId is rejected (409). */
  @ApiPropertyOptional({
    description:
      'Optional client-supplied idempotency key; duplicate referenceId is rejected (409)',
    example: 'DEP-2024-000123',
  })
  @IsOptional()
  @IsString()
  referenceId?: string;

  /** Staff-only: member receiving this deposit. Members may deposit only to themselves. */
  @ApiPropertyOptional({ example: '2101-001' })
  @IsOptional()
  @IsString()
  memberCode?: string;
}
