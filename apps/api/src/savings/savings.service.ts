import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import BigNumber from 'bignumber.js';
import {
  AccountEntity,
  AccountType,
  MemberEntity,
  ShareHoldingEntity,
  LedgerPostingEntity,
} from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import { DepositDto } from './dto/deposit.dto';

@Injectable()
export class SavingsService {
  constructor(
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    @InjectRepository(ShareHoldingEntity)
    private readonly shareHoldingRepo: Repository<ShareHoldingEntity>,
    @InjectRepository(LedgerPostingEntity)
    private readonly postingRepo: Repository<LedgerPostingEntity>,
    private readonly dataSource: DataSource,
    private readonly coreLedger: CoreLedgerService,
  ) {}

  /** All AccountType values that represent a member savings product. */
  private readonly SAVINGS_PRODUCT_TYPES = new Set<AccountType>([
    AccountType.REGULAR_SAVINGS,
    AccountType.VOLUNTARY_SAVINGS,
    AccountType.MINOR_SAVINGS,
    AccountType.TIME_DEPOSIT,
    AccountType.CAR_PURCHASE_SAVINGS,
    AccountType.HOME_PURCHASE_SAVINGS,
    AccountType.ASSET_SAVINGS,
  ]);

  /**
   * POST /savings/accounts — create a savings account for a member (SV-C-001, SS-014).
   *
   * Rules: member must be ACTIVE; one account per (member, productType);
   * auto-generated account number SAV-{code}-NNN; initial balance 0.
   */
  async createAccount(params: {
    memberCode: string;
    productType: AccountType;
  }): Promise<AccountEntity> {
    if (!this.SAVINGS_PRODUCT_TYPES.has(params.productType)) {
      throw new BadRequestException(
        `${params.productType} is not a savings product type. Valid types: ${[...this.SAVINGS_PRODUCT_TYPES].join(', ')}`,
      );
    }

    const member = await this.memberRepo.findOne({ where: { memberCode: params.memberCode } });
    if (!member) throw new NotFoundException(`Member ${params.memberCode} not found.`);

    const existing = await this.accountRepo.findOne({
      where: { member: { id: member.id }, accountType: params.productType },
    });
    if (existing) {
      throw new ConflictException(
        `Member ${params.memberCode} already has a ${params.productType} account (${existing.accountNumber}).`,
      );
    }

    const count = await this.accountRepo.count({
      where: { member: { id: member.id } },
    });
    const accountNumber = `SAV-${member.memberCode}-${String(count + 1).padStart(3, '0')}`;

    const account = this.accountRepo.create({
      member,
      accountNumber,
      accountType: params.productType,
    });
    return this.accountRepo.save(account);
  }

  /**
   * GET /savings/accounts?memberId= — list accounts with live ledger balances.
   */
  async listAccounts(params: { memberId?: string }): Promise<Array<AccountEntity & { balance: string }>> {
    const where = params.memberId ? { member: { id: params.memberId } } : {};
    const accounts = await this.accountRepo.find({
      where,
      relations: { member: true },
      order: { createdAt: 'ASC' },
    });

    const result: Array<AccountEntity & { balance: string }> = [];
    for (const account of accounts) {
      const balance = await this.coreLedger.getAccountBalance(account.id);
      result.push({ ...account, balance: balance.toFixed(4) });
    }
    return result;
  }

  /**
   * GET /savings/accounts/:id — single account with live balance.
   */
  async getAccount(accountId: string): Promise<AccountEntity & { balance: string }> {
    const account = await this.accountRepo.findOne({
      where: { id: accountId },
      relations: { member: true },
    });
    if (!account) throw new NotFoundException(`Savings account ${accountId} not found.`);
    const balance = await this.coreLedger.getAccountBalance(account.id);
    return { ...account, balance: balance.toFixed(4) };
  }

  /**
   * GET /savings/accounts/:id/statements — chronological postings with running
   * balance for one account (SS-018).
   */
  async getAccountStatement(accountId: string): Promise<{
    accountNumber: string;
    accountType: string;
    memberCode: string;
    generatedAt: string;
    entries: Array<{
      journalReferenceId: string;
      narration: string;
      amount: string;
      direction: 'CREDIT' | 'DEBIT';
      postedAt: string;
    }>;
    runningBalance: string;
  }> {
    const account = await this.getAccount(accountId);

    const postings = await this.postingRepo
      .createQueryBuilder('posting')
      .innerJoinAndSelect('posting.journalEntry', 'journal')
      .where('posting.account_id = :accountId', { accountId })
      .orderBy('journal.createdAt', 'ASC')
      .getMany();

    let runningBalance = new BigNumber(0);
    const entries: Array<{
      journalReferenceId: string;
      narration: string;
      amount: string;
      direction: 'CREDIT' | 'DEBIT';
      postedAt: string;
    }> = postings.map((posting) => {
      const amount = new BigNumber(posting.amount);
      runningBalance = runningBalance.plus(amount);
      return {
        journalReferenceId: posting.journalEntry.referenceId,
        narration: posting.journalEntry.narration,
        amount: amount.abs().toFixed(4),
        direction: amount.isGreaterThanOrEqualTo(0) ? ('CREDIT' as const) : ('DEBIT' as const),
        postedAt: posting.journalEntry.createdAt.toISOString(),
      };
    });

    return {
      accountNumber: account.accountNumber,
      accountType: account.accountType,
      memberCode: account.member.memberCode,
      generatedAt: new Date().toISOString(),
      entries,
      runningBalance: runningBalance.toFixed(4),
    };
  }

