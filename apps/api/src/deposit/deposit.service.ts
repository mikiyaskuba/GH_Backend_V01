import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DepositRequestEntity, DepositStatus } from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import { VerifyEtService } from './verify-et.service';
import { BigNumber } from 'bignumber.js';

@Injectable()
export class DepositService {
  constructor(
    @InjectRepository(DepositRequestEntity)
    private depositRepo: Repository<DepositRequestEntity>,
    private verifyEtService: VerifyEtService,
    private coreLedger: CoreLedgerService,
  ) {}

  async initiateDeposit(memberId: string, amount: string, bankReference: string) {
    // 1. Ensure the reference hasn't been submitted before
    const existing = await this.depositRepo.findOne({ where: { bankReference } });
    if (existing) {
      throw new BadRequestException('This bank reference has already been processed.');
    }

    // 2. Save the pending request
    const depositRequest = this.depositRepo.create({
      member: { id: memberId },
      amount,
      bankReference,
      status: DepositStatus.PENDING
    });
    await this.depositRepo.save(depositRequest);

    // 3. Verify with external API
    const isValid = await this.verifyEtService.validateTransaction(bankReference, amount);

    if (!isValid) {
      depositRequest.status = DepositStatus.REJECTED;
      await this.depositRepo.save(depositRequest);
      throw new BadRequestException('Transaction verification failed. Please check the reference and amount.');
    }

    // 4. Verification passed, update status
    depositRequest.status = DepositStatus.VERIFIED;
    await this.depositRepo.save(depositRequest);

    // 5. Post to Core Ledger
    // (You will need to fetch the actual Account IDs for the SACCO Bank and Member Savings here)
    const saccoBankAccountId = '...'; 
    const memberSavingsAccountId = '...'; 

    await this.coreLedger.postTransaction({
      referenceId: `DEP-${depositRequest.id}`,
      narration: `Member Deposit via ${bankReference}`,
      postings: [
        { accountId: saccoBankAccountId, amount: new BigNumber(amount) }, // Debit (Asset increases)
        { accountId: memberSavingsAccountId, amount: new BigNumber(`-${amount}`) } // Credit (Liability to member increases)
      ]
    });

    // 6. Finalize state
    depositRequest.status = DepositStatus.POSTED;
    return this.depositRepo.save(depositRequest);
  }
}