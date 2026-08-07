import { IsOptional, IsString } from 'class-validator';

export class ApproveLoanDto {
  @IsOptional()
  @IsString()
  approvalNote?: string;
}
