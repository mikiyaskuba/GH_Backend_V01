import { IsString, IsNotEmpty, Length, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class RequestPasswordResetDto {
  @ApiProperty({ example: '+251911234567', description: 'Registered member phone number' })
  @IsString()
  @IsNotEmpty()
  phoneNumber: string;
}

export class ConfirmPasswordResetDto {
  @ApiProperty({ example: '+251911234567', description: 'Registered member phone number' })
  @IsString()
  @IsNotEmpty()
  phoneNumber: string;

  @ApiProperty({ example: '123456', description: '6-digit verification code sent via SMS' })
  @IsString()
  @Length(6, 6)
  @Matches(/^\d{6}$/, { message: 'otpCode must be a 6-digit number' })
  otpCode: string;

  @ApiProperty({
    description:
      'New password: minimum 8 characters including uppercase, lowercase, number, and special character',
    example: 'NewPass123!',
    minLength: 8,
    format: 'password',
  })
  @IsString()
  @IsNotEmpty()
  password: string;
}
