import { IsString, IsNotEmpty, IsPhoneNumber, IsOptional, IsDateString, IsBoolean, IsEnum } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EmploymentType } from '@app/database';

export class RegisterMemberDto {
  @ApiProperty({ description: 'Member first name', example: 'Abebe' })
  @IsString()
  @IsNotEmpty()
  firstName: string;

  @ApiProperty({ description: "Member's father's name", example: 'Kebede' })
  @IsString()
  @IsNotEmpty()
  fatherName: string;

  @ApiProperty({ description: "Member's grandfather's name", example: 'Alemu' })
  @IsString()
  @IsNotEmpty()
  grandFatherName: string;

  @ApiProperty({
    description: 'Phone number in Ethiopian format',
    example: '+251911223344',
  })
  @IsPhoneNumber('ET')
  phoneNumber: string;

  @ApiProperty({
    description: 'Kebele ID or Fayda ID number',
    example: 'KEB-012345',
  })
  @IsString()
  @IsNotEmpty()
  kebeleOrFaydaId: string;

  @ApiPropertyOptional({
    description: 'Employment type',
    enum: EmploymentType,
    example: EmploymentType.EMPLOYED,
  })
  @IsOptional()
  @IsEnum(EmploymentType)
  employmentType?: EmploymentType;

  @ApiPropertyOptional({ description: 'Employer name', example: 'Ethio Telecom' })
  @IsOptional()
  @IsString()
  employerName?: string;

  @ApiPropertyOptional({
    description: 'Employer address',
    example: 'Bole, Addis Ababa',
  })
  @IsOptional()
  @IsString()
  employerAddress?: string;

  @ApiPropertyOptional({
    description: 'Monthly salary in ETB',
    example: '15000',
  })
  @IsOptional()
  @IsString()
  salaryAmount?: string;

  @ApiPropertyOptional({
    description: 'Business license number (self-employed)',
    example: 'BL-88213',
  })
  @IsOptional()
  @IsString()
  businessLicenseNumber?: string;

  @ApiPropertyOptional({ description: "Spouse's full name", example: 'Sara Abebe' })
  @IsOptional()
  @IsString()
  spouseFullName?: string;

  @ApiPropertyOptional({
    description: "Spouse's phone number",
    example: '+251922334455',
  })
  @IsOptional()
  @IsString()
  spousePhoneNumber?: string;

  @ApiPropertyOptional({
    description: 'Whether spouse consent was verified',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  spouseConsentVerified?: boolean;

  @ApiPropertyOptional({
    description: 'True if the member is single',
    example: false,
  })
  @IsOptional()
  @IsBoolean()
  isSingle?: boolean;

  @ApiPropertyOptional({
    description: 'Marital status certificate date (ISO 8601)',
    example: '2023-05-12',
  })
  @IsOptional()
  @IsDateString()
  maritalStatusCertDate?: string;

  @ApiPropertyOptional({
    description: 'Member code of the referring member',
    example: 'M-000042',
  })
  @IsOptional()
  @IsString()
  referrerMemberCode?: string;

  @ApiPropertyOptional({
    description: 'Initial password (if not set later via set-password)',
    example: 'secret123',
  })
  @IsOptional()
  @IsString()
  password?: string;
}
