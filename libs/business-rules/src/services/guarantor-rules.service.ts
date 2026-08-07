import { Injectable, BadRequestException } from '@nestjs/common';
import BigNumber from 'bignumber.js';

export interface GuarantorInput {
  guarantorMemberId: string;
  availableSavingsAndShares: BigNumber | string; // Unencumbered balance
  alreadyLockedAmount: BigNumber | string;       // Sum of active GuarantorAllocation locks
  proposedLockAmount: BigNumber | string;        // Amount requested to lock for this loan
}

export interface GuarantorValidationResult {
  isValid: boolean;
  guarantorMemberId: string;
  availableAfterLock: string;
  reasons: string[];
}

export interface GuarantorRulesResult {
  allValid: boolean;
  totalLockedAmount: string;
  results: GuarantorValidationResult[];
}

@Injectable()
export class GuarantorRulesService {
  /**
   * Verifies that all proposed guarantors have sufficient unencumbered savings/shares
   * to cover their proposed lock amounts.
   *
   * Rule: A guarantor's (availableSavingsAndShares - alreadyLockedAmount) must be
   * >= proposedLockAmount. No over-encumbering of funds is allowed.
   */
  validateGuarantors(guarantors: GuarantorInput[]): GuarantorRulesResult {
    if (!guarantors || guarantors.length === 0) {
      throw new BadRequestException('At least one guarantor is required for a loan application.');
    }

    const results: GuarantorValidationResult[] = [];
    let totalLockedAmount = new BigNumber(0);

    for (const guarantor of guarantors) {
      const available = new BigNumber(guarantor.availableSavingsAndShares);
      const alreadyLocked = new BigNumber(guarantor.alreadyLockedAmount);
      const proposed = new BigNumber(guarantor.proposedLockAmount);
      const reasons: string[] = [];

      // Unencumbered balance = total savings/shares minus already locked amounts
      const unencumbered = available.minus(alreadyLocked);

      if (proposed.isLessThanOrEqualTo(0)) {
        reasons.push(`Proposed lock amount must be greater than zero.`);
      }

      if (unencumbered.isLessThan(proposed)) {
        reasons.push(
          `Guarantor has only ${unencumbered.toFixed(2)} ETB unencumbered ` +
          `(${available.toFixed(2)} total − ${alreadyLocked.toFixed(2)} already locked). ` +
          `Proposed lock of ${proposed.toFixed(2)} ETB exceeds available balance.`,
        );
      }

      const availableAfterLock = unencumbered.minus(proposed);

      results.push({
        isValid: reasons.length === 0,
        guarantorMemberId: guarantor.guarantorMemberId,
        availableAfterLock: availableAfterLock.toFixed(4),
        reasons,
      });

      if (reasons.length === 0) {
        totalLockedAmount = totalLockedAmount.plus(proposed);
      }
    }

    return {
      allValid: results.every((r) => r.isValid),
      totalLockedAmount: totalLockedAmount.toFixed(4),
      results,
    };
  }

  /**
   * Calculates the proportional release amount for each guarantor when a
   * principal payment is made (releases locks proportionally to the loan paydown).
   */
  calculateProportionalRelease(
    totalPrincipalOutstanding: BigNumber | string,
    principalRepaid: BigNumber | string,
    allocations: Array<{ guarantorMemberId: string; lockedAmount: BigNumber | string }>,
  ): Array<{ guarantorMemberId: string; releaseAmount: string }> {
    const outstanding = new BigNumber(totalPrincipalOutstanding);
    const repaid = new BigNumber(principalRepaid);

    if (outstanding.isLessThanOrEqualTo(0)) {
      // Loan fully paid — release all remaining locks
      return allocations.map((a) => ({
        guarantorMemberId: a.guarantorMemberId,
        releaseAmount: new BigNumber(a.lockedAmount).toFixed(4),
      }));
    }

    const repaymentRatio = repaid.dividedBy(outstanding.plus(repaid));

    return allocations.map((a) => ({
      guarantorMemberId: a.guarantorMemberId,
      releaseAmount: new BigNumber(a.lockedAmount).times(repaymentRatio).toFixed(4),
    }));
  }
}
