import {
  Controller,
  Post,
  Body,
  Param,
  UseGuards,
  UsePipes,
  ValidationPipe,
  ForbiddenException,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { SetPasswordDto } from './dto/set-password.dto';
import { RequestPasswordResetDto, ConfirmPasswordResetDto } from './dto/password-reset.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { Roles } from './decorators/roles.decorator';
import { CurrentUser } from './decorators/current-user.decorator';
import { MemberEntity, MemberRole } from '@app/database';

@ApiTags('auth')
@Controller('auth')
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /** Authenticate and receive a JWT bearer token. */
  @Post('login')
  @ApiOperation({ summary: 'Authenticate and receive a JWT bearer token' })
  @ApiResponse({ status: 201, description: 'Returns the JWT access token and member profile' })
  @ApiResponse({ status: 401, description: 'Invalid member code or password' })
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  /**
   * Request a password-reset OTP.
   *
   * The 6-digit code is delivered through the simulated SMS gateway adapter and
   * persisted in the `notifications` table, where it is visible in the admin
   * console (no real SMS gateway is integrated yet — see plan "Open Questions").
   */
  @Post('password-reset/request')
  @ApiOperation({ summary: 'Request password reset OTP code' })
  @ApiResponse({ status: 201, description: 'OTP verification code sent via SMS' })
  @ApiResponse({ status: 404, description: 'No member with this phone number' })
  async requestReset(@Body() dto: RequestPasswordResetDto) {
    return this.authService.requestPasswordReset(dto.phoneNumber);
  }

  /** Confirm password reset with the SMS OTP and set a new password. */
  @Post('password-reset/confirm')
  @ApiOperation({ summary: 'Confirm password reset using OTP' })
  @ApiResponse({ status: 201, description: 'Password reset successful' })
  @ApiResponse({ status: 400, description: 'Invalid or expired verification code' })
  async confirmReset(@Body() dto: ConfirmPasswordResetDto) {
    return this.authService.confirmPasswordReset(dto.phoneNumber, dto.otpCode, {
      password: dto.password,
    });
  }

  /** Change a password for the authenticated user, or by an authorised administrator. */
  @Post('members/:memberCode/set-password')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.MEMBER, MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Set / reset a member password during onboarding',
    description:
      'Requires authentication. Members can change only their own password.',
  })
  @ApiResponse({ status: 201, description: 'Password set successfully' })
  @ApiResponse({ status: 400, description: 'Password too short or member not found' })
  async setPassword(
    @Param('memberCode') memberCode: string,
    @Body() dto: SetPasswordDto,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    if (
      currentUser.role === MemberRole.MEMBER &&
      currentUser.memberCode !== memberCode
    ) {
      throw new ForbiddenException('Members may only change their own password.');
    }
    return this.authService.setPassword(memberCode, dto);
  }
}
