import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import BigNumber from 'bignumber.js';
import {
  AccountEntity,
  MemberEntity,
  JournalEntryEntity,
  LedgerPostingEntity,
  AccountType,
  LoanApplicationEntity,
  LoanScheduleEntity,
  ReportConfigEntity,
} from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import { ReportsService } from './reports.service';

describe('ReportsService', () => {
  let service: ReportsService;
  let accountRepo: any;
  let memberRepo: any;
  let journalRepo: any;
  let postingRepo: any;
  let coreLedger: any;
  let dataSource: any;

  beforeEach(async () => {
    accountRepo = { find: jest.fn() };
    memberRepo = { findOne: jest.fn() };
    journalRepo = { find: jest.fn() };
    postingRepo = {
      createQueryBuilder: jest.fn().mockReturnValue({
        innerJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      }),
    };
    coreLedger = { getAccountBalance: jest.fn().mockResolvedValue(new BigNumber(0)) };
    dataSource = {};

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: getRepositoryToken(AccountEntity), useValue: accountRepo },
        { provide: getRepositoryToken(MemberEntity), useValue: memberRepo },
        { provide: getRepositoryToken(JournalEntryEntity), useValue: journalRepo },
        { provide: getRepositoryToken(LedgerPostingEntity), useValue: postingRepo },
        { provide: getRepositoryToken(LoanApplicationEntity), useValue: { find: jest.fn() } },
        { provide: getRepositoryToken(LoanScheduleEntity), useValue: { find: jest.fn() } },
        { provide: getRepositoryToken(ReportConfigEntity), useValue: { find: jest.fn(), save: jest.fn(), findOne: jest.fn(), create: jest.fn((d) => d) } },
        { provide: CoreLedgerService, useValue: coreLedger },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get<ReportsService>(ReportsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getBalanceSheet', () => {
    it('should categorize accounts into Assets, Liabilities, Equity and verify balanced condition', async () => {
      const mockAccounts = [
        { id: 'acc-1', accountNumber: 'GEB-001-LR', accountType: AccountType.LOAN_RECEIVABLE, member: { memberCode: 'GEB-001' } },
        { id: 'acc-2', accountNumber: 'GEB-001-SAV', accountType: AccountType.REGULAR_SAVINGS, member: { memberCode: 'GEB-001' } },
        { id: 'acc-3', accountNumber: 'GEB-001-SHA', accountType: AccountType.SHARE_CAPITAL, member: { memberCode: 'GEB-001' } },
      ];
      accountRepo.find.mockResolvedValue(mockAccounts);

      coreLedger.getAccountBalance.mockImplementation((id: string) => {
        if (id === 'acc-1') return Promise.resolve(new BigNumber(-5000)); // Asset balance (debit balance stored as negative)
        if (id === 'acc-2') return Promise.resolve(new BigNumber(3000));  // Liability balance (credit balance)
        if (id === 'acc-3') return Promise.resolve(new BigNumber(2000));  // Equity balance (credit balance)
        return Promise.resolve(new BigNumber(0));
      });

      const report = await service.getBalanceSheet();

      expect(report.assets.length).toBe(1);
      expect(report.liabilities.length).toBe(1);
      expect(report.equity.length).toBe(1);
      expect(report.totals.totalAssets).toBe('5000.0000');
      expect(report.totals.totalLiabilities).toBe('3000.0000');
      expect(report.totals.totalEquity).toBe('2000.0000');
      expect(report.totals.isBalanced).toBe(true);
    });
  });

  describe('getTrialBalance', () => {
    it('should compute debits and credits and verify zero-sum invariant', async () => {
      const mockAccounts = [
        { id: 'acc-1', accountNumber: 'GEB-001-SAV', accountType: AccountType.REGULAR_SAVINGS, member: { memberCode: 'GEB-001' } },
        { id: 'acc-2', accountNumber: 'GEB-001-LR', accountType: AccountType.LOAN_RECEIVABLE, member: { memberCode: 'GEB-001' } },
      ];
      accountRepo.find.mockResolvedValue(mockAccounts);

      coreLedger.getAccountBalance.mockImplementation((id: string) => {
        if (id === 'acc-1') return Promise.resolve(new BigNumber(1000));  // Credit +1000
        if (id === 'acc-2') return Promise.resolve(new BigNumber(-1000)); // Debit -1000
        return Promise.resolve(new BigNumber(0));
      });

      const report = await service.getTrialBalance();

      expect(report.totalDebits).toBe('1000.0000');
      expect(report.totalCredits).toBe('1000.0000');
      expect(report.isZeroSum).toBe(true);
    });
  });

  describe('getMemberStatement', () => {
    it('should throw NotFoundException if member code is not found', async () => {
      memberRepo.findOne.mockResolvedValue(null);

      await expect(service.getMemberStatement('UNKNOWN')).rejects.toThrow(NotFoundException);
    });

    it('should return empty entries if member has no accounts', async () => {
      memberRepo.findOne.mockResolvedValue({
        id: 'm1',
        memberCode: 'GEB-001',
        firstName: 'Abebe',
        fatherName: 'Bikila',
        grandFatherName: 'Kebede',
      });
      accountRepo.find.mockResolvedValue([]);

      const report = await service.getMemberStatement('GEB-001');

      expect(report.entries).toEqual([]);
      expect(report.runningBalance).toBe('0.0000');
    });
  });
});
