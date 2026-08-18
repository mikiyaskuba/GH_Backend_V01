import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { MemberEntity, AuditLogEntity, AccountEntity, MemberRole, MemberStatus, AccountType } from '@app/database';
import { CreateStaffUserDto } from './dto/create-staff-user.dto';

export interface UserListItem {
  memberCode: string;
  fullName: string;
  phoneNumber: string;
  role: MemberRole;
  status: string;
  isTwoFactorEnabled: boolean;
  createdAt: Date;
}

/**
 * Access-control service: who holds which role, and role assignment.
 *
 * Staff users ARE members in this system — the `members.role` column is the
 * user's privilege. All mutations are append-only audit-logged (SS-045).
 */
@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    @InjectRepository(AuditLogEntity)
    private readonly auditRepo: Repository<AuditLogEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * One-step staff-user creation (spec §6).
   *
   * Registers a member with the requested staff role, provisions the standard
   * SHARE_CAPITAL / REGULAR_SAVINGS accounts, and writes an immutable audit
   * entry — all inside a single transaction. The MEMBER role is rejected:
   * self-service members must use the public registration + activation flow.
   */
  async createStaffUser(
    dto: CreateStaffUserDto,
    actor: { id: string; role: MemberRole },
  ): Promise<UserListItem> {
    if (dto.role === MemberRole.MEMBER) {
      throw new BadRequestException(
        'The MEMBER role cannot be assigned here. Self-service members must register via /members/register and be activated.',
      );
    }

    // Only include conditions with defined values — TypeORM 1.1 throws on
    // `undefined` in a where clause (would otherwise surface as a 500).
    const where: Array<{ phoneNumber?: string; kebeleOrFaydaId?: string }> = [{ phoneNumber: dto.phoneNumber }];
    if (dto.kebeleOrFaydaId) {
      where.push({ kebeleOrFaydaId: dto.kebeleOrFaydaId });
    }
    const existing = await this.memberRepo.findOne({ where });
    if (existing) {
      throw new ConflictException('A user with this phone number or Fayda/Kebele ID already exists.');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Same sequential member-code scheme as MemberService.registerMember.
      const count = await queryRunner.manager.count(MemberEntity);
      const memberCode = `2101-${String(count + 1).padStart(3, '0')}`;

      const member = queryRunner.manager.create(MemberEntity, {
        memberCode,
        firstName: dto.firstName,
        fatherName: dto.fatherName,
        grandFatherName: dto.grandFatherName,
        phoneNumber: dto.phoneNumber,
        kebeleOrFaydaId: dto.kebeleOrFaydaId || `STAFF-${memberCode}`,
        status: MemberStatus.ACTIVE,
        role: dto.role,
        passwordHash,
        consecutiveSavingsMonths: 0,
      });
      const savedMember = await queryRunner.manager.save(MemberEntity, member);

      // Provision standard accounts (mirrors MemberService.registerMember).
      const shareAccount = queryRunner.manager.create(AccountEntity, {
        member: savedMember,
        accountNumber: `${memberCode}-SHA`,
        accountType: AccountType.SHARE_CAPITAL,
      });
      const savingsAccount = queryRunner.manager.create(AccountEntity, {
        member: savedMember,
        accountNumber: `${memberCode}-SAV`,
        accountType: AccountType.REGULAR_SAVINGS,
      });
      await queryRunner.manager.save(AccountEntity, [shareAccount, savingsAccount]);

      // Append-only audit trail (SS-045).
      await queryRunner.manager.save(
        AuditLogEntity,
        queryRunner.manager.create(AuditLogEntity, {
          userId: actor.id,
          userRole: actor.role,
          action: 'USER_CREATED',
          entityName: 'Member',
          entityId: savedMember.id,
          beforeValues: null,
          afterValues: JSON.stringify({ memberCode, role: dto.role }),
        }),
      );

      await queryRunner.commitTransaction();
      return this.sanitize(savedMember);
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  private sanitize(member: MemberEntity): UserListItem {
    return {
      memberCode: member.memberCode,
      fullName: `${member.firstName} ${member.fatherName} ${member.grandFatherName}`.trim(),
      phoneNumber: member.phoneNumber,
      role: member.role,
      status: member.status,
      isTwoFactorEnabled: member.isTwoFactorEnabled,
      createdAt: member.createdAt,
    };
  }

  /** List all staff users (role != MEMBER, not soft-deleted). */
  async listUsers(): Promise<UserListItem[]> {
    const members = await this.memberRepo.find({
      where: { isDeleted: false },
      order: { createdAt: 'ASC' },
    });
    return members
      .filter((m) => m.role !== MemberRole.MEMBER)
      .map((m) => this.sanitize(m));
  }

  /**
   * Change a user's role (SYSTEM_ADMIN / ADMIN only).
   * Prevents self-demotion so an admin cannot accidentally lock themselves out.
   */
  async updateRole(
    memberCode: string,
    newRole: MemberRole,
    actor: { id: string; role: MemberRole },
  ): Promise<UserListItem> {
    const user = await this.memberRepo.findOne({ where: { memberCode } });
    if (!user || user.isDeleted) {
      throw new NotFoundException(`User ${memberCode} not found`);
    }

    if (user.id === actor.id) {
      throw new BadRequestException('You cannot change your own role (prevents accidental lockout).');
    }

    const before = { role: user.role };
    user.role = newRole;
    await this.memberRepo.save(user);

    await this.auditRepo.save(
      this.auditRepo.create({
        userId: actor.id,
        userRole: actor.role,
        action: 'USER_ROLE_CHANGED',
        entityName: 'Member',
        entityId: user.id,
        beforeValues: JSON.stringify(before),
        afterValues: JSON.stringify({ role: newRole }),
      }),
    );

    return this.sanitize(user);
  }
}
