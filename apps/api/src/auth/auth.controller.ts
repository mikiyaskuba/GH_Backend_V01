import {
  Controller,
  Post,
  Body,
  Param,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { SetPasswordDto } from './dto/set-password.dto';
import { Public } from './decorators/public.decorator';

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

  /** Set / reset a member's password during onboarding. */
  @Post('members/:memberCode/set-password')
  @Public()
  @ApiOperation({
    summary: 'Set / reset a member password during onboarding',
    description:
      'Allows unauthenticated self-registration password creation for a member.',
  })
  @ApiResponse({ status: 201, description: 'Password set successfully' })
  @ApiResponse({ status: 400, description: 'Password too short or member not found' })
  async setPassword(
    @Param('memberCode') memberCode: string,
    @Body() dto: SetPasswordDto,
  ) {
    return this.authService.setPassword(memberCode, dto);
  }
}
