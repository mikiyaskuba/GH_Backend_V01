import { IsString, IsNotEmpty, IsPhoneNumber, IsOptional, IsDateString, IsBoolean, IsEnum, MinLength, Matches } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EmploymentType, MemberRole } from '@app/database';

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

  @ApiPropertyOptional({
    description: 'Phone number in Ethiopian format',
    example: '+251911223344',
  })
  @IsPhoneNumber('ET')
  phoneNumber: string;

  @ApiProperty({
    description: 'Kebele ID or Fayda ID number',
    example: 'KEB-012345',
  })
  @IsOptional()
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

  @ApiProperty({
    description: 'Initial password. Must contain uppercase, lowercase, number, and special character.',
    example: 'SecurePassword123!',
  })
  @IsString()
  @MinLength(8)
  @Matches(/[a-z]/)
  @Matches(/[A-Z]/)
  @Matches(/\d/)
  @Matches(/[^A-Za-z0-9]/)
  password?: string;

  @ApiPropertyOptional({
    description:
      'Role to assign at registration. Defaults to MEMBER. SYSTEM_ADMIN cannot be self-assigned — it is reserved for seed/bootstrap accounts.',
    enum: MemberRole,
    example: MemberRole.MEMBER,
  })
  @IsOptional()
  @IsEnum(MemberRole)
  role?: MemberRole;
}
