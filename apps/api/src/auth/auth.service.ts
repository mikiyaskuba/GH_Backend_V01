import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { MemberEntity } from '@app/database';
import { LoginDto } from './dto/login.dto';
import { SetPasswordDto } from './dto/set-password.dto';

const SALT_ROUNDS = 12;

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    private readonly jwtService: JwtService,
  ) {}

  /**
   * Validates credentials and returns a signed JWT.
   */
  async login(dto: LoginDto): Promise<{ access_token: string; memberCode: string; role: string }> {
    // Must explicitly select passwordHash since the column has select:false
    const member = await this.memberRepo
      .createQueryBuilder('m')
      .addSelect('m.passwordHash')
      .where('m.memberCode = :code', { code: dto.memberCode })
      .getOne();

    if (!member) throw new UnauthorizedException('Invalid credentials.');
    if (!member.passwordHash) {
      throw new UnauthorizedException(
        'Account has no password set. Contact a SACCO administrator.',
      );
    }

    const isMatch = await bcrypt.compare(dto.password, member.passwordHash);
    if (!isMatch) throw new UnauthorizedException('Invalid credentials.');

    const payload = { sub: member.id, memberCode: member.memberCode, role: member.role };
    return {
      access_token: this.jwtService.sign(payload),
      memberCode: member.memberCode,
      role: member.role,
    };
  }

  /**
   * Sets (or resets) a member's password. In production this should be
   * gated behind a one-time token or OTP flow.
   * Currently accessible to STAFF/ADMIN via the auth controller.
   */
  async setPassword(memberCode: string, dto: SetPasswordDto): Promise<{ message: string }> {
    const member = await this.memberRepo.findOne({ where: { memberCode } });
    if (!member) throw new NotFoundException(`Member ${memberCode} not found.`);

    const hash = await bcrypt.hash(dto.password, SALT_ROUNDS);

    await this.memberRepo.update(member.id, { passwordHash: hash });
    return { message: `Password updated for member ${memberCode}.` };
  }
}
