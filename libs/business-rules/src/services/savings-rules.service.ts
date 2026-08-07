import { Injectable, BadRequestException } from '@nestjs/common';
import BigNumber from 'bignumber.js';

export interface QuarterlyInterestResult {
  grossInterest: string;
  serviceFee: string; // 10% withholding tax deduction
  netInterest: string;
  newBalance: string;
}

export interface EarlyBreakResult {
  penaltyApplied: boolean;
  adjustedInterestRate: string; // BigNumber string — reverts to 7% per annum
  earnedInterest: string;
  principalReturned: string;
}

@Injectable()
export class SavingsRulesService {
  /**
   * Calculates quarterly compound interest earned over a 3-month cycle.
   *
   * NOTE: annualRate MUST be passed as a string (e.g. '0.07') to avoid
   * IEEE-754 floating-point representation errors.
   */
  calculateQuarterlyInterest(
    remainingBalance: BigNumber | string | number,
    annualRate: string | BigNumber = '0.07', // string default preserves precision
  ): QuarterlyInterestResult {
    const balance = new BigNumber(remainingBalance);
    const rate = new BigNumber(annualRate); // wraps string — no float imprecision

    if (balance.isLessThanOrEqualTo(0)) {
      return {
        grossInterest: '0.0000',
        serviceFee: '0.0000',
        netInterest: '0.0000',
        newBalance: balance.toFixed(4),
      };
    }

    // Quarterly Rate = Annual Rate / 4 quarters
    const quarterlyRate = rate.dividedBy(4);

    // Gross Interest = Balance × Quarterly Rate
    const grossInterest = balance.times(quarterlyRate);

    // 10% withholding tax / service fee on earned interest
    const serviceFee = grossInterest.times(new BigNumber('0.1'));

    // Net interest credited to member account
    const netInterest = grossInterest.minus(serviceFee);
    const newBalance = balance.plus(netInterest);

    return {
      grossInterest: grossInterest.toFixed(4),
      serviceFee: serviceFee.toFixed(4),
      netInterest: netInterest.toFixed(4),
      newBalance: newBalance.toFixed(4),
    };
  }

  /**
   * Calculates interest payout when a member breaks a Time Deposit early.
   * Rule: No monetary penalty, but the rate drops to the base Regular Savings rate (7%).
   */
  calculateTimeDepositEarlyBreak(
    principalAmount: BigNumber | string | number,
    daysHeld: number,
    _agreedRate: string | number, // kept for signature compatibility
  ): EarlyBreakResult {
    const principal = new BigNumber(principalAmount);
    if (daysHeld <= 0) {
      throw new BadRequestException('Days held must be greater than zero.');
    }

    const BASE_RATE = new BigNumber('0.07'); // 7% per annum — string for precision
    const dailyRate = BASE_RATE.dividedBy(365);
    const grossInterest = principal.times(dailyRate).times(daysHeld);
    const serviceFee = grossInterest.times(new BigNumber('0.1'));
    const netInterest = grossInterest.minus(serviceFee);

    return {
      penaltyApplied: false,
      adjustedInterestRate: BASE_RATE.toFixed(4),
      earnedInterest: netInterest.toFixed(4),
      principalReturned: principal.toFixed(4),
    };
  }
}
