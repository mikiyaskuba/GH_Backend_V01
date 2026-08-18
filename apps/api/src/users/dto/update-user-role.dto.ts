import { IsEnum } from 'class-validator';
import { MemberRole } from '@app/database';

export class UpdateUserRoleDto {
  @IsEnum(MemberRole, { message: 'role must be a valid MemberRole' })
  role: MemberRole;
}
