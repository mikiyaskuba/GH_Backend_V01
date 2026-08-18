import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  ValidationPipe,
  UsePipes,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { UsersService } from './users.service';
import { CreateStaffUserDto } from './dto/create-staff-user.dto';
import { UpdateUserRoleDto } from './dto/update-user-role.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MemberEntity, MemberRole, SaccoPermission } from '@app/database';

@ApiTags('users')
@Controller('users')
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  /**
   * Create a staff user in one step (access control, spec §6).
   *
   * Registers a member with the chosen staff role and provisions the standard
   * share/savings accounts inside a single audited transaction.
   */
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles(MemberRole.SYSTEM_ADMIN, MemberRole.ADMIN)
  @RequirePermissions(SaccoPermission.USERS_MANAGE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Create a staff user in one step',
    description: 'Registers a member with a staff role and provisions share/savings accounts in one audited transaction.',
  })
  @ApiResponse({ status: 201, description: 'Staff user created' })
  @ApiResponse({ status: 400, description: 'Invalid role or password policy' })
  @ApiResponse({ status: 403, description: 'Requires SYSTEM_ADMIN or ADMIN with users.manage permission' })
  @ApiResponse({ status: 409, description: 'Phone number or Fayda/Kebele ID already in use' })
  async createUser(
    @Body() dto: CreateStaffUserDto,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.usersService.createStaffUser(dto, {
      id: currentUser.id,
      role: currentUser.role,
    });
  }

  /**
   * List staff users and their roles (access control, spec §6).
   */
  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.SYSTEM_ADMIN, MemberRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List staff users and their roles', description: 'Access control (spec §6).' })
  @ApiResponse({ status: 200, description: 'List of staff users with roles' })
  @ApiResponse({ status: 403, description: 'Requires SYSTEM_ADMIN or ADMIN role' })
  async listUsers() {
    return this.usersService.listUsers();
  }

  /**
   * Change a user's role (access control, spec §6).
   */
  @Put(':memberCode/role')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.SYSTEM_ADMIN, MemberRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Change a user's role", description: 'Access control (spec §6). Audit-logged.' })
  @ApiResponse({ status: 200, description: 'User role updated' })
  @ApiResponse({ status: 400, description: 'Cannot change your own role' })
  @ApiResponse({ status: 403, description: 'Requires SYSTEM_ADMIN or ADMIN role' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async updateRole(
    @Param('memberCode') memberCode: string,
    @Body() dto: UpdateUserRoleDto,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.usersService.updateRole(memberCode, dto.role, {
      id: currentUser.id,
      role: currentUser.role,
    });
  }
}
