import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ConflictException, UnprocessableEntityException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import BigNumber from 'bignumber.js';
import { MemberEntity, AccountEntity, AccountType, ShareHoldingEntity, LedgerPostingEntity } from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import { SavingsService } from './savings.service';

describe('SavingsService', () => {
  let service: SavingsService;
  let memberRepo: any;
  let accountRepo: any;
  let coreLedger: any;
  let dataSourceMock: any;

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
      getAccountBalanceWithManager: jest.fn().mockResolvedValue(new BigNumber('0.0000')),
      postTransactionWithManager: jest.fn().mockResolvedValue({
        referenceId: 'SAV-WITHDRAW-1',
      }),
    };

    dataSourceMock = {
      driver: { options: { type: 'postgres' } },
      createQueryRunner: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SavingsService,
        { provide: getRepositoryToken(MemberEntity), useValue: memberRepo },
        { provide: getRepositoryToken(AccountEntity), useValue: accountRepo },
        { provide: getRepositoryToken(ShareHoldingEntity), useValue: { find: jest.fn() } },
        { provide: getRepositoryToken(LedgerPostingEntity), useValue: { createQueryBuilder: jest.fn() } },
        { provide: DataSource, useValue: dataSourceMock },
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

  describe('withdraw', () => {
    const queryRunner = () => ({
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      manager: {},
    });

    it('rejects a withdrawal that would drive the cash drawer balance below zero (422)', async () => {
      // getAccount -> savings account; cash drawer lookup -> drawer holding 500 ETB
      accountRepo.findOne
        .mockResolvedValueOnce(savingsAccount)
        .mockResolvedValueOnce({ id: 'drawer-1', accountType: AccountType.CASH_DRAWER });
      coreLedger.getAccountBalance.mockResolvedValue(new BigNumber('1000.0000'));
      // Ledger convention: asset cash drawer holds a NEGATIVE (debit) balance
      coreLedger.getAccountBalanceWithManager.mockResolvedValue(new BigNumber('-500.0000'));
      dataSourceMock.createQueryRunner.mockReturnValue(queryRunner());

      await expect(
        service.withdraw('acc-1', { amount: '1000', reason: 'Membership exit refund' }),
      ).rejects.toThrow(UnprocessableEntityException);
      expect(coreLedger.postTransactionWithManager).not.toHaveBeenCalled();
    });

    it('posts the withdrawal when the cash drawer holds sufficient funds', async () => {
      accountRepo.findOne
        .mockResolvedValueOnce(savingsAccount)
        .mockResolvedValueOnce({ id: 'drawer-1', accountType: AccountType.CASH_DRAWER });
      coreLedger.getAccountBalance.mockResolvedValue(new BigNumber('1000.0000'));
      coreLedger.getAccountBalanceWithManager.mockResolvedValue(new BigNumber('-2000.0000'));
      coreLedger.postTransactionWithManager.mockResolvedValue({ referenceId: 'SAV-WITHDRAW-1' });
      dataSourceMock.createQueryRunner.mockReturnValue(queryRunner());

      const result = await service.withdraw('acc-1', {
        amount: '1000',
        reason: 'Membership exit refund',
      });

      expect(coreLedger.postTransactionWithManager).toHaveBeenCalledWith(
        expect.objectContaining({
          postings: [
            { accountId: 'acc-1', amount: new BigNumber('-1000') },
            { accountId: 'drawer-1', amount: new BigNumber('1000') },
          ],
        }),
        expect.anything(),
      );
      expect(result.withdrawn).toBe('1000.0000');
    });

    it('fails fast when no cash drawer account is configured', async () => {
      accountRepo.findOne.mockResolvedValueOnce(savingsAccount).mockResolvedValueOnce(null);
      coreLedger.getAccountBalance.mockResolvedValue(new BigNumber('1000.0000'));
      dataSourceMock.createQueryRunner.mockReturnValue(queryRunner());

      await expect(
        service.withdraw('acc-1', { amount: '1000', reason: 'Membership exit refund' }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
