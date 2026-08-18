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
import { MemberEntity, MemberRole, NotificationChannel } from '@app/database';
import { NotificationsService } from '../notifications/notifications.service';
import { LoginDto } from './dto/login.dto';
import { SetPasswordDto } from './dto/set-password.dto';

const SALT_ROUNDS = 12;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
const OTP_TTL_MINUTES = 5;

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    private readonly jwtService: JwtService,
    private readonly notificationsService: NotificationsService,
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
    const expiresIn = member.role === MemberRole.CASHIER ? '15m' : '30m';
    return {
      access_token: this.jwtService.sign(payload, { expiresIn }),
      memberCode: member.memberCode,
      role: member.role,
      expires_in: member.role === MemberRole.CASHIER ? 900 : 1800,
    };
  }

  /**
   * Sets (or resets) a member's password with password policy enforcement.
   */
  async setPassword(memberCode: string, dto: SetPasswordDto): Promise<{ message: string }> {
    const member = await this.memberRepo.findOne({ where: { memberCode } });
    if (!member) throw new NotFoundException(`Member ${memberCode} not found.`);

    if (!this.isStrongPassword(dto.password)) {
      throw new BadRequestException(
        'Password must be at least 8 characters and include uppercase, lowercase, number, and special character.',
      );
    }

    const hash = await bcrypt.hash(dto.password, SALT_ROUNDS);

    await this.memberRepo.update(member.id, { passwordHash: hash, failedLoginAttempts: 0, lockedUntil: null });
    return { message: `Password updated for member ${memberCode}.` };
  }

  async requestPasswordReset(phoneNumber: string): Promise<{ message: string; expiresInMinutes: number }> {
    const member = await this.memberRepo.findOne({ where: { phoneNumber } });
    if (!member) throw new NotFoundException('Member with this phone number not found.');

    // Generate a fresh 6-digit OTP on every request (previous code is invalidated)
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expires = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

    await this.memberRepo.update(member.id, {
      otpCode: otp,
      otpExpiresAt: expires,
    });

    // Deliver through the simulated SMS adapter, which persists the message to
    // the `notifications` table (visible in the admin console) and logs it.
    // Swap `NotificationsService.sendNotification` for a real SMS provider later
    // without changing this endpoint contract.
    await this.notificationsService.sendNotification({
      recipientMemberId: member.id,
      channel: NotificationChannel.SMS,
      body:
        `Gebrher SACCO: your password-reset verification code is ${otp}. ` +
        `It expires in ${OTP_TTL_MINUTES} minutes. Do not share this code with anyone.`,
    });

    return {
      message: 'Verification code sent to your registered phone number.',
      expiresInMinutes: OTP_TTL_MINUTES,
    };
  }

  async confirmPasswordReset(phoneNumber: string, otpCode: string, dto: SetPasswordDto): Promise<{ message: string }> {
    const member = await this.memberRepo.findOne({
      where: { phoneNumber },
      select: {
        id: true,
        memberCode: true,
        passwordHash: true,
        otpCode: true,
        otpExpiresAt: true,
      },
    });
    if (!member) throw new NotFoundException('Member with this phone number not found.');

    if (!member.otpCode || member.otpCode !== otpCode || !member.otpExpiresAt || new Date() > new Date(member.otpExpiresAt)) {
      throw new BadRequestException('Invalid or expired verification code.');
    }

    if (!this.isStrongPassword(dto.password)) {
      throw new BadRequestException(
        'Password must be at least 8 characters and include uppercase, lowercase, number, and special character.',
      );
    }

    const hash = await bcrypt.hash(dto.password, SALT_ROUNDS);

    await this.memberRepo.update(member.id, {
      passwordHash: hash,
      failedLoginAttempts: 0,
      lockedUntil: null,
      otpCode: null,
      otpExpiresAt: null,
    });

    return { message: 'Password reset successfully. You can now log in.' };
  }

  private isStrongPassword(password: string): boolean {
    return (
      password.length >= 8 &&
      /[a-z]/.test(password) &&
      /[A-Z]/.test(password) &&
      /\d/.test(password) &&
      /[^A-Za-z0-9]/.test(password)
    );
  }
}
