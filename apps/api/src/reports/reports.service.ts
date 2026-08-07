import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import BigNumber from 'bignumber.js';

import {
  AccountEntity,
  AccountType,
  MemberEntity,
  JournalEntryEntity,
  LedgerPostingEntity,
} from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';

export interface BalanceSheetLineItem {
  category: string;
  accountNumber: string;
  accountType: string;
  memberCode: string;
  balance: string;
}

export interface BalanceSheetReport {
  generatedAt: string;
  assets: BalanceSheetLineItem[];
  liabilities: BalanceSheetLineItem[];
  equity: BalanceSheetLineItem[];
  totals: {
    totalAssets: string;
    totalLiabilities: string;
    totalEquity: string;
    /** Assets = Liabilities + Equity */
    isBalanced: boolean;
  };
}

export interface TrialBalanceEntry {
  accountNumber: string;
  accountType: string;
  memberCode: string;
  balance: string;
  side: 'DEBIT' | 'CREDIT';
}

export interface TrialBalanceReport {
  generatedAt: string;
  entries: TrialBalanceEntry[];
  totalDebits: string;
  totalCredits: string;
  isZeroSum: boolean;
}

export interface MemberStatementEntry {
  journalReferenceId: string;
  narration: string;
  amount: string;
  direction: 'CREDIT' | 'DEBIT';
  accountNumber: string;
  accountType: string;
  postedAt: string;
}

