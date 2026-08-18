import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { MemberEntity, MemberRole } from '@app/database';
import { LoginDto } from './dto/login.dto';
import { SetPasswordDto } from './dto/set-password.dto';

const SALT_ROUNDS = 12;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    private readonly jwtService: JwtService,
  ) {}

  /**
   * Validates credentials, checks lockout state, and returns a signed JWT.
   */
  async login(dto: LoginDto): Promise<{ access_token: string; memberCode: string; role: string; expires_in: number }> {
    const member = await this.memberRepo
      .createQueryBuilder('m')
      .addSelect('m.passwordHash')
      .addSelect('m.twoFactorSecret')
      .where('m.memberCode = :code', { code: dto.memberCode })
      .getOne();

    if (!member) throw new UnauthorizedException('Invalid credentials.');

    // Check account lockout status (Section 6)
    if (member.lockedUntil && new Date() < new Date(member.lockedUntil)) {
      const remainingMins = Math.ceil((new Date(member.lockedUntil).getTime() - Date.now()) / 60000);
      throw new ForbiddenException(
        `Account is locked due to consecutive failed login attempts. Please try again in ${remainingMins} minutes or contact an administrator.`,
      );
    }

    if (!member.passwordHash) {
      throw new UnauthorizedException(
        'Account has no password set. Contact a SACCO administrator.',
      );
    }

    const isMatch = await bcrypt.compare(dto.password, member.passwordHash);
    if (!isMatch) {
      const attempts = (member.failedLoginAttempts || 0) + 1;
      let lockedUntil: Date | null = null;
      if (attempts >= MAX_FAILED_ATTEMPTS) {
        lockedUntil = new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000);
      }
      await this.memberRepo.update(member.id, {
        failedLoginAttempts: attempts >= MAX_FAILED_ATTEMPTS ? 0 : attempts,
        lockedUntil,
      });

      if (lockedUntil) {
        throw new ForbiddenException(
          `Account locked for ${LOCKOUT_MINUTES} minutes due to ${MAX_FAILED_ATTEMPTS} failed attempts.`,
        );
      }
      throw new UnauthorizedException('Invalid credentials.');
    }

    // Reset failed attempts on successful login
    if (member.failedLoginAttempts > 0 || member.lockedUntil) {
      await this.memberRepo.update(member.id, {
        failedLoginAttempts: 0,
        lockedUntil: null,
      });
    }

    const payload = { sub: member.id, memberCode: member.memberCode, role: member.role };
    return {
      access_token: this.jwtService.sign(payload),
      memberCode: member.memberCode,
      role: member.role,
      expires_in: 1800, // 30 minutes in seconds per spec
    };
  }

  /**
   * Sets (or resets) a member's password with password policy enforcement.
   */
  async setPassword(memberCode: string, dto: SetPasswordDto): Promise<{ message: string }> {
    const member = await this.memberRepo.findOne({ where: { memberCode } });
    if (!member) throw new NotFoundException(`Member ${memberCode} not found.`);

    if (dto.password.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters long.');
    }

    const hash = await bcrypt.hash(dto.password, SALT_ROUNDS);

    await this.memberRepo.update(member.id, { passwordHash: hash, failedLoginAttempts: 0, lockedUntil: null });
    return { message: `Password updated for member ${memberCode}.` };
  }
}
