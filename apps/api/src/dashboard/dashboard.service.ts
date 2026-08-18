import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import BigNumber from 'bignumber.js';
import {
  AccountEntity,
  AccountType,
  LoanApplicationEntity,
  LoanStatus,
  MemberEntity,
  ShareHoldingEntity,
} from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import { ReportsService } from '../reports/reports.service';

const SAVINGS_PRODUCT_TYPES = new Set<AccountType>([
  AccountType.REGULAR_SAVINGS,
  AccountType.VOLUNTARY_SAVINGS,
  AccountType.MINOR_SAVINGS,
  AccountType.TIME_DEPOSIT,
  AccountType.CAR_PURCHASE_SAVINGS,
  AccountType.HOME_PURCHASE_SAVINGS,
  AccountType.ASSET_SAVINGS,
]);

/**
 * DashboardService — server-side dashboard stats, filtered by role.
 *
 * All figures are derived live from the immutable ledger / loan records; the
 * client never receives cached or locally computed balances (Phase 1).
 */
@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(ShareHoldingEntity)
    private readonly shareHoldingRepo: Repository<ShareHoldingEntity>,
    @InjectRepository(LoanApplicationEntity)
    private readonly loanAppRepo: Repository<LoanApplicationEntity>,
    private readonly coreLedger: CoreLedgerService,
    private readonly reportsService: ReportsService,
  ) {}

  /** GET /dashboard/me — self-service stats for the authenticated member. */
  async getMemberDashboard(memberId: string) {
    const member = await this.memberRepo.findOne({ where: { id: memberId } });
    if (!member) throw new NotFoundException('Member not found.');

    const accounts = await this.accountRepo.find({
      where: { member: { id: memberId } },
      order: { createdAt: 'ASC' },
    });

    const savings: Array<{ accountType: AccountType; accountNumber: string; balance: string }> = [];
    let regularSavings = new BigNumber(0);
    let shareValue = new BigNumber(0);
    let activeLoanBalance = new BigNumber(0);

    for (const acc of accounts) {
      const balance = await this.coreLedger.getAccountBalance(acc.id);
      if (acc.accountType === AccountType.SHARE_CAPITAL) {
        shareValue = shareValue.plus(balance);
      } else if (acc.accountType === AccountType.LOAN_RECEIVABLE) {
        activeLoanBalance = activeLoanBalance.plus(balance.abs());
      } else if (SAVINGS_PRODUCT_TYPES.has(acc.accountType)) {
        savings.push({
          accountType: acc.accountType,
          accountNumber: acc.accountNumber,
          balance: balance.toFixed(4),
        });
        if (acc.accountType === AccountType.REGULAR_SAVINGS) {
          regularSavings = regularSavings.plus(balance);
        }
      }
    }

    const shareHoldings = await this.shareHoldingRepo.find({
      where: { member: { id: memberId }, isRedeemed: false },
    });
    const totalShares = shareHoldings.reduce((sum, h) => sum + h.numberOfShares, 0);

    const activeLoans = await this.loanAppRepo.find({
      where: [
        { member: { id: memberId }, status: LoanStatus.DISBURSED },
        { member: { id: memberId }, status: LoanStatus.SUBMITTED },
        { member: { id: memberId }, status: LoanStatus.VERIFIED },
        { member: { id: memberId }, status: LoanStatus.APPRAISED },
        { member: { id: memberId }, status: LoanStatus.APPROVED },
      ],
      order: { createdAt: 'DESC' },
    });

    const maxLoanCapacity = regularSavings.plus(shareValue).times(4);

    return {
      generatedAt: new Date().toISOString(),
      member: {
        memberCode: member.memberCode,
        fullName: `${member.firstName} ${member.fatherName} ${member.grandFatherName}`,
        status: member.status,
        role: member.role,
      },
      summary: {
        totalShares,
        shareValue: shareValue.toFixed(4),
        regularSavings: regularSavings.toFixed(4),
        totalSavings: savings
          .reduce((sum, s) => sum.plus(s.balance), new BigNumber(0))
          .toFixed(4),
        activeLoanBalance: activeLoanBalance.toFixed(4),
        maxLoanCapacity: maxLoanCapacity.toFixed(4),
      },
      savings,
      activeLoans: activeLoans.map((loan) => ({
        id: loan.id,
        purpose: loan.purpose,
        principalAmount: new BigNumber(loan.principalAmount).toFixed(4),
        interestRate: new BigNumber(loan.interestRate).toFixed(4),
        tenureMonths: loan.tenureMonths,
        status: loan.status,
        createdAt: loan.createdAt,
      })),
    };
  }

  /** GET /dashboard/staff — back-office KPIs, filtered server-side by role. */
  async getStaffDashboard() {
    const kpis = await this.reportsService.getKpis();

    const pendingLoanApplications = await this.loanAppRepo.count({
      where: { status: LoanStatus.SUBMITTED },
    });
    const appraisedLoanApplications = await this.loanAppRepo.count({
      where: { status: LoanStatus.APPRAISED },
    });

    const recentMembers = await this.memberRepo.find({
      where: { isDeleted: false } as never,
      order: { createdAt: 'DESC' },
      take: 10,
    });

    return {
      generatedAt: new Date().toISOString(),
      kpis,
      loanWorkflow: {
        pendingApplications: pendingLoanApplications,
        appraisedAwaitingApproval: appraisedLoanApplications,
      },
      recentMembers: recentMembers.map((m) => ({
        memberCode: m.memberCode,
        fullName: `${m.firstName} ${m.fatherName} ${m.grandFatherName}`,
        phoneNumber: m.phoneNumber,
        status: m.status,
        createdAt: m.createdAt,
      })),
    };
  }
}
