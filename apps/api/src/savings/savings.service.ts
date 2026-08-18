import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import BigNumber from 'bignumber.js';
import {
  AccountEntity,
  AccountType,
  MemberEntity,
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
    private readonly dataSource: DataSource,
    private readonly coreLedger: CoreLedgerService,
  ) {}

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

    const depositTypes = new Set<AccountType>([
      AccountType.REGULAR_SAVINGS,
      AccountType.MINOR_SAVINGS,
      AccountType.TIME_DEPOSIT,
    ]);
    if (!depositTypes.has(dto.accountType)) {
      throw new BadRequestException(
        'Deposits are only accepted into savings accounts (REGULAR_SAVINGS, MINOR_SAVINGS, TIME_DEPOSIT).',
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
