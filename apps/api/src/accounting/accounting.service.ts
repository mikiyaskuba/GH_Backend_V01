import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import BigNumber from 'bignumber.js';

import {
  AccountEntity,
  AccountType,
  ChartOfAccountEntity,
  ChartOfAccountType,
  JournalEntryEntity,
  LedgerPostingEntity,
  BankTransactionEntity,
  ReconciliationStatus,
} from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import { ReportsService } from '../reports/reports.service';

/** CoA account types that map to each financial-statement section. */
const INCOME_TYPES = new Set<AccountType>([
  AccountType.INTEREST_INCOME,
  AccountType.FEE_INCOME_SERVICE,
  AccountType.REGISTRATION_FEE_INCOME,
  AccountType.PENALTY_INCOME,
]);

const EXPENSE_TYPES = new Set<AccountType>([
  AccountType.INTEREST_EXPENSE,
]);

const CASH_TYPES = new Set<AccountType>([
  AccountType.CASH_AND_BANK,
  AccountType.CASH_DRAWER,
  AccountType.BANK_CBE,
  AccountType.BANK_AHADU,
  AccountType.BANK_WAGGAGEN,
]);

@Injectable()
export class AccountingService {
  constructor(
    @InjectRepository(ChartOfAccountEntity)
    private readonly coaRepo: Repository<ChartOfAccountEntity>,
    @InjectRepository(JournalEntryEntity)
    private readonly journalRepo: Repository<JournalEntryEntity>,
    @InjectRepository(LedgerPostingEntity)
    private readonly postingRepo: Repository<LedgerPostingEntity>,
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(BankTransactionEntity)
    private readonly bankTxRepo: Repository<BankTransactionEntity>,
    private readonly coreLedger: CoreLedgerService,
    private readonly reportsService: ReportsService,
  ) {}

  // ─── Chart of Accounts (SS-040) ───────────────────────────────────────────

  async createCoA(dto: {
    code: string;
    name: string;
    accountType: ChartOfAccountType;
    parentCode?: string;
    description?: string;
  }) {
    const existing = await this.coaRepo.findOne({ where: { code: dto.code } });
    if (existing) {
      throw new ConflictException(`Chart of account code ${dto.code} already exists.`);
    }
    if (dto.parentCode) {
      const parent = await this.coaRepo.findOne({ where: { code: dto.parentCode } });
      if (!parent) {
        throw new BadRequestException(`Parent account code ${dto.parentCode} not found.`);
      }
    }
    return this.coaRepo.save(
      this.coaRepo.create({
        code: dto.code,
        name: dto.name,
        accountType: dto.accountType,
        parentCode: dto.parentCode ?? null,
        description: dto.description ?? null,
        isActive: true,
        hasHistory: false,
      }),
    );
  }

  async listCoA() {
    const accounts = await this.coaRepo.find({ order: { code: 'ASC' } });
    const byType = new Map<ChartOfAccountType, typeof accounts>();
    for (const acc of accounts) {
      const list = byType.get(acc.accountType) ?? [];
      list.push(acc);
      byType.set(acc.accountType, list);
    }
    return {
      accounts,
      byType: Object.fromEntries(byType),
    };
  }

  async updateCoA(
    id: string,
    dto: { name?: string; accountType?: ChartOfAccountType; parentCode?: string; description?: string },
  ) {
    const account = await this.coaRepo.findOne({ where: { id } });
    if (!account) throw new NotFoundException(`Chart of account ${id} not found.`);

    // Accounts with posted history can only be deactivated — never renamed/retyped (SS-040)
    if (account.hasHistory) {
      const nameChanged = dto.name && dto.name !== account.name;
      const typeChanged = dto.accountType && dto.accountType !== account.accountType;
      if (nameChanged || typeChanged) {
        throw new BadRequestException(
          'Accounts with posted history can only be deactivated — name/type changes are blocked.',
        );
      }
    }

    if (dto.name) account.name = dto.name;
    if (dto.accountType) account.accountType = dto.accountType;
    if (dto.description !== undefined) account.description = dto.description ?? null;
    if (dto.parentCode !== undefined) {
      if (dto.parentCode && dto.parentCode !== account.code) {
        const parent = await this.coaRepo.findOne({ where: { code: dto.parentCode } });
        if (!parent) throw new BadRequestException(`Parent account code ${dto.parentCode} not found.`);
      }
      account.parentCode = dto.parentCode || null;
    }
    return this.coaRepo.save(account);
  }

