import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import BigNumber from 'bignumber.js';
import {
  LoanApplicationEntity,
  LoanScheduleEntity,
  GuarantorAllocationEntity,
  MemberEntity,
  AccountEntity,
  LoanStatus,
  AccountType,
  LoanProductEntity,
  JournalEntryEntity,
} from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import { LoanEligibilityService, GuarantorRulesService } from '@app/business-rules';
import { LoanService } from './loan.service';

describe('LoanService', () => {
  let service: LoanService;
  let loanAppRepo: any;
  let scheduleRepo: any;
  let guarantorAllocRepo: any;
  let memberRepo: any;
  let accountRepo: any;
  let dataSource: any;
  let coreLedger: any;
  let loanEligibilityService: any;
  let guarantorRulesService: any;
  let queryRunner: any;

  beforeEach(async () => {
    queryRunner = {
      connect: jest.fn(),
      startTransaction: jest.fn(),
      commitTransaction: jest.fn(),
      rollbackTransaction: jest.fn(),
      release: jest.fn(),
      manager: {
        find: jest.fn().mockResolvedValue([]),
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn((entity, data) => data),
        save: jest.fn((entity, data) => ({ id: 'saved-id', ...data })),
      },
    };

    loanAppRepo = {
      findOne: jest.fn(),
      create: jest.fn((data) => data),
      save: jest.fn(async (data) => ({ id: 'loan-1', ...data })),
    };
    scheduleRepo = { find: jest.fn() };
    guarantorAllocRepo = { find: jest.fn() };
    memberRepo = { findOne: jest.fn() };
    accountRepo = { find: jest.fn(), findOne: jest.fn(), save: jest.fn(), create: jest.fn((e, d) => d) };
    dataSource = { createQueryRunner: jest.fn().mockReturnValue(queryRunner) };
    coreLedger = {
      getAccountBalance: jest.fn().mockResolvedValue(new BigNumber(10000)),
      getAccountBalanceWithManager: jest.fn().mockResolvedValue(new BigNumber(10000)),
      postTransactionWithManager: jest.fn().mockResolvedValue({ id: 'tx-1' }),
    };
    loanEligibilityService = {
      evaluateEligibility: jest.fn().mockReturnValue({ isEligible: true, reasons: [] }),
    };
    guarantorRulesService = {
      validateGuarantors: jest.fn().mockReturnValue({ allValid: true, results: [] }),
      calculateProportionalRelease: jest.fn().mockReturnValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LoanService,
        { provide: getRepositoryToken(LoanApplicationEntity), useValue: loanAppRepo },
        { provide: getRepositoryToken(LoanScheduleEntity), useValue: scheduleRepo },
        { provide: getRepositoryToken(GuarantorAllocationEntity), useValue: guarantorAllocRepo },
        { provide: getRepositoryToken(MemberEntity), useValue: memberRepo },
        { provide: getRepositoryToken(AccountEntity), useValue: accountRepo },
        { provide: getRepositoryToken(LoanProductEntity), useValue: { findOne: jest.fn() } },
        { provide: getRepositoryToken(JournalEntryEntity), useValue: { createQueryBuilder: jest.fn() } },
        { provide: DataSource, useValue: dataSource },
        { provide: CoreLedgerService, useValue: coreLedger },
        { provide: LoanEligibilityService, useValue: loanEligibilityService },
        { provide: GuarantorRulesService, useValue: guarantorRulesService },
      ],
    }).compile();

    service = module.get<LoanService>(LoanService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('applyForLoan', () => {
    it('should throw BadRequestException if principal <= 0', async () => {
      await expect(
        service.applyForLoan({
          memberCode: 'GEB-2026-0001',
          principalAmount: '0',
          interestRate: '0.12',
          tenureMonths: 12,
          purpose: 'Business expansion',
          guarantors: [],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if no guarantors provided', async () => {
      await expect(
        service.applyForLoan({
          memberCode: 'GEB-2026-0001',
          principalAmount: '10000',
          interestRate: '0.12',
          tenureMonths: 12,
          purpose: 'Business expansion',
          guarantors: [],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException if member code is not found', async () => {
      memberRepo.findOne.mockResolvedValue(null);

      await expect(
        service.applyForLoan({
          memberCode: 'UNKNOWN',
          principalAmount: '10000',
          interestRate: '0.12',
          tenureMonths: 12,
          purpose: 'Business expansion',
          guarantors: [{ guarantorMemberId: 'g1', proposedLockAmount: '5000' }],
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException if applicant attempts self-guarantee', async () => {
      const member = { id: 'm1', memberCode: 'GEB-2026-0001' };
      memberRepo.findOne.mockResolvedValue(member);

      await expect(
        service.applyForLoan({
          memberCode: 'GEB-2026-0001',
          principalAmount: '10000',
          interestRate: '0.12',
          tenureMonths: 12,
          purpose: 'Business expansion',
          guarantors: [{ guarantorMemberId: 'm1', proposedLockAmount: '5000' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('disburseLoan', () => {
    it('should throw NotFoundException if loan does not exist', async () => {
      loanAppRepo.findOne.mockResolvedValue(null);
      await expect(service.disburseLoan('invalid-uuid', {} as any)).rejects.toThrow(NotFoundException);
    });

    it('should throw ConflictException if loan is not in SUBMITTED or APPROVED status', async () => {
      loanAppRepo.findOne.mockResolvedValue({
        id: 'loan-1',
        status: LoanStatus.DISBURSED,
        member: { id: 'm1' },
      });
      await expect(service.disburseLoan('loan-1', {} as any)).rejects.toThrow(ConflictException);
    });

    it('should successfully disburse loan, generate schedule, and post ledger entry', async () => {
      const loan = {
        id: 'loan-1',
        status: LoanStatus.SUBMITTED,
        principalAmount: new BigNumber(12000),
        interestRate: new BigNumber(0.12),
        tenureMonths: 12,
        purpose: 'Agriculture',
        member: { id: 'm1', memberCode: 'GEB-2026-0001' },
      };
      loanAppRepo.findOne.mockResolvedValue(loan);
      accountRepo.findOne.mockResolvedValue({ id: 'sys-account', accountNumber: 'SYS-INTEREST-INCOME' });

      queryRunner.manager.findOne.mockImplementation((entity: any, opts: any) => {
        if (opts?.where?.accountType === AccountType.REGULAR_SAVINGS) {
          return { id: 'sav-acc-1', accountType: AccountType.REGULAR_SAVINGS };
        }
        return { id: 'lr-acc-1', accountType: AccountType.LOAN_RECEIVABLE };
      });

      const result = await service.disburseLoan('loan-1', {} as any);

      expect(queryRunner.commitTransaction).toHaveBeenCalled();
      expect(coreLedger.postTransactionWithManager).toHaveBeenCalled();
      expect(result.status).toBe(LoanStatus.DISBURSED);
    });
  });

  describe('getLoanById', () => {
    it('should return loan application when found', async () => {
      const loan = { id: 'loan-1', principalAmount: '5000' };
      loanAppRepo.findOne.mockResolvedValue(loan);

      const result = await service.getLoanById('loan-1');
      expect(result).toEqual(loan);
    });

    it('should throw NotFoundException when loan is missing', async () => {
      loanAppRepo.findOne.mockResolvedValue(null);
      await expect(service.getLoanById('missing-loan')).rejects.toThrow(NotFoundException);
    });
  });

  describe('requestLoan', () => {
    it('should create a submitted request for the authenticated member', async () => {
      const member = { id: 'member-1', memberCode: 'GEB-2026-0001' };
      memberRepo.findOne.mockResolvedValue(member);

      const result = await service.requestLoan(member.id, {
        principalAmount: '10000',
        tenureMonths: 12,
        purpose: 'Personal',
      });

      expect(loanAppRepo.create).toHaveBeenCalledWith(expect.objectContaining({
        member,
        principalAmount: expect.any(BigNumber),
        tenureMonths: 12,
        purpose: 'Personal',
        status: LoanStatus.SUBMITTED,
      }));
      expect(result).toEqual(expect.objectContaining({ id: 'loan-1', status: LoanStatus.SUBMITTED }));
    });
  });
});
