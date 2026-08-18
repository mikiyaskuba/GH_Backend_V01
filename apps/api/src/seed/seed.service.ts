import { Injectable, OnApplicationBootstrap, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import {
  MemberEntity,
  AccountEntity,
  MemberStatus,
  MemberRole,
  AccountType,
  LoanProductEntity,
  LoanProductType,
  ChartOfAccountEntity,
  ChartOfAccountType,
} from '@app/database';
import BigNumber from 'bignumber.js';

const SALT_ROUNDS = 12;

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(LoanProductEntity)
    private readonly productRepo: Repository<LoanProductEntity>,
    @InjectRepository(ChartOfAccountEntity)
    private readonly coaRepo: Repository<ChartOfAccountEntity>,
  ) {}

  async onApplicationBootstrap() {
    try {
      await this.seedSystemAccounts();
      await this.seedLoanProducts();
      await this.seedChartOfAccounts();
      await this.seedDemoMembers();
    } catch (error) {
      this.logger.error('Failed to seed initial demo data:', error);
    }
  }

  private async seedSystemAccounts() {
    // Ensure system admin placeholder exists for system-level accounts
    let systemUser = await this.memberRepo.findOne({ where: { memberCode: 'SYSTEM' } });
    if (!systemUser) {
      systemUser = this.memberRepo.create({
        memberCode: 'SYSTEM',
        firstName: 'System',
        fatherName: 'Internal',
        grandFatherName: 'Ledger',
        phoneNumber: '+251900000001',
        kebeleOrFaydaId: 'SYSTEM-INTERNAL',
        status: MemberStatus.ACTIVE,
        role: MemberRole.SYSTEM_ADMIN,
      });
      systemUser = await this.memberRepo.save(systemUser);
    }

    const systemAccounts = [
      { number: '1000-CASH-DRAWER', type: AccountType.CASH_DRAWER },
      { number: '1000-CASH-AND-BANK', type: AccountType.CASH_AND_BANK },
      { number: '1000296007227-CBE', type: AccountType.BANK_CBE },
      { number: '0003310110901-AHADU', type: AccountType.BANK_AHADU },
      { number: '0790953930301-WAGGAGEN', type: AccountType.BANK_WAGGAGEN },
      { number: '4000-INTEREST-INCOME', type: AccountType.INTEREST_INCOME },
      { number: '4100-FEE-INCOME-SERVICE', type: AccountType.FEE_INCOME_SERVICE },
      { number: '4200-REG-FEE-INCOME', type: AccountType.REGISTRATION_FEE_INCOME },
      { number: '4300-PENALTY-INCOME', type: AccountType.PENALTY_INCOME },
      { number: '5000-INTEREST-EXPENSE', type: AccountType.INTEREST_EXPENSE },
      { number: '2100-TAX-PAYABLE', type: AccountType.TAX_PAYABLE },
      { number: '2200-INSURANCE-FUND', type: AccountType.INSURANCE_FUND },
      { number: '2300-DIVIDEND-PAYABLE', type: AccountType.DIVIDEND_PAYABLE },
    ];

    for (const acc of systemAccounts) {
      const exists = await this.accountRepo.findOne({ where: { accountNumber: acc.number } });
      if (!exists) {
        const entity = this.accountRepo.create({
          member: systemUser,
          accountNumber: acc.number,
          accountType: acc.type,
        });
        await this.accountRepo.save(entity);
      }
    }
  }

  private async seedLoanProducts() {
    const products = [
      {
        productType: LoanProductType.BUSINESS_STARTUP,
        name: 'Business Startup Loan',
        description: 'Initial capital for new businesses. Requires business plan and standard pre-savings threshold.',
        maxAmount: new BigNumber(500000),
        maxTenureMonths: 36,
        preSavingsPercentage: new BigNumber('0.25'),
        requiresBusinessPlan: true,
        requiresPropertyProof: false,
      },
      {
        productType: LoanProductType.BUSINESS_EXPANSION,
        name: 'Business Expansion Loan',
        description: 'Growing existing businesses. Requires 1-year financial history.',
        maxAmount: new BigNumber(1200000),
        maxTenureMonths: 60,
        preSavingsPercentage: new BigNumber('0.25'),
        requiresBusinessPlan: true,
        requiresPropertyProof: false,
      },
      {
        productType: LoanProductType.EDUCATION,
        name: 'Education Loan',
        description: 'School fees and university tuition. Requires admission letter.',
        maxAmount: new BigNumber(300000),
        maxTenureMonths: 24,
        preSavingsPercentage: new BigNumber('0.25'),
        requiresBusinessPlan: false,
        requiresPropertyProof: false,
      },
      {
        productType: LoanProductType.MEDICAL,
        name: 'Medical Loan',
        description: 'Hospital bills, surgery, medication with priority processing.',
        maxAmount: new BigNumber(200000),
        maxTenureMonths: 24,
        preSavingsPercentage: new BigNumber('0.25'),
        requiresBusinessPlan: false,
        requiresPropertyProof: false,
      },
      {
        productType: LoanProductType.SOCIAL_SERVICE,
        name: 'Social Service Loan',
        description: 'Funeral, birth, and religious ceremonies.',
        maxAmount: new BigNumber(150000),
        maxTenureMonths: 12,
        preSavingsPercentage: new BigNumber('0.25'),
        requiresBusinessPlan: false,
        requiresPropertyProof: false,
      },
      {
        productType: LoanProductType.HOME_APPLIANCE,
        name: 'Home Appliance Loan',
        description: 'Purchase of household equipment with item quotation.',
        maxAmount: new BigNumber(250000),
        maxTenureMonths: 24,
        preSavingsPercentage: new BigNumber('0.25'),
        requiresBusinessPlan: false,
        requiresPropertyProof: false,
      },
      {
        productType: LoanProductType.HOME_RENOVATION,
        name: 'Home Renovation Loan',
        description: 'Residential property improvement. Requires property ownership proof.',
        maxAmount: new BigNumber(800000),
        maxTenureMonths: 48,
        preSavingsPercentage: new BigNumber('0.25'),
        requiresBusinessPlan: false,
        requiresPropertyProof: true,
      },
      {
        productType: LoanProductType.CONDOMINIUM_PREPAYMENT,
        name: 'Condominium Prepayment Loan',
        description: 'Down payment for condominium units. Extended terms up to 9 years.',
        maxAmount: new BigNumber(1200000),
        maxTenureMonths: 108,
        preSavingsPercentage: new BigNumber('0.25'),
        requiresBusinessPlan: false,
        requiresPropertyProof: true,
      },
    ];

    for (const p of products) {
      const exists = await this.productRepo.findOne({ where: { productType: p.productType } });
      if (!exists) {
        const prod = this.productRepo.create(p);
        await this.productRepo.save(prod);
      }
    }
  }

  private async seedChartOfAccounts() {
    const accounts: Array<{
      code: string;
      name: string;
      accountType: ChartOfAccountType;
    }> = [
      // Assets
      { code: '1000', name: 'Cash & Bank', accountType: ChartOfAccountType.ASSET },
      { code: '1100', name: 'Cash Drawer', accountType: ChartOfAccountType.ASSET },
      { code: '1110', name: 'Bank – CBE', accountType: ChartOfAccountType.ASSET },
      { code: '1120', name: 'Bank – Ahadu', accountType: ChartOfAccountType.ASSET },
      { code: '1130', name: 'Bank – Waggagen', accountType: ChartOfAccountType.ASSET },
      { code: '1200', name: 'Loan Receivable', accountType: ChartOfAccountType.ASSET },
      // Liabilities
      { code: '2000', name: 'Member Savings', accountType: ChartOfAccountType.LIABILITY },
      { code: '2100', name: 'Tax Payable', accountType: ChartOfAccountType.LIABILITY },
      { code: '2200', name: 'Insurance Fund', accountType: ChartOfAccountType.LIABILITY },
      { code: '2300', name: 'Dividend Payable', accountType: ChartOfAccountType.LIABILITY },
      // Equity
      { code: '3000', name: 'Share Capital', accountType: ChartOfAccountType.EQUITY },
      // Income
      { code: '4000', name: 'Interest Income', accountType: ChartOfAccountType.INCOME },
      { code: '4100', name: 'Service Fee Income', accountType: ChartOfAccountType.INCOME },
      { code: '4200', name: 'Registration Fee Income', accountType: ChartOfAccountType.INCOME },
      { code: '4300', name: 'Penalty Income', accountType: ChartOfAccountType.INCOME },
      // Expense
      { code: '5000', name: 'Interest Expense', accountType: ChartOfAccountType.EXPENSE },
      { code: '5100', name: 'Administrative Expense', accountType: ChartOfAccountType.EXPENSE },
    ];

    for (const acc of accounts) {
      const exists = await this.coaRepo.findOne({ where: { code: acc.code } });
      if (!exists) {
        await this.coaRepo.save(this.coaRepo.create({ ...acc, isActive: true, hasHistory: false }));
      }
    }
  }

  private async seedDemoMembers() {
    const defaultPasswordHash = await bcrypt.hash('Password123!', SALT_ROUNDS);
    const adminPasswordHash = await bcrypt.hash('Admin123!', SALT_ROUNDS);

    const demoUsers = [
      {
        memberCode: '2101-042',
        firstName: 'Abebe',
        fatherName: 'Girma',
        grandFatherName: 'Tassew',
        phoneNumber: '+251911234567',
        kebeleOrFaydaId: 'FAYDA-2101-042',
        status: MemberStatus.ACTIVE,
        role: MemberRole.MEMBER,
        passwordHash: defaultPasswordHash,
        consecutiveSavingsMonths: 6,
      },
      {
        memberCode: 'ADMIN-001',
        firstName: 'System',
        fatherName: 'Administrator',
        grandFatherName: 'Gebrher',
        phoneNumber: '+251900000000',
        kebeleOrFaydaId: 'FAYDA-ADMIN-001',
        status: MemberStatus.ACTIVE,
        role: MemberRole.ADMIN,
        passwordHash: adminPasswordHash,
        consecutiveSavingsMonths: 12,
      },
      {
        memberCode: 'MGR-001',
        firstName: 'Dawit',
        fatherName: 'Kebede',
        grandFatherName: 'Manager',
        phoneNumber: '+251911000002',
        kebeleOrFaydaId: 'FAYDA-MGR-001',
        status: MemberStatus.ACTIVE,
        role: MemberRole.MANAGER,
        passwordHash: adminPasswordHash,
        consecutiveSavingsMonths: 12,
      },
      {
        memberCode: 'LO-001',
        firstName: 'Tigist',
        fatherName: 'Alemu',
        grandFatherName: 'Officer',
        phoneNumber: '+251911000003',
        kebeleOrFaydaId: 'FAYDA-LO-001',
        status: MemberStatus.ACTIVE,
        role: MemberRole.LOAN_OFFICER,
        passwordHash: adminPasswordHash,
        consecutiveSavingsMonths: 12,
      },
      {
        memberCode: 'ACC-001',
        firstName: 'Solomon',
        fatherName: 'Bekele',
        grandFatherName: 'Finance',
        phoneNumber: '+251911000004',
        kebeleOrFaydaId: 'FAYDA-ACC-001',
        status: MemberStatus.ACTIVE,
        role: MemberRole.ACCOUNTANT,
        passwordHash: adminPasswordHash,
        consecutiveSavingsMonths: 12,
      },
      {
        memberCode: 'CSH-001',
        firstName: 'Marta',
        fatherName: 'Haile',
        grandFatherName: 'Teller',
        phoneNumber: '+251911000005',
        kebeleOrFaydaId: 'FAYDA-CSH-001',
        status: MemberStatus.ACTIVE,
        role: MemberRole.CASHIER,
        passwordHash: adminPasswordHash,
        consecutiveSavingsMonths: 12,
      },
      {
        memberCode: 'AUD-001',
        firstName: 'Ermias',
        fatherName: 'Yohannes',
        grandFatherName: 'Auditor',
        phoneNumber: '+251911000006',
        kebeleOrFaydaId: 'FAYDA-AUD-001',
        status: MemberStatus.ACTIVE,
        role: MemberRole.AUDITOR,
        passwordHash: adminPasswordHash,
        consecutiveSavingsMonths: 12,
      },
      {
        memberCode: 'CHR-001',
        firstName: 'Hanna',
        fatherName: 'Tadesse',
        grandFatherName: 'Committee',
        phoneNumber: '+251911000007',
        kebeleOrFaydaId: 'FAYDA-CHR-001',
        status: MemberStatus.ACTIVE,
        role: MemberRole.COMMITTEE_CHAIR,
        passwordHash: adminPasswordHash,
        consecutiveSavingsMonths: 12,
      },
    ];

    for (const u of demoUsers) {
      let member = await this.memberRepo.findOne({ where: { memberCode: u.memberCode } });
      if (!member) {
        member = this.memberRepo.create(u);
        member = await this.memberRepo.save(member);

        // Provision Accounts
        const shaAccount = this.accountRepo.create({
          member,
          accountNumber: `${u.memberCode}-SHA`,
          accountType: AccountType.SHARE_CAPITAL,
        });

        const savAccount = this.accountRepo.create({
          member,
          accountNumber: `${u.memberCode}-SAV`,
          accountType: AccountType.REGULAR_SAVINGS,
        });

        await this.accountRepo.save([shaAccount, savAccount]);
      }
    }
  }
}