  /**
   * GET /savings/accounts/:id/eligibility — loan ceiling = 4 × total deposits
   * (savings balances + share value), with consecutive-months history (SS-016).
   */
  async getEligibility(accountId: string): Promise<{
    memberCode: string;
    memberName: string;
    totalSavings: string;
    shareValue: string;
    totalDeposits: string;
    maxLoanAmount: string;
    consecutiveSavingsMonths: number;
    meetsSixMonthRule: boolean;
    maxInternalCeiling: string;
    maxAacuscbCeiling: string;
  }> {
    const account = await this.getAccount(accountId);
    const memberId = account.member.id;

    // Sum all savings-product balances
    const accounts = await this.accountRepo.find({
      where: { member: { id: memberId } },
      relations: { member: true },
    });
    let totalSavings = new BigNumber(0);
    let shareValue = new BigNumber(0);
    for (const acc of accounts) {
      const balance = await this.coreLedger.getAccountBalance(acc.id);
      if (acc.accountType === AccountType.SHARE_CAPITAL) {
        shareValue = shareValue.plus(balance);
      } else if (this.SAVINGS_PRODUCT_TYPES.has(acc.accountType)) {
        totalSavings = totalSavings.plus(balance);
      }
    }

    const totalDeposits = totalSavings.plus(shareValue);
    const maxLoanAmount = totalDeposits.times(4);
    const consecutiveSavingsMonths = account.member.consecutiveSavingsMonths;

    return {
      memberCode: account.member.memberCode,
      memberName: `${account.member.firstName} ${account.member.fatherName}`,
      totalSavings: totalSavings.toFixed(4),
      shareValue: shareValue.toFixed(4),
      totalDeposits: totalDeposits.toFixed(4),
      maxLoanAmount: maxLoanAmount.toFixed(4),
      consecutiveSavingsMonths,
      meetsSixMonthRule: consecutiveSavingsMonths >= 6,
      maxInternalCeiling: '1200000.0000',
      maxAacuscbCeiling: '2200000.0000',
    };
  }

