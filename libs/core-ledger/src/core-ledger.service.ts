import { Injectable, BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { JournalEntryEntity, LedgerPostingEntity, AccountEntity } from '@app/database';
import BigNumber from 'bignumber.js';

export interface LedgerPostingDTO {
  accountId: string;
  amount: BigNumber; // Positive (+) for Credit, Negative (-) for Debit
}

export interface PostTransactionDTO {
  referenceId: string; // Idempotency key
  narration: string;
  postings: LedgerPostingDTO[];
}

@Injectable()
export class CoreLedgerService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Posts an immutable double-entry journal entry atomically,
   * opening its own transaction. Use when no outer transaction exists.
   */
  async postTransaction(dto: PostTransactionDTO): Promise<JournalEntryEntity> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      const result = await this._postWithManager(dto, queryRunner.manager);
      await queryRunner.commitTransaction();
      return result;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Posts a double-entry journal entry using a caller-supplied EntityManager.
   * Use this inside an existing transaction so the ledger write is atomic with
   * the surrounding business operation.
   */
  async postTransactionWithManager(
    dto: PostTransactionDTO,
    manager: EntityManager,
  ): Promise<JournalEntryEntity> {
    return this._postWithManager(dto, manager);
  }

  /**
   * Real-time account balance from the immutable ledger (sum of all postings).
   */
  async getAccountBalance(accountId: string): Promise<BigNumber> {
    const result = await this.dataSource
      .getRepository(LedgerPostingEntity)
      .createQueryBuilder('posting')
      .select('SUM(posting.amount)', 'balance')
      .where('posting.account_id = :accountId', { accountId })
      .getRawOne();

    return new BigNumber(result?.balance ?? 0);
  }

  /**
   * Same as getAccountBalance but executes inside the provided EntityManager
   * (i.e. within an existing transaction, seeing uncommitted changes).
   */
  async getAccountBalanceWithManager(
    accountId: string,
    manager: EntityManager,
  ): Promise<BigNumber> {
    const result = await manager
      .getRepository(LedgerPostingEntity)
      .createQueryBuilder('posting')
      .select('SUM(posting.amount)', 'balance')
      .where('posting.account_id = :accountId', { accountId })
      .getRawOne();

    return new BigNumber(result?.balance ?? 0);
  }

  // ─── Internal ─────────────────────────────────────────────────────────────

  private async _postWithManager(
    dto: PostTransactionDTO,
    manager: EntityManager,
  ): Promise<JournalEntryEntity> {
    // 1. Verify zero-sum
    const totalSum = dto.postings.reduce(
      (sum, p) => sum.plus(p.amount),
      new BigNumber(0),
    );
    if (!totalSum.isZero()) {
      throw new BadRequestException(
        `Unbalanced transaction: total delta is ${totalSum.toString()}. Must equal 0.`,
      );
    }
    if (dto.postings.length < 2) {
      throw new BadRequestException(
        'A double-entry transaction requires at least 2 postings.',
      );
    }

    // 2. Idempotency check
    const existing = await manager.findOne(JournalEntryEntity, {
      where: { referenceId: dto.referenceId },
    });
    if (existing) {
      throw new ConflictException(
        `Transaction with reference ${dto.referenceId} already processed.`,
      );
    }

    // 3. Create journal header
    const journalEntry = manager.create(JournalEntryEntity, {
      referenceId: dto.referenceId,
      narration: dto.narration,
    });
    const savedJournal = await manager.save(JournalEntryEntity, journalEntry);

    // 4. Lock accounts and create postings
    const postings: LedgerPostingEntity[] = [];
    for (const p of dto.postings) {
      const account = await manager.findOne(AccountEntity, {
        where: { id: p.accountId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!account) {
        throw new BadRequestException(`Account ${p.accountId} not found.`);
      }
      postings.push(
        manager.create(LedgerPostingEntity, {
          journalEntry: savedJournal,
          account,
          amount: p.amount,
        }),
      );
    }

    await manager.save(LedgerPostingEntity, postings);
    savedJournal.postings = postings;
    return savedJournal;
  }
}
