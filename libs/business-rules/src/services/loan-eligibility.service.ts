import { Injectable, BadRequestException } from '@nestjs/common';
import BigNumber from 'bignumber.js';

export interface LoanEligibilityCheck {
  isEligible: boolean;
  maxEligibleAmount: string;
  reasons: string[];
}

@Injectable()
export class LoanEligibilityService {
  /**
   * Evaluates if a member is eligible for a loan based on SACCO rules.
   */
  evaluateEligibility(params: {
    consecutiveSavingsMonths: number;
    totalSavingsAndShares: BigNumber | string;
    requestedAmount: BigNumber | string;
    maritalStatusCertDate?: Date;
    isSingle: boolean;
  }): LoanEligibilityCheck {
    const reasons: string[] = [];
    const requested = new BigNumber(params.requestedAmount);
    const totalEquity = new BigNumber(params.totalSavingsAndShares);

    // Rule 1: Minimum 6 consecutive savings months required
    if (params.consecutiveSavingsMonths < 6) {
      reasons.push(
        `Member has only ${params.consecutiveSavingsMonths} consecutive savings months. Minimum 6 required.`,
      );
    }

    // Rule 2: Maximum Loan Multiplier (4x total shares & savings)
    const maxAllowed = totalEquity.times(4);
    if (requested.isGreaterThan(maxAllowed)) {
      reasons.push(
        `Requested loan (${requested.toFixed(2)}) exceeds 4x equity limit of ${maxAllowed.toFixed(2)}.`,
      );
    }

    // Rule 3: Single Status Certificate Validity (< 6 months old)
    if (params.isSingle) {
      if (!params.maritalStatusCertDate) {
        reasons.push('Single status certificate date is required.');
      } else {
        const sixMonthsAgo = new Date();
        sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

        if (new Date(params.maritalStatusCertDate) < sixMonthsAgo) {
          reasons.push('Single status certificate is older than 6 months and must be renewed.');
        }
      }
    }

    return {
      isEligible: reasons.length === 0,
      maxEligibleAmount: maxAllowed.toFixed(4),
      reasons,
    };
  }
}