import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  ValidationPipe,
  UsePipes,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { MemberService } from './member.service';
import { RegisterMemberDto } from '../dto/register-member.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MemberEntity, MemberRole } from '@app/database';
import { Public } from '../auth/decorators/public.decorator'; // Import Public decorator

@Controller('members')
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class MemberController {
  constructor(private readonly memberService: MemberService) {}

  /**
   * Register a new SACCO member (Public self-registration for mobile app).
   */
  @Post('register')
  @Public() // Exempts route from global JwtAuthGuard if enabled
  async register(@Body() dto: RegisterMemberDto) {
    return this.memberService.registerMember(dto);
  }

  /**
   * Fetch a member profile by member code.
   * - STAFF / ADMIN can look up any member.
   * - MEMBERs can only retrieve their own profile.
   */
  @Get(':code')
  @UseGuards(JwtAuthGuard)
  async getMember(
    @Param('code') code: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    if (
      currentUser.role === MemberRole.MEMBER &&
      currentUser.memberCode !== code
    ) {
      throw new ForbiddenException('You can only view your own member profile.');
    }
    return this.memberService.getMemberByCode(code);
  }
}