  /**
   * POST /savings/accounts/:id/withdrawals — product-specific withdrawal (SS-016/SS-017).
   *
   * Product rules:
   *  - REGULAR_SAVINGS: restricted to full-balance exit refund (requires reason).
   *  - TIME_DEPOSIT:   fixed term — withdrawal blocked.
   *  - VOLUNTARY:      minimum remaining balance ETB 100.
   *  - Others:         partial withdrawals allowed (min ETB 100).
   * Posts reversal GL entry (debit savings liability, credit cash/bank).
   */
  async withdraw(
    accountId: string,
    dto: { amount: string; reason?: string },
  ): Promise<{ accountNumber: string; withdrawn: string; balance: string }> {
    const amount = new BigNumber(dto.amount);
    if (amount.isLessThanOrEqualTo(0)) {
      throw new BadRequestException('Withdrawal amount must be greater than zero.');
    }

    const account = await this.getAccount(accountId);
    const balance = new BigNumber(account.balance);

    if (account.isLocked) {
      throw new BadRequestException(
        `Account ${account.accountNumber} is locked as loan collateral and cannot be withdrawn from.`,
      );
    }

    if (amount.isGreaterThan(balance)) {
      throw new BadRequestException(
        `Insufficient balance: available ${balance.toFixed(2)} ETB, requested ${amount.toFixed(2)} ETB.`,
      );
    }

    // Product-specific restrictions
    if (account.accountType === AccountType.TIME_DEPOSIT) {
      throw new BadRequestException(
        'Time-deposit accounts are fixed-term; withdrawals are not permitted before maturity.',
      );
    }
    if (account.accountType === AccountType.REGULAR_SAVINGS) {
      const isFullBalance = amount.isEqualTo(balance);
      if (!isFullBalance || !dto.reason) {
        throw new BadRequestException(
          'Regular (mandatory) savings may only be withdrawn in full upon membership exit, and a reason is required.',
        );
      }
    }
    if (account.accountType === AccountType.VOLUNTARY_SAVINGS) {
      const remaining = balance.minus(amount);
      if (remaining.isLessThan(100)) {
        throw new BadRequestException(
          `Voluntary savings must retain a minimum balance of ETB 100 (would leave ${remaining.toFixed(2)} ETB).`,
        );
      }
    }
    if (amount.isLessThan(100)) {
      throw new BadRequestException('Minimum withdrawal amount is ETB 100.');
    }

    const cashDrawer = await this.accountRepo.findOne({
      where: { accountType: AccountType.CASH_DRAWER },
    });

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      if (cashDrawer) {
        // ── Cash sufficiency guard (double-entry integrity) ──
        // The ledger stores credits as positive / debits as negative amounts. A
        // CASH_DRAWER (asset) account therefore holds a NEGATIVE balance while
        // cash is on hand, and moves toward zero (then positive = overdrawn) as
        // cash is paid out. A withdrawal posts a credit (+amount) to the drawer,
        // so the derived balance after posting is drawerBalance + amount. Reject
        // the payout when that would drive the account past zero (real cash
        // would go below zero), returning 422 per the plan's verification step.
        const drawerBalance = await this.coreLedger.getAccountBalanceWithManager(
          cashDrawer.id,
          queryRunner.manager,
        );
        if (drawerBalance.plus(amount).isGreaterThan(0)) {
          throw new UnprocessableEntityException(
            `Insufficient cash drawer funds: available ${drawerBalance.abs().toFixed(2)} ETB, requested ${amount.toFixed(2)} ETB. The payout would drive the cash drawer balance below zero.`,
          );
        }
        await this.coreLedger.postTransactionWithManager(
          {
            referenceId: `SAV-WITHDRAW-${account.accountNumber}-${Date.now()}`,
            narration: `Savings withdrawal — ${account.member.memberCode} — ${account.accountType}${dto.reason ? ` (${dto.reason})` : ''}`,
            postings: [
              { accountId: account.id, amount: amount.negated() },
              { accountId: cashDrawer.id, amount },
            ],
          },
          queryRunner.manager,
        );
      } else {
        throw new BadRequestException(
          'Cash drawer account is not configured; withdrawal cannot be posted safely.',
        );
      }

      await queryRunner.commitTransaction();
      const newBalance = await this.coreLedger.getAccountBalance(account.id);
      return {
        accountNumber: account.accountNumber,
        withdrawn: amount.toFixed(4),
        balance: newBalance.toFixed(4),
      };
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * POST /savings/deposit
   *
   * Credits a member's savings account and debits the SACCO's CASH_AND_BANK
   * system account via the double-entry ledger. The entry is immutable and
   * idempotent (unique referenceId → 409 on duplicates).
   *
   *   Credit member savings (+amount)
   *   Debit  CASH_AND_BANK (-amount)
   */
  async deposit(memberId: string, dto: DepositDto) {
    const amount = new BigNumber(dto.amount);
    if (amount.isLessThanOrEqualTo(0)) {
      throw new BadRequestException('Deposit amount must be greater than zero.');
    }

    if (!this.SAVINGS_PRODUCT_TYPES.has(dto.accountType)) {
      throw new BadRequestException(
        'Deposits are only accepted into configured savings product accounts.',
      );
    }

    const member = await this.memberRepo.findOne({ where: { id: memberId } });
    if (!member) {
      throw new NotFoundException('Member not found.');
    }

    // Find the member's savings account of this type (create it on first deposit)
    let account = await this.accountRepo.findOne({
      where: { member: { id: member.id }, accountType: dto.accountType },
      relations: { member: true },
    });
    if (!account) {
      account = this.accountRepo.create({
        member,
        accountNumber: `${member.memberCode}-${dto.accountType}-${Date.now()}`,
        accountType: dto.accountType,
      });
      account = await this.accountRepo.save(account);
    }

    if (account.isLocked) {
      throw new BadRequestException(
        `Account ${account.accountNumber} is locked as loan collateral and cannot receive deposits.`,
      );
    }

    const cashAccount = await this.getOrCreateSystemAccount(
      'SYS-CASH-AND-BANK',
      AccountType.CASH_AND_BANK,
    );

    const referenceId = dto.referenceId || this.generateReferenceId();
    const journal = await this.coreLedger.postTransaction({
      referenceId,
      narration: `Savings deposit — ${member.memberCode} — ${dto.accountType}`,
      postings: [
        { accountId: account.id, amount },
        { accountId: cashAccount.id, amount: amount.negated() },
      ],
    });

    const balance = await this.coreLedger.getAccountBalance(account.id);

    return {
      referenceId,
      narration: journal.narration,
      accountNumber: account.accountNumber,
      accountType: account.accountType,
      amount: amount.toFixed(4),
      balance: balance.toFixed(4),
      postedAt: journal.createdAt,
    };
  }

  async depositForMemberCode(memberCode: string, dto: DepositDto) {
    const member = await this.memberRepo.findOne({ where: { memberCode } });
    if (!member) throw new NotFoundException(`Member ${memberCode} not found.`);
    return this.deposit(member.id, dto);
  }

  private generateReferenceId(): string {
    return `DEPOSIT-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /**
   * Finds or creates a SACCO-level system account.
   * Must be called outside a long-running transaction (uses its own short TX).
   */
  private async getOrCreateSystemAccount(
    accountNumber: string,
    accountType: AccountType,
  ): Promise<AccountEntity> {
    const existing = await this.accountRepo.findOne({ where: { accountNumber } });
    if (existing) return existing;

    const anyMember = await this.memberRepo.findOne({ where: {} });
    if (!anyMember) {
      throw new BadRequestException(
        'Cannot create system accounts before at least one member exists.',
      );
    }
    return this.accountRepo.save(
      this.accountRepo.create({ accountNumber, accountType, member: anyMember }),
    );
  }
}
