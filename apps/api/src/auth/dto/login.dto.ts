import { IsString, IsNotEmpty } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class LoginDto {
  @ApiProperty({ description: 'Member code', example: 'M-000001' })
  @IsString()
  @IsNotEmpty()
  memberCode: string;

  @ApiProperty({
    description: 'Member password',
    example: 'secret123',
    format: 'password',
  })
  @IsString()
  @IsNotEmpty()
  password: string;
}
