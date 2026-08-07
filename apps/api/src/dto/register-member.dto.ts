import { IsString, IsNotEmpty, IsPhoneNumber, IsOptional, IsDateString, IsBoolean } from 'class-validator';

export class RegisterMemberDto {
  @IsString()
  @IsNotEmpty()
  firstName: string;

  @IsString()
  @IsNotEmpty()
  fatherName: string;

  @IsString()
  @IsNotEmpty()
  grandFatherName: string;

  @IsPhoneNumber('ET')
  phoneNumber: string;

  @IsString()
  @IsNotEmpty()
  kebeleOrFaydaId: string;

  @IsBoolean()
  isSingle: boolean;

  @IsOptional()
  @IsDateString()
  maritalStatusCertDate?: string;

  @IsOptional()
  @IsString()
  referrerMemberCode?: string;
}