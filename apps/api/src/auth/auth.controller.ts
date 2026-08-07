import {
  Controller,
  Post,
  Body,
  Param,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { SetPasswordDto } from './dto/set-password.dto';
import { Public } from './decorators/public.decorator'; // ✅ Corrected

@Controller('auth')
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /** Authenticate and receive a JWT bearer token. */
  @Post('login')
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  /** Set / reset a member's password during onboarding. */
  @Post('members/:memberCode/set-password')
  @Public() // ✅ Allows unauthenticated self-registration password creation
  async setPassword(
    @Param('memberCode') memberCode: string,
    @Body() dto: SetPasswordDto,
  ) {
    return this.authService.setPassword(memberCode, dto);
  }
}