import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import BigNumber from 'bignumber.js';

import { AccountEntity, AccountType } from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import { SavingsRulesService } from '@app/business-rules';

@Injectable()
export class QuarterlyInterestService {
  private readonly logger = new Logger(QuarterlyInterestService.name);

  constructor(
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    private readonly coreLedger: CoreLedgerService,
    private readonly savingsRules: SavingsRulesService,
  ) {}

  /**
   * Runs at 02:00 AM on the 1st of January, April, July, and October.
   * Posts quarterly compounding interest to all REGULAR_SAVINGS and MINOR_SAVINGS accounts.
   *
   * Balanced double-entry per member account (all amounts sum to zero):
   *   Debit  INTEREST_EXPENSE  → -(grossInterest)
   *   Credit Member SAVINGS    → +(netInterest)
   *   Credit TAX_PAYABLE       → +(serviceFee / 10% withholding tax)
   *
   * NOTE: Interest rates are passed as BigNumber strings ('0.07', '0.08')
   * to avoid IEEE-754 floating-point precision errors.
   */
  @Cron('0 2 1 1,4,7,10 *', { name: 'quarterly-interest-posting' })
  async postQuarterlyInterest(): Promise<void> {
    this.logger.log('Starting quarterly interest posting run...');

    const savingsAccounts = await this.accountRepo.find({
      where: [
        { accountType: AccountType.REGULAR_SAVINGS },
        { accountType: AccountType.MINOR_SAVINGS },
      ],
      relations: { member: true },
    });

    if (savingsAccounts.length === 0) {
      this.logger.log('No savings accounts found. Skipping quarterly interest run.');
      return;
    }

    const interestExpenseAccount = await this.getOrCreateSystemAccount(
      'SYS-INTEREST-EXPENSE',
      AccountType.INTEREST_EXPENSE,
      savingsAccounts[0],
    );
    const taxPayableAccount = await this.getOrCreateSystemAccount(
      'SYS-TAX-PAYABLE',
      AccountType.TAX_PAYABLE,
      savingsAccounts[0],
    );

    const quarter = this.currentQuarterLabel();
    let successCount = 0;
    let errorCount = 0;

    for (const account of savingsAccounts) {
      try {
        const currentBalance = await this.coreLedger.getAccountBalance(account.id);
        if (currentBalance.isLessThanOrEqualTo(0)) continue;

        // Use string literals for rates to preserve BigNumber precision
        const annualRateStr: string =
          account.accountType === AccountType.MINOR_SAVINGS ? '0.08' : '0.07';

        const { grossInterest, serviceFee, netInterest } =
          this.savingsRules.calculateQuarterlyInterest(currentBalance, annualRateStr);

        const gross = new BigNumber(grossInterest);
        const fee = new BigNumber(serviceFee);
        const net = new BigNumber(netInterest);

        if (net.isLessThanOrEqualTo(0)) continue;

        // Idempotent reference: unique per account per quarter
        const referenceId = `QTR-INT-${quarter}-${account.id}`;

        await this.coreLedger.postTransaction({
          referenceId,
          narration:
            `Quarterly interest (${quarter}) — ` +
            `${account.accountType} — ${account.member?.memberCode ?? account.accountNumber}`,
          postings: [
            { accountId: interestExpenseAccount.id, amount: gross.negated() },
            { accountId: account.id, amount: net },
            { accountId: taxPayableAccount.id, amount: fee },
          ],
        });

        successCount++;
      } catch (err) {
        this.logger.error(
          `Interest posting failed for ${account.accountNumber}: ${err?.message}`,
        );
        errorCount++;
      }
    }

    this.logger.log(
      `Quarterly interest complete — success: ${successCount}, errors: ${errorCount}, quarter: ${quarter}`,
    );
  }

  /** Trigger a manual run (for backfills / testing). */
  async runManually(): Promise<void> {
    return this.postQuarterlyInterest();
  }

  private currentQuarterLabel(): string {
    const now = new Date();
    const q = Math.ceil((now.getMonth() + 1) / 3);
    return `${now.getFullYear()}-Q${q}`;
  }

  private async getOrCreateSystemAccount(
    accountNumber: string,
    accountType: AccountType,
    fallbackAccount: AccountEntity,
  ): Promise<AccountEntity> {
    let account = await this.accountRepo.findOne({ where: { accountNumber } });
    if (!account) {
      account = this.accountRepo.create({
        accountNumber,
        accountType,
        member: fallbackAccount.member,
      });
      account = await this.accountRepo.save(account);
    }
    return account;
  }
}
