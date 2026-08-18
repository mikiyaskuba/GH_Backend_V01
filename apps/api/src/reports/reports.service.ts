import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import BigNumber from 'bignumber.js';

import {
  AccountEntity,
  AccountType,
  MemberEntity,
  MemberStatus,
  JournalEntryEntity,
  LedgerPostingEntity,
  LoanApplicationEntity,
  LoanScheduleEntity,
  LoanStatus,
  LoanScheduleStatus,
  ReportConfigEntity,
  ReportConfigType,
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
    @InjectRepository(LoanApplicationEntity)
    private readonly loanAppRepo: Repository<LoanApplicationEntity>,
    @InjectRepository(LoanScheduleEntity)
    private readonly scheduleRepo: Repository<LoanScheduleEntity>,
    @InjectRepository(ReportConfigEntity)
    private readonly reportConfigRepo: Repository<ReportConfigEntity>,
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

  // ─── Dashboard KPIs (SS-047, RPT-R-001) ───────────────────────────────────

  /**
   * GET /reports/kpis
   * Real-time dashboard: total members, savings mobilized, loans outstanding,
   * PAR, overdue count, monthly disbursement volume, monthly collection rate.
   */
  async getKpis(): Promise<Record<string, unknown>> {
    // Members
    const totalMembers = await this.memberRepo.count({
      where: { isDeleted: false } as never,
    });
    const activeMembers = await this.memberRepo.count({
      where: { status: MemberStatus.ACTIVE } as never,
    });

    // Savings mobilized + loans outstanding from the ledger
    const accounts = await this.accountRepo.find({ relations: { member: true } });
    let totalSavings = new BigNumber(0);
    let loansOutstanding = new BigNumber(0);
    for (const account of accounts) {
      const balance = await this.coreLedger.getAccountBalance(account.id);
      if (
        [
          AccountType.REGULAR_SAVINGS,
          AccountType.VOLUNTARY_SAVINGS,
          AccountType.MINOR_SAVINGS,
          AccountType.TIME_DEPOSIT,
          AccountType.CAR_PURCHASE_SAVINGS,
          AccountType.HOME_PURCHASE_SAVINGS,
          AccountType.ASSET_SAVINGS,
        ].includes(account.accountType)
      ) {
        totalSavings = totalSavings.plus(balance);
      }
      if (account.accountType === AccountType.LOAN_RECEIVABLE) {
        loansOutstanding = loansOutstanding.plus(balance.abs());
      }
    }

    // PAR + overdue from loan schedules
    const disbursedLoans = await this.loanAppRepo.find({
      where: { status: LoanStatus.DISBURSED },
      relations: { member: true },
    });
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let par30Amount = new BigNumber(0);
    let overdueLoansCount = 0;
    for (const loan of disbursedLoans) {
      const schedule = await this.scheduleRepo.find({
        where: { loanApplication: { id: loan.id } },
        order: { installmentNumber: 'ASC' },
      });
      const outstanding = schedule.reduce(
        (sum, i) => sum.plus(new BigNumber(i.totalDue).minus(new BigNumber(i.paidAmount))),
        new BigNumber(0),
      );
      const unpaid = schedule.filter((i) => i.status !== LoanScheduleStatus.PAID);
      if (unpaid.length > 0) {
        const due = new Date(unpaid[0].dueDate);
        due.setHours(0, 0, 0, 0);
        const overdueDays = Math.floor((today.getTime() - due.getTime()) / 86400000);
        if (overdueDays > 30) {
          par30Amount = par30Amount.plus(outstanding);
          overdueLoansCount++;
        }
      }
    }
    const par30Percentage = loansOutstanding.isZero()
      ? 0
      : par30Amount.dividedBy(loansOutstanding).times(100);

    // Monthly disbursement volume (this calendar month)
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59);
    const disbursedThisMonth = disbursedLoans.filter((l) => {
      if (!l.disbursedAt) return false;
      const d = new Date(l.disbursedAt);
      return d >= monthStart && d <= monthEnd;
    });
    const monthlyDisbursement = disbursedThisMonth.reduce(
      (sum, l) => sum.plus(new BigNumber(l.principalAmount)),
      new BigNumber(0),
    );

    // Monthly collection rate: repayments this month ÷ amount due this month
    const repaymentJournals = await this.journalRepo
      .createQueryBuilder('journal')
      .where('journal.referenceId LIKE :prefix', { prefix: 'LOAN-REPAY-%' })
      .andWhere('journal.createdAt >= :monthStart', { monthStart })
      .andWhere('journal.createdAt <= :monthEnd', { monthEnd })
      .leftJoinAndSelect('journal.postings', 'posting')
      .leftJoinAndSelect('posting.account', 'account')
      .getMany();
    let collectedThisMonth = new BigNumber(0);
    for (const journal of repaymentJournals) {
      for (const posting of journal.postings) {
        if (
          posting.account.accountType === AccountType.LOAN_RECEIVABLE ||
          posting.account.accountType === AccountType.INTEREST_INCOME
        ) {
          collectedThisMonth = collectedThisMonth.plus(posting.amount);
        }
      }
    }
    let dueThisMonth = new BigNumber(0);
    for (const loan of disbursedLoans) {
      const schedule = await this.scheduleRepo.find({
        where: { loanApplication: { id: loan.id } },
      });
      for (const installment of schedule) {
        const d = new Date(installment.dueDate);
        if (d >= monthStart && d <= monthEnd) {
          dueThisMonth = dueThisMonth.plus(new BigNumber(installment.totalDue));
        }
      }
    }
    const collectionRate = dueThisMonth.isZero()
      ? 0
      : BigNumber.minimum(100, collectedThisMonth.dividedBy(dueThisMonth).times(100));

    return {
      generatedAt: new Date().toISOString(),
      members: { total: totalMembers, active: activeMembers, pending: totalMembers - activeMembers },
      savings: { totalMobilized: totalSavings.toFixed(4) },
      loans: {
        outstandingPortfolio: loansOutstanding.toFixed(4),
        disbursedLoans: disbursedLoans.length,
        monthlyDisbursement: monthlyDisbursement.toFixed(4),
      },
      portfolioQuality: {
        par30Percentage: par30Percentage.toFixed(2),
        overdueLoans: overdueLoansCount,
        monthlyCollectionRate: collectionRate.toFixed(2),
      },
    };
  }

  // ─── Monthly savings collection report (SS-020) ───────────────────────────

  /**
   * GET /reports/collection-report?month=YYYY-MM
   * Per-member savings summary for a month (deposits in the period + running balance).
   */
  async getCollectionReport(month?: string): Promise<Record<string, unknown>> {
    const target = month ? new Date(`${month}-01`) : new Date();
    const start = new Date(target.getFullYear(), target.getMonth(), 1);
    const end = new Date(target.getFullYear(), target.getMonth() + 1, 0, 23, 59, 59);

    const members = await this.memberRepo.find({
      where: { isDeleted: false } as never,
      order: { memberCode: 'ASC' },
    });
    const accounts = await this.accountRepo.find({ relations: { member: true } });

    const rows: Array<Record<string, unknown>> = [];
    let totalDeposited = new BigNumber(0);
    let totalBalance = new BigNumber(0);

    for (const member of members) {
      const memberAccounts = accounts.filter((a) => a.member?.id === member.id);
      if (memberAccounts.length === 0) continue;

      let balance = new BigNumber(0);
      let depositedThisMonth = new BigNumber(0);
      for (const acc of memberAccounts) {
        if (![AccountType.REGULAR_SAVINGS, AccountType.VOLUNTARY_SAVINGS, AccountType.MINOR_SAVINGS].includes(acc.accountType)) {
          continue;
        }
        const bal = await this.coreLedger.getAccountBalance(acc.id);
        balance = balance.plus(bal);

        const postings = await this.postingRepo
          .createQueryBuilder('posting')
          .innerJoinAndSelect('posting.journalEntry', 'journal')
          .where('posting.account_id = :accountId', { accountId: acc.id })
          .andWhere('journal.createdAt >= :start', { start })
          .andWhere('journal.createdAt <= :end', { end })
          .andWhere('posting.amount > 0')
          .getMany();
        depositedThisMonth = depositedThisMonth.plus(
          postings.reduce((sum, p) => sum.plus(new BigNumber(p.amount)), new BigNumber(0)),
        );
      }

      totalDeposited = totalDeposited.plus(depositedThisMonth);
      totalBalance = totalBalance.plus(balance);
      rows.push({
        memberCode: member.memberCode,
        memberName: `${member.firstName} ${member.fatherName} ${member.grandFatherName}`,
        phoneNumber: member.phoneNumber,
        depositedThisMonth: depositedThisMonth.toFixed(4),
        balance: balance.toFixed(4),
      });
    }

    return {
      generatedAt: new Date().toISOString(),
      month: `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`,
      totalMembers: rows.length,
      totalDeposited: totalDeposited.toFixed(4),
      totalSavingsBalance: totalBalance.toFixed(4),
      rows,
    };
  }

  // ─── Saved report configurations (RPT-C/U/D-001) ──────────────────────────

  async createReportConfig(
    userId: string,
    dto: {
      name: string;
      reportType?: ReportConfigType;
      filters?: Record<string, unknown>;
      display?: Record<string, unknown>;
    },
  ): Promise<ReportConfigEntity> {
    return this.reportConfigRepo.save(
      this.reportConfigRepo.create({
        userId,
        name: dto.name,
        reportType: dto.reportType ?? ReportConfigType.CUSTOM,
        filtersJson: dto.filters ? JSON.stringify(dto.filters) : null,
        displayJson: dto.display ? JSON.stringify(dto.display) : null,
        isActive: true,
      }),
    );
  }

  async listReportConfigs(userId: string): Promise<ReportConfigEntity[]> {
    return this.reportConfigRepo.find({
      where: { userId, isActive: true },
      order: { createdAt: 'DESC' },
    });
  }

  async updateReportConfig(
    userId: string,
    id: string,
    dto: { name?: string; filters?: Record<string, unknown>; display?: Record<string, unknown> },
  ): Promise<ReportConfigEntity> {
    const config = await this.reportConfigRepo.findOne({ where: { id, userId } });
    if (!config) throw new NotFoundException(`Report config ${id} not found for this user.`);
    if (dto.name) config.name = dto.name;
    if (dto.filters) config.filtersJson = JSON.stringify(dto.filters);
    if (dto.display) config.displayJson = JSON.stringify(dto.display);
    return this.reportConfigRepo.save(config);
  }

  async deleteReportConfig(userId: string, id: string): Promise<{ message: string }> {
    const config = await this.reportConfigRepo.findOne({ where: { id, userId } });
    if (!config) throw new NotFoundException(`Report config ${id} not found for this user.`);
    config.isActive = false;
    await this.reportConfigRepo.save(config);
    return { message: 'Report configuration deleted.' };
  }
}
