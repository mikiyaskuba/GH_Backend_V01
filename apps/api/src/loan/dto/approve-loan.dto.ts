import { IsOptional, IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class ApproveLoanDto {
  @ApiPropertyOptional({
    description: 'Approval note recorded by the approving officer',
    example: 'Approved after appraisal visit',
  })
  @IsOptional()
  @IsString()
  approvalNote?: string;
}
