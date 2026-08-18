import { Injectable, BadRequestException } from '@nestjs/common';
import BigNumber from 'bignumber.js';

export interface LoanEligibilityCheck {
  isEligible: boolean;
  maxEligibleAmount: string;
  isUnsecuredEligible: boolean;
  preSavingsRequiredAmount: string;
  preSavingsRate: string;
  serviceChargeAmount: string; // 1%
  insuranceAmount: string;     // 2%
  netDisbursementAmount: string; // 97%
  reasons: string[];
}

@Injectable()
export class LoanEligibilityService {
  /**
   * Evaluates if a member is eligible for a loan based on SACCO rules (R-04 to R-13).
   */
  evaluateEligibility(params: {
    consecutiveSavingsMonths: number;
    totalSavingsAndShares: BigNumber | string;
    requestedAmount: BigNumber | string;
    maritalStatusCertDate?: Date;
    isSingle: boolean;
    useAacuscbCeiling?: boolean;
  }): LoanEligibilityCheck {
    const reasons: string[] = [];
    const requested = new BigNumber(params.requestedAmount);
    const totalEquity = new BigNumber(params.totalSavingsAndShares);

    // Rule R-04: Minimum 6 consecutive savings months required
    if (params.consecutiveSavingsMonths < 6) {
      reasons.push(
        `Member has only ${params.consecutiveSavingsMonths} consecutive savings months. Minimum 6 required.`,
      );
    }

    // Rule R-05: Maximum Loan Multiplier (4x total shares & savings)
    const maxMultiplierAllowed = totalEquity.times(4);
    if (requested.isGreaterThan(maxMultiplierAllowed)) {
      reasons.push(
        `Requested loan (${requested.toFixed(2)}) exceeds 4x equity limit of ${maxMultiplierAllowed.toFixed(2)}.`,
      );
    }

    // Rule R-12 & R-13: Loan Ceilings
    const maxCeiling = params.useAacuscbCeiling
      ? new BigNumber(2200000) // ETB 2.2M with AACUSCB
      : new BigNumber(1200000); // ETB 1.2M Internal
    
    if (requested.isGreaterThan(maxCeiling)) {
      reasons.push(
        `Requested loan (${requested.toFixed(2)}) exceeds maximum ceiling of ${maxCeiling.toFixed(2)} ETB.`,
      );
    }

    // Rule R-06 & R-07: Tiered Pre-savings threshold (25% standard, 30% for > 500k)
    const preSavingsRate = requested.isGreaterThan(500000)
      ? new BigNumber('0.30')
      : new BigNumber('0.25');
    const preSavingsRequired = requested.times(preSavingsRate);

    if (totalEquity.isLessThan(preSavingsRequired)) {
      reasons.push(
        `Total deposits (${totalEquity.toFixed(2)} ETB) are below the required pre-savings threshold of ` +
        `${(preSavingsRate.times(100)).toFixed(0)}% (${preSavingsRequired.toFixed(2)} ETB).`,
      );
    }

    // Rule R-11: Unsecured loan ceiling (<= ETB 500,000)
    const isUnsecuredEligible = requested.isLessThanOrEqualTo(500000);

    // Rule: Single Status Certificate Validity (< 6 months old)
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

    // Deductions: 1% Service Charge (R-09), 2% Insurance (R-10)
    const serviceCharge = requested.times('0.01');
    const insurance = requested.times('0.02');
    const netDisbursement = requested.minus(serviceCharge).minus(insurance);

    const effectiveMax = BigNumber.min(maxMultiplierAllowed, maxCeiling);

    return {
      isEligible: reasons.length === 0,
      maxEligibleAmount: effectiveMax.toFixed(4),
      isUnsecuredEligible,
      preSavingsRequiredAmount: preSavingsRequired.toFixed(4),
      preSavingsRate: preSavingsRate.toFixed(2),
      serviceChargeAmount: serviceCharge.toFixed(4),
      insuranceAmount: insurance.toFixed(4),
      netDisbursementAmount: netDisbursement.toFixed(4),
      reasons,
    };
  }

  /**
   * Helper to calculate standard disbursement deductions (1% service, 2% insurance).
   */
  calculateDisbursementDeductions(principalAmount: BigNumber | string) {
    const principal = new BigNumber(principalAmount);
    const serviceCharge = principal.times('0.01');
    const insurance = principal.times('0.02');
    const netDisbursed = principal.minus(serviceCharge).minus(insurance);

    return {
      principal: principal.toFixed(4),
      serviceCharge: serviceCharge.toFixed(4),
      insurance: insurance.toFixed(4),
      netDisbursed: netDisbursed.toFixed(4),
    };
  }

  /**
   * Helper to calculate late payment penalties (SS-034).
   * Default: 5% annual penalty on overdue amount proportional to overdue days.
   */
  calculateLatePenalty(
    overdueAmount: BigNumber | string,
    daysOverdue: number,
    annualPenaltyRate: string = '0.05',
  ): string {
    if (daysOverdue <= 0) return '0.0000';
    const amount = new BigNumber(overdueAmount);
    const rate = new BigNumber(annualPenaltyRate);
    const dailyRate = rate.dividedBy(365);
    const penalty = amount.times(dailyRate).times(daysOverdue);
    return penalty.toFixed(4);
  }
}