import { IsString, IsNotEmpty, IsPhoneNumber, IsOptional, IsEnum, MinLength, Matches } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MemberRole } from '@app/database';

/**
 * One-step staff-user creation (access control, spec §6).
 *
 * Creates a member record with a staff role and provisions the standard
 * SHARE_CAPITAL / REGULAR_SAVINGS accounts in a single audited transaction.
 * The MEMBER role is deliberately rejected here — self-service members must
 * go through the public registration + activation flow.
 */
export class CreateStaffUserDto {
  @ApiProperty({ description: 'First name', example: 'Marta' })
  @IsString()
  @IsNotEmpty()
  firstName: string;

  @ApiProperty({ description: "Father's name", example: 'Haile' })
  @IsString()
  @IsNotEmpty()
  fatherName: string;

  @ApiProperty({ description: "Grandfather's name", example: 'Teller' })
  @IsString()
  @IsNotEmpty()
  grandFatherName: string;

  @ApiProperty({ description: 'Phone number in Ethiopian format', example: '+251911000008' })
  @IsPhoneNumber('ET')
  phoneNumber: string;

  @ApiPropertyOptional({
    description: 'Kebele ID or Fayda ID number',
    example: 'FAYDA-CSH-002',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  kebeleOrFaydaId?: string;

  @ApiProperty({
    description: 'Initial password. Must contain uppercase, lowercase, number, and special character.',
    example: 'StaffPass123!',
  })
  @IsString()
  @MinLength(8)
  @Matches(/[a-z]/)
  @Matches(/[A-Z]/)
  @Matches(/\d/)
  @Matches(/[^A-Za-z0-9]/)
  password: string;

  @ApiProperty({
    description: 'Staff role to assign (MEMBER is rejected here)',
    enum: MemberRole,
    example: MemberRole.CASHIER,
  })
  @IsEnum(MemberRole)
  role: MemberRole;
}
