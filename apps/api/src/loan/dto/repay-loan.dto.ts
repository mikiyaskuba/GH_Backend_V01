import { IsNumberString, IsOptional, IsString } from 'class-validator';

export class RepayLoanDto {
  /** Total repayment amount in ETB (string to preserve BigNumber precision) */
  @IsNumberString()
  amount: string;

  @IsOptional()
  @IsString()
  referenceId?: string;
}