  async deactivateCoA(id: string) {
    const account = await this.coaRepo.findOne({ where: { id } });
    if (!account) throw new NotFoundException(`Chart of account ${id} not found.`);
    account.isActive = false;
    return this.coaRepo.save(account);
  }

  /** Trial balance (delegated to the reports service — SS-039). */
  async getTrialBalance() {
    return this.reportsService.getTrialBalance();
  }

  // ─── Journal entries (SS-039) ─────────────────────────────────────────────

  async listJournalEntries(params: {
    dateFrom?: string;
    dateTo?: string;
    accountType?: string;
    page?: number;
    pageSize?: number;
  }) {
    const qb = this.journalRepo
      .createQueryBuilder('journal')
      .leftJoinAndSelect('journal.postings', 'posting')
      .leftJoinAndSelect('posting.account', 'account')
      .orderBy('journal.createdAt', 'DESC');

    if (params.dateFrom) {
      qb.andWhere('journal.createdAt >= :dateFrom', { dateFrom: new Date(params.dateFrom) });
    }
    if (params.dateTo) {
      qb.andWhere('journal.createdAt <= :dateTo', { dateTo: new Date(params.dateTo) });
    }
    if (params.accountType) {
      qb.andWhere('account.accountType = :accountType', { accountType: params.accountType });
    }

    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, params.pageSize ?? 50));
    const [rows, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();

    return { page, pageSize, total, entries: rows };
  }

  // ─── Financial statements (SS-043) ────────────────────────────────────────

  async getStatement(type: 'balance-sheet' | 'income-statement' | 'cash-flow') {
    if (type === 'balance-sheet') {
      return this.reportsService.getBalanceSheet();
    }
    if (type === 'income-statement') {
      return this.getIncomeStatement();
    }
    if (type === 'cash-flow') {
      return this.getCashFlow();
    }
    throw new BadRequestException(
      `Unknown statement type '${type}'. Valid: balance-sheet, income-statement, cash-flow.`,
    );
  }

  private async getIncomeStatement() {
    const accounts = await this.accountRepo.find({ relations: { member: true } });

    let totalIncome = new BigNumber(0);
    let totalExpense = new BigNumber(0);
    const incomeLines: Array<Record<string, string>> = [];
    const expenseLines: Array<Record<string, string>> = [];

    for (const account of accounts) {
      const balance = await this.coreLedger.getAccountBalance(account.id);
      if (balance.isZero()) continue;

      if (INCOME_TYPES.has(account.accountType)) {
        const amount = balance.abs();
        totalIncome = totalIncome.plus(amount);
        incomeLines.push({
          accountNumber: account.accountNumber,
          accountType: account.accountType,
          amount: amount.toFixed(4),
        });
      } else if (EXPENSE_TYPES.has(account.accountType)) {
        const amount = balance.abs();
        totalExpense = totalExpense.plus(amount);
        expenseLines.push({
          accountNumber: account.accountNumber,
          accountType: account.accountType,
          amount: amount.toFixed(4),
        });
      }
    }

    const netIncome = totalIncome.minus(totalExpense);
    return {
      generatedAt: new Date().toISOString(),
      institutionName: 'Gebrher SACCO',
      income: incomeLines,
      expenses: expenseLines,
      totals: {
        totalIncome: totalIncome.toFixed(4),
        totalExpense: totalExpense.toFixed(4),
        netIncome: netIncome.toFixed(4),
      },
    };
  }

  private async getCashFlow() {
    const accounts = await this.accountRepo.find({ relations: { member: true } });
    const cashAccounts = accounts.filter((a) => CASH_TYPES.has(a.accountType));

    let openingBalance = new BigNumber(0);
    let totalInflows = new BigNumber(0);
    let totalOutflows = new BigNumber(0);
    const flows: Array<Record<string, string>> = [];

    for (const account of cashAccounts) {
      const balance = await this.coreLedger.getAccountBalance(account.id);
      // Each ledger posting moves cash; classify by direction
      const postings = await this.postingRepo
        .createQueryBuilder('posting')
        .innerJoinAndSelect('posting.journalEntry', 'journal')
        .where('posting.account_id = :accountId', { accountId: account.id })
        .orderBy('journal.createdAt', 'ASC')
        .getMany();

      for (const posting of postings) {
        const amount = new BigNumber(posting.amount);
        if (amount.isGreaterThan(0)) {
          totalInflows = totalInflows.plus(amount);
          flows.push({
            referenceId: posting.journalEntry.referenceId,
            narration: posting.journalEntry.narration,
            date: posting.journalEntry.createdAt.toISOString(),
            direction: 'INFLOW',
            amount: amount.toFixed(4),
          });
        } else {
          totalOutflows = totalOutflows.plus(amount.abs());
          flows.push({
            referenceId: posting.journalEntry.referenceId,
            narration: posting.journalEntry.narration,
            date: posting.journalEntry.createdAt.toISOString(),
            direction: 'OUTFLOW',
            amount: amount.abs().toFixed(4),
          });
        }
      }
      openingBalance = openingBalance.plus(balance);
    }

    const netCashFlow = totalInflows.minus(totalOutflows);
    return {
      generatedAt: new Date().toISOString(),
      cashAccounts: cashAccounts.map((a) => a.accountNumber),
      totals: {
        totalInflows: totalInflows.toFixed(4),
        totalOutflows: totalOutflows.toFixed(4),
        netCashFlow: netCashFlow.toFixed(4),
        closingCashPosition: openingBalance.toFixed(4),
      },
      flows: flows.slice(0, 500),
    };
  }

  // ─── Bank reconciliation (SS-041) ─────────────────────────────────────────

  /**
   * POST /accounting/reconciliation
   *
   * Imports bank statement lines and auto-matches them against ledger postings
   * on the corresponding bank account by amount + date (±3 days).
   */
  async reconcileBank(dto: {
    bankAccountType: AccountType;
    bankAccountNumber: string;
    transactions: Array<{ bankReference: string; transactionDate: string; amount: string; description?: string }>;
  }) {
    if (![AccountType.BANK_CBE, AccountType.BANK_AHADU, AccountType.BANK_WAGGAGEN].includes(dto.bankAccountType)) {
      throw new BadRequestException('bankAccountType must be one of BANK_CBE, BANK_AHADU, BANK_WAGGAGEN.');
    }

    const bankSystemAccount = await this.accountRepo.findOne({
      where: { accountType: dto.bankAccountType },
    });
    if (!bankSystemAccount) {
      throw new BadRequestException(
        `No system account exists for ${dto.bankAccountType}. Seed data must be present.`,
      );
    }

    let matched = 0;
    let unmatched = 0;
    const created: Array<Record<string, unknown>> = [];

    for (const tx of dto.transactions) {
      const amount = new BigNumber(tx.amount);
      const txDate = new Date(tx.transactionDate);
      txDate.setHours(0, 0, 0, 0);

      // Auto-match: same absolute amount on the bank account within ±3 days
      const candidates = await this.postingRepo
        .createQueryBuilder('posting')
        .innerJoinAndSelect('posting.journalEntry', 'journal')
        .where('posting.account_id = :accountId', { accountId: bankSystemAccount.id })
        .andWhere('ABS(CAST(posting.amount AS decimal)) = :absAmount', {
          absAmount: amount.abs().toFixed(4),
        })
        .getMany();

      const windowMs = 3 * 86400000;
      const match = candidates.find((c) => {
        const d = new Date(c.journalEntry.createdAt);
        d.setHours(0, 0, 0, 0);
        return Math.abs(d.getTime() - txDate.getTime()) <= windowMs;
      });

      const entity = this.bankTxRepo.create({
        bankAccountType: dto.bankAccountType,
        bankAccountNumber: dto.bankAccountNumber,
        bankReference: tx.bankReference,
        transactionDate: txDate,
        amount,
        description: tx.description ?? null,
        reconciliationStatus: match ? ReconciliationStatus.MATCHED : ReconciliationStatus.UNRECONCILED,
        matchedJournalEntryId: match ? match.journalEntry.id : null,
        reconciledAt: match ? new Date() : null,
      });
      const saved = await this.bankTxRepo.save(entity);
      created.push({
        id: saved.id,
        bankReference: saved.bankReference,
        amount: saved.amount.toFixed(4),
        status: saved.reconciliationStatus,
        matchedJournalEntryId: saved.matchedJournalEntryId,
      });
      if (match) matched++;
      else unmatched++;
    }

    return {
      bankAccountType: dto.bankAccountType,
      imported: created.length,
      matched,
      unmatched,
      transactions: created,
    };
  }

  async listReconciliation(params: { bankAccountType?: AccountType; status?: ReconciliationStatus }) {
    const where: Record<string, unknown> = {};
    if (params.bankAccountType) where.bankAccountType = params.bankAccountType;
    if (params.status) where.reconciliationStatus = params.status;
    return this.bankTxRepo.find({ where, order: { transactionDate: 'DESC' } });
  }
}
