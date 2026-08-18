import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import BigNumber from 'bignumber.js';
import { MemberEntity, AccountEntity, AccountType } from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import { SavingsService } from './savings.service';

describe('SavingsService', () => {
  let service: SavingsService;
  let memberRepo: any;
  let accountRepo: any;
  let coreLedger: any;

  const mockMember: Partial<MemberEntity> = {
    id: 'member-1',
    memberCode: 'GEB-2026-0001',
  };

  const savingsAccount: Partial<AccountEntity> = {
    id: 'acc-1',
    accountNumber: 'GEB-2026-0001-REGULAR_SAVINGS-1',
    accountType: AccountType.REGULAR_SAVINGS,
    isLocked: false,
    member: mockMember as MemberEntity,
  };

  beforeEach(async () => {
    memberRepo = {
      findOne: jest.fn(),
    };

    accountRepo = {
      findOne: jest.fn(),
      create: jest.fn((data) => data),
      save: jest.fn((data) => ({ id: 'acc-1', ...data })),
    };

    coreLedger = {
      postTransaction: jest.fn().mockResolvedValue({
        narration: 'Savings deposit — GEB-2026-0001 — REGULAR_SAVINGS',
        createdAt: new Date('2026-08-16T00:00:00.000Z'),
      }),
      getAccountBalance: jest.fn().mockResolvedValue(new BigNumber('1000.0000')),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SavingsService,
        { provide: getRepositoryToken(MemberEntity), useValue: memberRepo },
        { provide: getRepositoryToken(AccountEntity), useValue: accountRepo },
        { provide: DataSource, useValue: { driver: { options: { type: 'postgres' } } } },
        { provide: CoreLedgerService, useValue: coreLedger },
      ],
    }).compile();

    service = module.get<SavingsService>(SavingsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('deposit', () => {
    it('posts a balanced ledger entry and returns the new balance', async () => {
      memberRepo.findOne.mockResolvedValue(mockMember);
      accountRepo.findOne.mockResolvedValue(savingsAccount);
      accountRepo.save.mockResolvedValue(savingsAccount);

      const result = await service.deposit('member-1', {
        accountType: AccountType.REGULAR_SAVINGS,
        amount: '1000',
        referenceId: 'DEP-TEST-1',
      });

      expect(coreLedger.postTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          referenceId: 'DEP-TEST-1',
          postings: [
            { accountId: 'acc-1', amount: new BigNumber('1000') },
            expect.objectContaining({ amount: new BigNumber('-1000') }),
          ],
        }),
      );
      expect(result.balance).toBe('1000.0000');
      expect(result.accountType).toBe(AccountType.REGULAR_SAVINGS);
    });

    it('rejects zero or negative amounts', async () => {
      memberRepo.findOne.mockResolvedValue(mockMember);
      accountRepo.findOne.mockResolvedValue(savingsAccount);

      await expect(
        service.deposit('member-1', {
          accountType: AccountType.REGULAR_SAVINGS,
          amount: '0',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.deposit('member-1', {
          accountType: AccountType.REGULAR_SAVINGS,
          amount: '-50',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects non-savings account types (e.g. SHARE_CAPITAL)', async () => {
      memberRepo.findOne.mockResolvedValue(mockMember);

      await expect(
        service.deposit('member-1', {
          accountType: AccountType.SHARE_CAPITAL,
          amount: '1000',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects deposits into a collateral-locked account', async () => {
      memberRepo.findOne.mockResolvedValue(mockMember);
      accountRepo.findOne.mockResolvedValue({ ...savingsAccount, isLocked: true });

      await expect(
        service.deposit('member-1', {
          accountType: AccountType.REGULAR_SAVINGS,
          amount: '1000',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('propagates the ledger ConflictException for duplicate referenceId', async () => {
      memberRepo.findOne.mockResolvedValue(mockMember);
      accountRepo.findOne.mockResolvedValue(savingsAccount);
      coreLedger.postTransaction.mockRejectedValue(
        new ConflictException('Transaction with reference DEP-TEST-1 already processed.'),
      );

      await expect(
        service.deposit('member-1', {
          accountType: AccountType.REGULAR_SAVINGS,
          amount: '1000',
          referenceId: 'DEP-TEST-1',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });
});
