import { Injectable, OnApplicationBootstrap, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { MemberEntity, AccountEntity, MemberStatus, MemberRole, AccountType } from '@app/database';

const SALT_ROUNDS = 12;

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
  ) {}

  async onApplicationBootstrap() {
    try {
      await this.seedDemoMembers();
    } catch (error) {
      this.logger.error('Failed to seed initial demo data:', error);
    }
  }

  private async seedDemoMembers() {
    // Check if demo member 2101-042 exists
    let demoMember = await this.memberRepo.findOne({ where: { memberCode: '2101-042' } });

    if (!demoMember) {
      this.logger.log('Seeding demo member (2101-042 - Abebe Girma)...');
      const hash = await bcrypt.hash('Password123!', SALT_ROUNDS);

      demoMember = this.memberRepo.create({
        memberCode: '2101-042',
        firstName: 'Abebe',
        fatherName: 'Girma',
        grandFatherName: 'Tassew',
        phoneNumber: '+251911234567',
        kebeleOrFaydaId: 'FAYDA-2101-042',
        status: MemberStatus.ACTIVE,
        role: MemberRole.MEMBER,
        passwordHash: hash,
        consecutiveSavingsMonths: 5,
      });

      demoMember = await this.memberRepo.save(demoMember);

      // Provision Accounts
      const shaAccount = this.accountRepo.create({
        member: demoMember,
        accountNumber: '2101-042-SHA',
        accountType: AccountType.SHARE_CAPITAL,
      });

      const savAccount = this.accountRepo.create({
        member: demoMember,
        accountNumber: '2101-042-SAV',
        accountType: AccountType.REGULAR_SAVINGS,
      });

      await this.accountRepo.save([shaAccount, savAccount]);
      this.logger.log('Demo member 2101-042 created with initial accounts.');
    }

    // Check if demo admin ADMIN-001 exists
    let adminMember = await this.memberRepo.findOne({ where: { memberCode: 'ADMIN-001' } });
    if (!adminMember) {
      this.logger.log('Seeding demo admin (ADMIN-001)...');
      const adminHash = await bcrypt.hash('Admin123!', SALT_ROUNDS);

      adminMember = this.memberRepo.create({
        memberCode: 'ADMIN-001',
        firstName: 'System',
        fatherName: 'Admin',
        grandFatherName: 'SACCO',
        phoneNumber: '+251900000000',
        kebeleOrFaydaId: 'FAYDA-ADMIN-001',
        status: MemberStatus.ACTIVE,
        role: MemberRole.ADMIN,
        passwordHash: adminHash,
      });

      await this.memberRepo.save(adminMember);
      this.logger.log('Demo admin ADMIN-001 created.');
    }
  }
}