export interface MemberStatementReport {
  memberCode: string;
  memberName: string;
  generatedAt: string;
  entries: MemberStatementEntry[];
  runningBalance: string;
}

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    @InjectRepository(JournalEntryEntity)
    private readonly journalRepo: Repository<JournalEntryEntity>,
    @InjectRepository(LedgerPostingEntity)
    private readonly postingRepo: Repository<LedgerPostingEntity>,
    private readonly coreLedger: CoreLedgerService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * GET /reports/balance-sheet
   * Aggregates total Assets, Liabilities, and Equity from all AccountEntity balances.
   *
   * Classification:
   *  - Assets:      LOAN_RECEIVABLE, CASH_AND_BANK
   *  - Liabilities: REGULAR_SAVINGS, MINOR_SAVINGS, TIME_DEPOSIT, TAX_PAYABLE, INTEREST_EXPENSE
   *  - Equity:      SHARE_CAPITAL, INTEREST_INCOME
   */
  async getBalanceSheet(): Promise<BalanceSheetReport> {
    const accounts = await this.accountRepo.find({ relations: { member: true } });

    const assetTypes = new Set<AccountType>([
      AccountType.LOAN_RECEIVABLE,
      AccountType.CASH_AND_BANK,
    ]);
    const liabilityTypes = new Set<AccountType>([
      AccountType.REGULAR_SAVINGS,
      AccountType.MINOR_SAVINGS,
      AccountType.TIME_DEPOSIT,
      AccountType.TAX_PAYABLE,
      AccountType.INTEREST_EXPENSE,
    ]);
    const equityTypes = new Set<AccountType>([
      AccountType.SHARE_CAPITAL,
      AccountType.INTEREST_INCOME,
    ]);

    const assets: BalanceSheetLineItem[] = [];
    const liabilities: BalanceSheetLineItem[] = [];
    const equity: BalanceSheetLineItem[] = [];
    let totalAssets = new BigNumber(0);
    let totalLiabilities = new BigNumber(0);
    let totalEquity = new BigNumber(0);

    for (const account of accounts) {
      const balance = await this.coreLedger.getAccountBalance(account.id);
      const absBalance = balance.abs();

      const line: BalanceSheetLineItem = {
        category: '',
        accountNumber: account.accountNumber,
        accountType: account.accountType,
        memberCode: account.member?.memberCode ?? 'SYSTEM',
        balance: absBalance.toFixed(4),
      };

      if (assetTypes.has(account.accountType)) {
        line.category = 'Asset';
        assets.push(line);
        totalAssets = totalAssets.plus(absBalance);
      } else if (liabilityTypes.has(account.accountType)) {
        line.category = 'Liability';
        liabilities.push(line);
        totalLiabilities = totalLiabilities.plus(absBalance);
      } else if (equityTypes.has(account.accountType)) {
        line.category = 'Equity';
        equity.push(line);
        totalEquity = totalEquity.plus(absBalance);
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      assets,
      liabilities,
      equity,
      totals: {
        totalAssets: totalAssets.toFixed(4),
        totalLiabilities: totalLiabilities.toFixed(4),
        totalEquity: totalEquity.toFixed(4),
        isBalanced: totalAssets.isEqualTo(totalLiabilities.plus(totalEquity)),
      },
    };
  }

  /**
   * GET /reports/trial-balance
   * Verifies the global zero-sum invariant across all general ledger accounts.
   * In a correct double-entry system the sum of all posting amounts equals 0.
   */
  async getTrialBalance(): Promise<TrialBalanceReport> {
    const accounts = await this.accountRepo.find({ relations: { member: true } });

    const entries: TrialBalanceEntry[] = [];
    let totalDebits = new BigNumber(0);
    let totalCredits = new BigNumber(0);
    let globalSum = new BigNumber(0);

    for (const account of accounts) {
      const balance = await this.coreLedger.getAccountBalance(account.id);
      if (balance.isZero()) continue;

      globalSum = globalSum.plus(balance);

      const isCredit = balance.isGreaterThan(0);
      if (isCredit) {
        totalCredits = totalCredits.plus(balance);
      } else {
        totalDebits = totalDebits.plus(balance.abs());
      }

      entries.push({
        accountNumber: account.accountNumber,
        accountType: account.accountType,
        memberCode: account.member?.memberCode ?? 'SYSTEM',
        balance: balance.toFixed(4),
        side: isCredit ? 'CREDIT' : 'DEBIT',
      });
    }

    entries.sort((a, b) => {
      if (a.side !== b.side) return a.side === 'CREDIT' ? -1 : 1;
      return a.accountNumber.localeCompare(b.accountNumber);
    });

    return {
      generatedAt: new Date().toISOString(),
      entries,
      totalDebits: totalDebits.toFixed(4),
      totalCredits: totalCredits.toFixed(4),
      isZeroSum: globalSum.abs().isLessThan('0.0001'),
    };
  }

  /**
   * GET /reports/member-statement/:memberCode
   * Returns full chronological transaction history joining JournalEntryEntity
   * and LedgerPostingEntity for all accounts belonging to the member.
   */
  async getMemberStatement(memberCode: string): Promise<MemberStatementReport> {
    const member = await this.memberRepo.findOne({ where: { memberCode } });
    if (!member) throw new NotFoundException(`Member ${memberCode} not found.`);

    const accounts = await this.accountRepo.find({
      where: { member: { id: member.id } },
      relations: { member: true },
    });

    if (accounts.length === 0) {
      return {
        memberCode: member.memberCode,
        memberName: `${member.firstName} ${member.fatherName} ${member.grandFatherName}`,
        generatedAt: new Date().toISOString(),
        entries: [],
        runningBalance: '0.0000',
      };
    }

    const accountIds = accounts.map((a) => a.id);

    // All postings for member's accounts, joined with their journal entries
    const postings = await this.postingRepo
      .createQueryBuilder('posting')
      .innerJoinAndSelect('posting.journalEntry', 'journal')
      .innerJoinAndSelect('posting.account', 'account')
      .where('posting.account_id IN (:...accountIds)', { accountIds })
      .orderBy('journal.createdAt', 'ASC')
      .getMany();

    let runningBalance = new BigNumber(0);
    const entries: MemberStatementEntry[] = postings.map((posting) => {
      const amount = new BigNumber(posting.amount);
      runningBalance = runningBalance.plus(amount);

      return {
        journalReferenceId: posting.journalEntry.referenceId,
        narration: posting.journalEntry.narration,
        amount: amount.abs().toFixed(4),
        direction: amount.isGreaterThanOrEqualTo(0) ? 'CREDIT' : 'DEBIT',
        accountNumber: posting.account.accountNumber,
        accountType: posting.account.accountType,
        postedAt: posting.journalEntry.createdAt.toISOString(),
      };
    });

    return {
      memberCode: member.memberCode,
      memberName: `${member.firstName} ${member.fatherName} ${member.grandFatherName}`,
      generatedAt: new Date().toISOString(),
      entries,
      runningBalance: runningBalance.toFixed(4),
    };
  }
}
