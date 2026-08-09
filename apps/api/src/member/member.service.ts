import { Injectable, BadRequestException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { MemberEntity, AccountEntity, MemberStatus, AccountType } from '@app/database';
import { RegisterMemberDto } from '../dto/register-member.dto';

@Injectable()
export class MemberService {
  constructor(
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Registers a new SACCO member and provisions initial accounts within a single DB transaction.
   */
  async registerMember(dto: RegisterMemberDto): Promise<{ member: MemberEntity; accounts: AccountEntity[] }> {
    // Check for existing phone or ID
    const existingMember = await this.memberRepo.findOne({
      where: [{ phoneNumber: dto.phoneNumber }, { kebeleOrFaydaId: dto.kebeleOrFaydaId }],
    });

    if (existingMember) {
      throw new ConflictException('A member with this phone number or Fayda/Kebele ID already exists.');
    }

    // Validate single status certificate age if applicable
    if (dto.isSingle) {
      if (!dto.maritalStatusCertDate) {
        throw new BadRequestException('Marital status certificate date is required for single applicants.');
      }
      const certDate = new Date(dto.maritalStatusCertDate);
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

      if (certDate < sixMonthsAgo) {
        throw new BadRequestException('Single status certificate is older than 6 months. Please provide a recent issue.');
      }
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Auto-generate Member Code (e.g., GEB-2026-XXXX)
      const count = await queryRunner.manager.count(MemberEntity);
      const memberCode = `GEB-2026-${String(count + 1).padStart(4, '0')}`;

      // Handle referrer if present
      let referredByMember: MemberEntity | null = null;
      if (dto.referrerMemberCode) {
        referredByMember = await queryRunner.manager.findOne(MemberEntity, {
          where: { memberCode: dto.referrerMemberCode },
        });
      }

      const plainPassword = dto.password || 'Password123!';
      const passwordHash = await bcrypt.hash(plainPassword, 12);

      const member = queryRunner.manager.create(MemberEntity, {
        memberCode,
        firstName: dto.firstName,
        fatherName: dto.fatherName,
        grandFatherName: dto.grandFatherName,
        phoneNumber: dto.phoneNumber,
        kebeleOrFaydaId: dto.kebeleOrFaydaId,
        status: MemberStatus.ACTIVE,
        passwordHash,
        maritalStatusCertDate: dto.maritalStatusCertDate ? new Date(dto.maritalStatusCertDate) : null,
        referredByMember,
      });

      const savedMember = await queryRunner.manager.save(MemberEntity, member);

      // Provision Core Accounts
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

      const savedAccounts = await queryRunner.manager.save(AccountEntity, [shareAccount, savingsAccount]);

      await queryRunner.commitTransaction();

      return {
        member: savedMember,
        accounts: savedAccounts,
      };
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async getMemberByCode(memberCode: string): Promise<MemberEntity> {
  const member = await this.memberRepo.findOne({
    where: { memberCode },
    relations: {
      referredByMember: true,
    },
  });

  if (!member) {
    throw new BadRequestException(`Member with code ${memberCode} not found.`);
  }

  return member;
}
}