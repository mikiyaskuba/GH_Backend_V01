import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import BigNumber from 'bignumber.js';

import {
  MemberEntity,
  AccountEntity,
  AccountType,
  LoanStatus,
  LoanScheduleStatus,
  GuarantorAllocationStatus,
  LoanApplicationEntity,
  LoanScheduleEntity,
  GuarantorAllocationEntity,
  LoanProductEntity,
  JournalEntryEntity,
  LedgerPostingEntity,
} from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import { LoanEligibilityService, GuarantorRulesService } from '@app/business-rules';

import { ApplyLoanDto } from './dto/apply-loan.dto';
import { ApproveLoanDto } from './dto/approve-loan.dto';
import { RepayLoanDto } from './dto/repay-loan.dto';
import { RequestLoanDto } from './dto/request-loan.dto';

@Injectable()
export class LoanService {
  constructor(
    @InjectRepository(LoanApplicationEntity)
    private readonly loanAppRepo: Repository<LoanApplicationEntity>,
    @InjectRepository(LoanScheduleEntity)
    private readonly scheduleRepo: Repository<LoanScheduleEntity>,
    @InjectRepository(GuarantorAllocationEntity)
    private readonly guarantorAllocRepo: Repository<GuarantorAllocationEntity>,
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(LoanProductEntity)
    private readonly productRepo: Repository<LoanProductEntity>,
    @InjectRepository(JournalEntryEntity)
    private readonly journalRepo: Repository<JournalEntryEntity>,
    private readonly dataSource: DataSource,
    private readonly coreLedger: CoreLedgerService,
    private readonly loanEligibilityService: LoanEligibilityService,
    private readonly guarantorRulesService: GuarantorRulesService,
  ) {}

  // ─── Helpers ──────────────────────────────────────────────────────────────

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

  /**
   * better-sqlite3 does not support pessimistic row locks (single-writer,
   * serialized); only apply them on drivers that support them (e.g. Postgres).
   */
  private pessimisticLockOption(): { lock?: { mode: 'pessimistic_write' } } {
    const type = (this.dataSource.driver as { options?: { type?: string } })
      ?.options?.type;
    return type === 'better-sqlite3' ? {} : { lock: { mode: 'pessimistic_write' } };
  }

  /** Sum of REGULAR_SAVINGS + SHARE_CAPITAL + MINOR_SAVINGS balances for a member. */
  private async getMemberEquity(memberId: string): Promise<BigNumber> {
    const accounts = await this.accountRepo.find({
      where: { member: { id: memberId } },
      relations: { member: true },
    });
    let equity = new BigNumber(0);
    for (const acc of accounts) {
      if (
        acc.accountType === AccountType.REGULAR_SAVINGS ||
        acc.accountType === AccountType.SHARE_CAPITAL ||
        acc.accountType === AccountType.MINOR_SAVINGS
      ) {
        equity = equity.plus(await this.coreLedger.getAccountBalance(acc.id));
      }
    }
    return equity;
  }

  /** Total active guarantor locks already committed for a member (by their ID). */
  private async getGuarantorLockedAmount(memberId: string): Promise<BigNumber> {
    const allocations = await this.guarantorAllocRepo.find({
      where: {
        guarantorMember: { id: memberId },
        status: GuarantorAllocationStatus.ACTIVE,
      },
      relations: { guarantorMember: true },
    });
    return allocations.reduce(
      (sum, a) => sum.plus(new BigNumber(a.lockedAmount)),
      new BigNumber(0),
    );
  }

  // ─── Amortization (Reducing Balance) ──────────────────────────────────────

  /**
   * Generates a reducing-balance amortization schedule.
   * Monthly EMI = P × r × (1+r)^n / ((1+r)^n − 1)
   * All arithmetic is done in BigNumber to eliminate floating-point drift.
   */
  private buildAmortizationSchedule(
    principal: BigNumber,
    annualRate: BigNumber,
    tenureMonths: number,
    disbursedAt: Date,
  ): Array<{
    installmentNumber: number;
    dueDate: Date;
    principalDue: BigNumber;
    interestDue: BigNumber;
    totalDue: BigNumber;
  }> {
    const monthlyRate = annualRate.dividedBy(12);

    let emi: BigNumber;
    if (monthlyRate.isZero()) {
      emi = principal.dividedBy(tenureMonths);
    } else {
      const onePlusR = monthlyRate.plus(1);
      const factor = onePlusR.exponentiatedBy(tenureMonths);
      emi = principal.times(monthlyRate).times(factor).dividedBy(factor.minus(1));
    }

    const schedule: ReturnType<typeof this.buildAmortizationSchedule> = [];
    let outstandingBalance = principal;

    for (let i = 1; i <= tenureMonths; i++) {
      const interestDue = outstandingBalance.times(monthlyRate);
      // Last installment: clear rounding residual
      const principalDue = i === tenureMonths
        ? outstandingBalance
        : emi.minus(interestDue);
      const totalDue = principalDue.plus(interestDue);

      const dueDate = new Date(disbursedAt);
      dueDate.setMonth(dueDate.getMonth() + i);

      schedule.push({ installmentNumber: i, dueDate, principalDue, interestDue, totalDue });
      outstandingBalance = outstandingBalance.minus(principalDue);
      if (outstandingBalance.isLessThan(0)) outstandingBalance = new BigNumber(0);
    }
    return schedule;
  }

  // ─── Public API ────────────────────────────────────────────────────────────

  /**
   * POST /loans/apply
   *
   * Steps (all inside one transaction after pre-flight checks):
   *  1. Validate principal > 0.
   *  2. Check member eligibility (savings history, 4× equity cap, cert age).
   *  3. Validate guarantors: no self-guarantee, no duplicates.
   *  4. Open TX → row-lock guarantor accounts → re-read balances → validate sufficiency.
   *  5. Persist LoanApplicationEntity + GuarantorAllocationEntity rows.
   *  6. Commit.
   */
  async applyForLoan(dto: ApplyLoanDto): Promise<LoanApplicationEntity> {
    const principal = new BigNumber(dto.principalAmount);
    const interestRate = new BigNumber(dto.interestRate);

    if (principal.isLessThanOrEqualTo(0)) {
      throw new BadRequestException('Principal amount must be greater than zero.');
    }
    if (interestRate.isLessThan(0)) {
      throw new BadRequestException('Interest rate cannot be negative.');
    }
    if (dto.guarantors.length === 0) {
      throw new BadRequestException('At least one guarantor is required.');
    }

    const member = await this.memberRepo.findOne({ where: { memberCode: dto.memberCode } });
    if (!member) throw new NotFoundException(`Member ${dto.memberCode} not found.`);

    // ── Self-guarantee and duplicate guarantor check ──
    const guarantorIds = dto.guarantors.map((g) => g.guarantorMemberId);
    if (guarantorIds.includes(member.id)) {
      throw new BadRequestException('A member cannot guarantee their own loan.');
    }
    const uniqueIds = new Set(guarantorIds);
    if (uniqueIds.size !== guarantorIds.length) {
      throw new BadRequestException('Duplicate guarantors are not allowed.');
    }

    // ── Eligibility (no DB writes, no locks needed) ──
    const totalEquity = await this.getMemberEquity(member.id);
    const eligibility = this.loanEligibilityService.evaluateEligibility({
      consecutiveSavingsMonths: member.consecutiveSavingsMonths,
      totalSavingsAndShares: totalEquity,
      requestedAmount: principal,
      maritalStatusCertDate: member.maritalStatusCertDate,
      isSingle: !!member.maritalStatusCertDate,
    });
    if (!eligibility.isEligible) {
      throw new BadRequestException({ message: 'Loan eligibility check failed.', reasons: eligibility.reasons });
    }

    // ── Validate all guarantor members exist before opening the TX ──
    const guarantorMembers = await Promise.all(
      guarantorIds.map(async (id) => {
        const gm = await this.memberRepo.findOne({ where: { id } });
        if (!gm) throw new NotFoundException(`Guarantor member ${id} not found.`);
        return gm;
      }),
    );

    // ── Open TX: row-lock guarantor savings accounts, re-read balances ──
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Lock ALL collateral accounts FOR UPDATE for every guarantor to prevent
      // concurrent applications from double-spending the same funds.
      // We also query existing allocations inside the TX so we see committed locks.
      const COLLATERAL_TYPES = [
        AccountType.REGULAR_SAVINGS,
        AccountType.SHARE_CAPITAL,
        AccountType.MINOR_SAVINGS,
      ];

      const guarantorValidationInputs = await Promise.all(
        dto.guarantors.map(async (g, idx) => {
          const gMember = guarantorMembers[idx];

          // Fetch all collateral accounts for this guarantor
          const allAccounts = await queryRunner.manager.find(AccountEntity, {
            where: { member: { id: gMember.id } },
            relations: { member: true },
          });

          const collateralAccounts = allAccounts.filter((acc) =>
            COLLATERAL_TYPES.includes(acc.accountType),
          );

          // Row-lock every collateral account to block concurrent applications
          for (const acc of collateralAccounts) {
            await queryRunner.manager.findOne(AccountEntity, {
              where: { id: acc.id },
              ...this.pessimisticLockOption(),
            });
          }

          // Calculate available equity using the locked snapshot
          let availableEquity = new BigNumber(0);
          for (const acc of collateralAccounts) {
            availableEquity = availableEquity.plus(
              await this.coreLedger.getAccountBalanceWithManager(acc.id, queryRunner.manager),
            );
          }

          // Read existing active allocations inside the TX to see concurrent locks
          const existingAllocations = await queryRunner.manager.find(
            GuarantorAllocationEntity,
            {
              where: {
                guarantorMember: { id: gMember.id },
                status: GuarantorAllocationStatus.ACTIVE,
              },
              relations: { guarantorMember: true },
            },
          );
          const alreadyLocked = existingAllocations.reduce(
            (sum, a) => sum.plus(new BigNumber(a.lockedAmount)),
            new BigNumber(0),
          );

          // Identify the primary savings account to mark isLocked on
          const savingsAcc = collateralAccounts.find(
            (acc) => acc.accountType === AccountType.REGULAR_SAVINGS,
          ) ?? null;

          return {
            guarantorMemberId: gMember.id,
            availableSavingsAndShares: availableEquity,
            alreadyLockedAmount: alreadyLocked,
            proposedLockAmount: g.proposedLockAmount,
            savingsAcc,
          };
        }),
      );

      // Run guarantor rule validation with locked values
      const guarantorResult = this.guarantorRulesService.validateGuarantors(
        guarantorValidationInputs,
      );
      if (!guarantorResult.allValid) {
        throw new BadRequestException({
          message: 'Guarantor validation failed.',
          details: guarantorResult.results.filter((r) => !r.isValid),
        });
      }

      // Create loan application
      const loanApp = queryRunner.manager.create(LoanApplicationEntity, {
        member,
        principalAmount: principal,
        interestRate,
        tenureMonths: dto.tenureMonths,
        purpose: dto.purpose,
        status: LoanStatus.SUBMITTED,
      });
      const savedLoan = await queryRunner.manager.save(LoanApplicationEntity, loanApp);

      // Create guarantor allocation rows + mark savings accounts locked
      for (let i = 0; i < dto.guarantors.length; i++) {
        const g = dto.guarantors[i];
        const { savingsAcc } = guarantorValidationInputs[i];

        await queryRunner.manager.save(
          GuarantorAllocationEntity,
          queryRunner.manager.create(GuarantorAllocationEntity, {
            loanApplication: savedLoan,
            guarantorMember: guarantorMembers[i],
            lockedAmount: new BigNumber(g.proposedLockAmount),
            status: GuarantorAllocationStatus.ACTIVE,
          }),
        );

        if (savingsAcc) {
          savingsAcc.isLocked = true;
          await queryRunner.manager.save(AccountEntity, savingsAcc);
        }
      }

      await queryRunner.commitTransaction();
      return savedLoan;
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * POST /loans/:id/disburse
   *
   * Fully atomic: amortization schedule generation, status update, and the
   * double-entry ledger posting all happen in a single DB transaction.
   * A failure at the ledger step rolls back the schedule — no partial state.
   */
  async disburseLoan(
    loanId: string,
    _dto: ApproveLoanDto,
    currentUser?: { id: string; role: string },
  ): Promise<LoanApplicationEntity> {
    const loan = await this.loanAppRepo.findOne({
      where: { id: loanId },
      relations: { member: true },
    });
    if (!loan) throw new NotFoundException(`Loan ${loanId} not found.`);
    if (loan.status !== LoanStatus.SUBMITTED && loan.status !== LoanStatus.APPROVED) {
      throw new ConflictException(
        `Loan is ${loan.status}; must be SUBMITTED or APPROVED to disburse.`,
      );
    }

    // Separation of Duties: Approver cannot disburse the same loan (spec §6)
    if (
      currentUser &&
      loan.approvedByUserId &&
      loan.approvedByUserId === currentUser.id &&
      currentUser.role !== 'SYSTEM_ADMIN'
    ) {
      throw new ForbiddenException(
        'Separation of Duties violation: The officer who approved this loan cannot also disburse it.',
      );
    }

    // Resolve system account before opening the main transaction
    const interestIncomeAccount = await this.getOrCreateSystemAccount(
      'SYS-INTEREST-INCOME',
      AccountType.INTEREST_INCOME,
    );

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // ── Find or create LOAN_RECEIVABLE account (locked) ──
      let loanReceivableAccount = await queryRunner.manager.findOne(AccountEntity, {
        where: {
          member: { id: loan.member.id },
          accountType: AccountType.LOAN_RECEIVABLE,
        },
        relations: { member: true },
        ...this.pessimisticLockOption(),
      });
      if (!loanReceivableAccount) {
        loanReceivableAccount = queryRunner.manager.create(AccountEntity, {
          member: loan.member,
          accountNumber: `${loan.member.memberCode}-LR-${Date.now()}`,
          accountType: AccountType.LOAN_RECEIVABLE,
        });
        loanReceivableAccount = await queryRunner.manager.save(
          AccountEntity,
          loanReceivableAccount,
        );
      }

      // ── Lock member savings account ──
      const savingsAccount = await queryRunner.manager.findOne(AccountEntity, {
        where: {
          member: { id: loan.member.id },
          accountType: AccountType.REGULAR_SAVINGS,
        },
        relations: { member: true },
        ...this.pessimisticLockOption(),
      });
      if (!savingsAccount) throw new BadRequestException('Member has no savings account.');

      // ── Generate amortization schedule ──
      const disbursedAt = new Date();
      const schedule = this.buildAmortizationSchedule(
        new BigNumber(loan.principalAmount),
        new BigNumber(loan.interestRate),
        loan.tenureMonths,
        disbursedAt,
      );

      for (const installment of schedule) {
        await queryRunner.manager.save(
          LoanScheduleEntity,
          queryRunner.manager.create(LoanScheduleEntity, {
            loanApplication: loan,
            installmentNumber: installment.installmentNumber,
            dueDate: installment.dueDate,
            principalDue: installment.principalDue,
            interestDue: installment.interestDue,
            totalDue: installment.totalDue,
            paidAmount: new BigNumber(0),
            status: LoanScheduleStatus.UNPAID,
          }),
        );
      }

      // ── Update loan status ──
      loan.status = LoanStatus.DISBURSED;
      loan.disbursedAt = disbursedAt;
      await queryRunner.manager.save(LoanApplicationEntity, loan);

      // ── Post balanced ledger entry — inside the SAME transaction ──
      //
      // Double-entry disbursement (both sum to zero):
      //   Credit REGULAR_SAVINGS (+principal): loan proceeds land in member's savings
      //   Debit  LOAN_RECEIVABLE (-principal): SACCO records the receivable asset
      //
      const principal = new BigNumber(loan.principalAmount);
      await this.coreLedger.postTransactionWithManager(
        {
          referenceId: `LOAN-DISBURSE-${loan.id}`,
          narration: `Loan disbursement — ${loan.member.memberCode} — ${loan.purpose}`,
          postings: [
            // Credit savings: loan proceeds credited to member's savings account
            { accountId: savingsAccount.id, amount: principal },
            // Debit loan receivable: SACCO records outstanding receivable (debit = negative)
            { accountId: loanReceivableAccount.id, amount: principal.negated() },
          ],
        },
        queryRunner.manager,
      );

      await queryRunner.commitTransaction();
      return loan;
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * POST /loans/:id/repay
   *
   * Everything — preflight validation, schedule updates, allocation releases,
   * loan closure, and ledger posting — executes inside a SINGLE transaction
   * with pessimistic row locks on both the loan and all pending installments.
   * This eliminates the race window where two concurrent repayments could read
   * the same outstanding balance and both post against it.
   *
   * Guarantor lock release uses the LOAN_RECEIVABLE ledger balance
   * (accurate, includes all prior partial payments) rather than counting
   * fully-paid installments (which ignores partial-payment history).
   */
  async repayLoan(loanId: string, dto: RepayLoanDto): Promise<{ applied: LoanScheduleEntity[] }> {
    const repaymentAmount = new BigNumber(dto.amount);
    if (repaymentAmount.isLessThanOrEqualTo(0)) {
      throw new BadRequestException('Repayment amount must be greater than zero.');
    }

    // Resolve system account outside the TX (short idempotent lookup/create)
    const interestIncomeAccount = await this.getOrCreateSystemAccount(
      'SYS-INTEREST-INCOME',
      AccountType.INTEREST_INCOME,
    );

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // ── Lock the loan row for the duration of this TX ──
      const loan = await queryRunner.manager.findOne(LoanApplicationEntity, {
        where: { id: loanId },
        relations: { member: true },
        ...this.pessimisticLockOption(),
      });
      if (!loan) throw new NotFoundException(`Loan ${loanId} not found.`);
      if (loan.status !== LoanStatus.DISBURSED) {
        throw new ConflictException(
          `Loan is ${loan.status}; only DISBURSED loans accept repayments.`,
        );
      }

      // ── Lock all pending installments to prevent concurrent reads ──
      const pendingInstallments = await queryRunner.manager.find(LoanScheduleEntity, {
        where: [
          { loanApplication: { id: loanId }, status: LoanScheduleStatus.UNPAID },
          { loanApplication: { id: loanId }, status: LoanScheduleStatus.PARTIAL },
          { loanApplication: { id: loanId }, status: LoanScheduleStatus.OVERDUE },
        ],
        order: { dueDate: 'ASC' },
        relations: { loanApplication: true },
        ...this.pessimisticLockOption(),
      });

      if (pendingInstallments.length === 0) {
        throw new ConflictException('All installments are already paid.');
      }

      // ── Overpayment guard — evaluated against locked data ──
      const totalOutstanding = pendingInstallments.reduce(
        (sum, i) =>
          sum.plus(new BigNumber(i.totalDue).minus(new BigNumber(i.paidAmount))),
        new BigNumber(0),
      );
      if (repaymentAmount.isGreaterThan(totalOutstanding)) {
        throw new BadRequestException(
          `Repayment ${repaymentAmount.toFixed(4)} exceeds outstanding ` +
          `${totalOutstanding.toFixed(4)}. Overpayments are not accepted.`,
        );
      }

      // ── Lock account rows ──
      const loanReceivableAccount = await queryRunner.manager.findOne(AccountEntity, {
        where: { member: { id: loan.member.id }, accountType: AccountType.LOAN_RECEIVABLE },
        relations: { member: true },
        ...this.pessimisticLockOption(),
      });
      if (!loanReceivableAccount) throw new BadRequestException('Loan receivable account not found.');

      const savingsAccount = await queryRunner.manager.findOne(AccountEntity, {
        where: { member: { id: loan.member.id }, accountType: AccountType.REGULAR_SAVINGS },
        relations: { member: true },
        ...this.pessimisticLockOption(),
      });
      if (!savingsAccount) throw new BadRequestException('Member savings account not found.');

      // ── Record current outstanding principal from ledger BEFORE posting ──
      // LOAN_RECEIVABLE has a negative (debit) balance; negating gives outstanding principal.
      const ledgerBalance = await this.coreLedger.getAccountBalanceWithManager(
        loanReceivableAccount.id,
        queryRunner.manager,
      );
      const outstandingPrincipalBefore = ledgerBalance.abs(); // positive = amount owed

      // ── Apply payments to installments ──
      let remaining = repaymentAmount;
      let totalPrincipalRepaid = new BigNumber(0);
      let totalInterestRepaid = new BigNumber(0);
      const appliedInstallments: LoanScheduleEntity[] = [];

      for (const installment of pendingInstallments) {
        if (remaining.isLessThanOrEqualTo(0)) break;

        const outstanding = new BigNumber(installment.totalDue).minus(
          new BigNumber(installment.paidAmount),
        );
        const payment = BigNumber.minimum(remaining, outstanding);

        // Proportional split — interestPortion + principalPortion = payment (exact)
        const installmentTotal = new BigNumber(installment.totalDue);
        const interestRatio = installmentTotal.isZero()
          ? new BigNumber(0)
          : new BigNumber(installment.interestDue).dividedBy(installmentTotal);
        const interestPortion = payment.times(interestRatio);
        const principalPortion = payment.minus(interestPortion);

        installment.paidAmount = new BigNumber(installment.paidAmount).plus(payment);
        installment.status = installment.paidAmount.isGreaterThanOrEqualTo(
          new BigNumber(installment.totalDue),
        )
          ? LoanScheduleStatus.PAID
          : LoanScheduleStatus.PARTIAL;

        await queryRunner.manager.save(LoanScheduleEntity, installment);
        appliedInstallments.push(installment);

        remaining = remaining.minus(payment);
        totalPrincipalRepaid = totalPrincipalRepaid.plus(principalPortion);
        totalInterestRepaid = totalInterestRepaid.plus(interestPortion);
      }

      // ── Guard against principal overshoot from per-installment rounding ──
      // The proportional split uses schedule values rounded to 2 decimals, so on
      // the final payment totalPrincipalRepaid can exceed the actual outstanding
      // receivable by a few fractions of a cent. Cap principal at the outstanding
      // balance and reclassify the overflow as interest so LOAN_RECEIVABLE clears
      // to exactly zero when the loan closes (books stay balanced).
      const principalOverflow = totalPrincipalRepaid.minus(outstandingPrincipalBefore);
      if (principalOverflow.isGreaterThan(0)) {
        totalPrincipalRepaid = totalPrincipalRepaid.minus(principalOverflow);
        totalInterestRepaid = totalInterestRepaid.plus(principalOverflow);
      }

      // ── Check for full closure ──
      const allInstallments = await queryRunner.manager.find(LoanScheduleEntity, {
        where: { loanApplication: { id: loanId } },
        relations: { loanApplication: true },
      });
      const isFullyRepaid = allInstallments.every((i) => i.status === LoanScheduleStatus.PAID);

      // ── Update guarantor allocations ──
      const allocations = await queryRunner.manager.find(GuarantorAllocationEntity, {
        where: {
          loanApplication: { id: loanId },
          status: GuarantorAllocationStatus.ACTIVE,
        },
        relations: { loanApplication: true, guarantorMember: true },
      });

      if (isFullyRepaid) {
        loan.status = LoanStatus.CLOSED;
        await queryRunner.manager.save(LoanApplicationEntity, loan);

        for (const alloc of allocations) {
          alloc.status = GuarantorAllocationStatus.RELEASED;
          await queryRunner.manager.save(GuarantorAllocationEntity, alloc);

          // Unlock the guarantor's savings account when they have no remaining active locks
          await this._clearAccountLockIfFree(alloc.guarantorMember.id, queryRunner.manager);
        }
      } else if (allocations.length > 0 && outstandingPrincipalBefore.isGreaterThan(0)) {
        // Proportional release using ledger-derived outstanding principal
        // (accurate across all prior partial payments, not just fully-paid installments)
        const releases = this.guarantorRulesService.calculateProportionalRelease(
          outstandingPrincipalBefore,
          totalPrincipalRepaid,
          allocations.map((a) => ({
            guarantorMemberId: a.guarantorMember.id,
            lockedAmount: new BigNumber(a.lockedAmount),
          })),
        );

        for (let idx = 0; idx < allocations.length; idx++) {
          const alloc = allocations[idx];
          const releaseAmount = new BigNumber(releases[idx].releaseAmount);
          alloc.lockedAmount = new BigNumber(alloc.lockedAmount).minus(releaseAmount);
          if (alloc.lockedAmount.isLessThanOrEqualTo(0)) {
            alloc.lockedAmount = new BigNumber(0);
            alloc.status = GuarantorAllocationStatus.RELEASED;
          }
          await queryRunner.manager.save(GuarantorAllocationEntity, alloc);

          // Clear isLocked if this release means the guarantor has no remaining active locks
          if (alloc.status === GuarantorAllocationStatus.RELEASED) {
            await this._clearAccountLockIfFree(alloc.guarantorMember.id, queryRunner.manager);
          }
        }
      }

      // ── Post balanced ledger entry — inside the SAME transaction ──
      //
      // Double-entry repayment (three legs sum to zero):
      //   Debit  REGULAR_SAVINGS  (-repaymentAmount): payment leaves member's savings
      //   Credit LOAN_RECEIVABLE  (+principalPaid):   reduces the outstanding debit balance
      //   Credit INTEREST_INCOME  (+interestPaid):    SACCO earns interest income
      //
      // Zero-sum: -repayment + principal + interest = 0
      // (Holds exactly: totalPrincipalRepaid + totalInterestRepaid == repaymentAmount
      //  because each payment is split as interest + principal with no remainder.)
      //
      const refId = dto.referenceId || `LOAN-REPAY-${loanId}-${Date.now()}`;
      await this.coreLedger.postTransactionWithManager(
        {
          referenceId: refId,
          narration: `Loan repayment of ${repaymentAmount.toFixed(4)} ETB — loan ${loanId}`,
          postings: [
            { accountId: savingsAccount.id, amount: repaymentAmount.negated() },
            { accountId: loanReceivableAccount.id, amount: totalPrincipalRepaid },
            { accountId: interestIncomeAccount.id, amount: totalInterestRepaid },
          ],
        },
        queryRunner.manager,
      );

      await queryRunner.commitTransaction();
      return { applied: appliedInstallments };
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Clears `isLocked` on all of a guarantor's savings/collateral accounts
   * if they have NO remaining ACTIVE guarantor allocations across all loans.
   */
  private async _clearAccountLockIfFree(
    guarantorMemberId: string,
    manager: import('typeorm').EntityManager,
  ): Promise<void> {
    const remainingActive = await manager.count(GuarantorAllocationEntity, {
      where: {
        guarantorMember: { id: guarantorMemberId },
        status: GuarantorAllocationStatus.ACTIVE,
      },
    });
    if (remainingActive === 0) {
      // No remaining active locks → unlock all collateral accounts
      const collateralAccounts = await manager.find(AccountEntity, {
        where: { member: { id: guarantorMemberId }, isLocked: true },
        relations: { member: true },
      });
      for (const acc of collateralAccounts) {
        acc.isLocked = false;
        await manager.save(AccountEntity, acc);
      }
    }
  }
  /**
   * POST /loans/request (MEMBER self-service)
   *
   * Lightweight loan request path for mobile members.
   * Creates a SUBMITTED loan application without requiring guarantor UUIDs.
   * A STAFF/ADMIN will review and formally process it via applyForLoan.
   */
  async requestLoan(
    memberId: string,
    dto: RequestLoanDto,
  ): Promise<{ id: string; status: string; message: string }> {
    const member = await this.memberRepo.findOne({ where: { id: memberId } });
    if (!member) throw new NotFoundException('Member not found.');

    const principal = new BigNumber(dto.principalAmount);
    if (principal.isLessThanOrEqualTo(0)) {
      throw new BadRequestException('Principal amount must be greater than zero.');
    }

    // Default interest rate based on tenure
    const tenureYears = Math.ceil(dto.tenureMonths / 12);
    const rateMap: Record<number, number> = {
      1: 0.12, 2: 0.13, 3: 0.14, 4: 0.14, 5: 0.15, 6: 0.16, 7: 0.16, 8: 0.17, 9: 0.17,
    };
    const interestRate = new BigNumber(rateMap[tenureYears] ?? 0.14);

    const loanApp = this.loanAppRepo.create({
      member,
      principalAmount: principal,
      interestRate,
      tenureMonths: dto.tenureMonths,
      purpose: dto.purpose,
      status: LoanStatus.SUBMITTED,
    });
    const saved = await this.loanAppRepo.save(loanApp);

    return {
      id: saved.id,
      status: saved.status,
      message: 'Loan request submitted successfully. A SACCO officer will review your application.',
    };
  }

  /**
   * GET /loans/:id/repay-quote — repayment breakdown for the next payment.
   *
   * Covers every unpaid / partially-paid installment, split into principal and
   * interest using the same proportional ratio the repayment posting applies.
   * Overdue installments accrue a one-time 2% penalty on the outstanding amount
   * (PENALTY_INCOME); the penalty line is informational — the repay endpoint
   * currently posts principal and interest to the ledger only.
   */
  async getRepaymentQuote(loanId: string) {
    const loan = await this.getLoanById(loanId);
    if (loan.status !== LoanStatus.DISBURSED) {
      throw new BadRequestException(
        'A repayment quote is only available for disbursed loans.',
      );
    }

    const installments = await this.scheduleRepo.find({
      where: { loanApplication: { id: loanId } },
      order: { installmentNumber: 'ASC' },
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let principalDue = new BigNumber(0);
    let interestDue = new BigNumber(0);
    let penaltyDue = new BigNumber(0);
    let overdueCount = 0;

    for (const installment of installments) {
      if (installment.status === LoanScheduleStatus.PAID) continue;

      const outstanding = new BigNumber(installment.totalDue).minus(
        new BigNumber(installment.paidAmount),
      );
      if (outstanding.isLessThanOrEqualTo(0)) continue;

      const installmentTotal = new BigNumber(installment.totalDue);
      const interestRatio = installmentTotal.isZero()
        ? new BigNumber(0)
        : new BigNumber(installment.interestDue).dividedBy(installmentTotal);
      principalDue = principalDue.plus(outstanding.times(new BigNumber(1).minus(interestRatio)));
      interestDue = interestDue.plus(outstanding.times(interestRatio));

      const dueDate = new Date(installment.dueDate);
      dueDate.setHours(0, 0, 0, 0);
      if (dueDate.getTime() < today.getTime()) {
        // One-time 2% penalty on the overdue outstanding amount
        penaltyDue = penaltyDue.plus(outstanding.times('0.02'));
        overdueCount++;
      }
    }

    const totalDue = principalDue.plus(interestDue).plus(penaltyDue);

    return {
      loanId,
      memberCode: loan.member.memberCode,
      generatedAt: new Date().toISOString(),
      overdueInstallments: overdueCount,
      breakdown: {
        principalDue: principalDue.toFixed(4),
        interestDue: interestDue.toFixed(4),
        penaltyDue: penaltyDue.toFixed(4),
        totalDue: totalDue.toFixed(4),
      },
      policy: {
        penaltyRate: '0.02',
        note: 'Penalty is a one-time 2% charge on overdue outstanding amounts and is informational only.',
      },
    };
  }

  async getLoanById(loanId: string): Promise<LoanApplicationEntity> {
    const loan = await this.loanAppRepo.findOne({
      where: { id: loanId },
      relations: { member: true, product: true },
    });
    if (!loan) throw new NotFoundException(`Loan ${loanId} not found.`);
    return loan;
  }

  async getLoanSchedule(loanId: string): Promise<LoanScheduleEntity[]> {
    return this.scheduleRepo.find({
      where: { loanApplication: { id: loanId } },
      order: { installmentNumber: 'ASC' },
      relations: { loanApplication: true },
    });
  }

  // ─── Loan workflow stage (SS-022) ─────────────────────────────────────────

  /**
   * PUT /loans/applications/:id/stage
   *
   * Advances the 6-stage workflow: Application → DocCheck → Eligibility →
   * Appraisal → Approval → Disbursement. Disbursement is handled by the
   * dedicated POST /loans/:id/disburse endpoint (GL + amortization).
   *
   * Role gates (separation of duties):
   *  - DocCheck (VERIFIED):     LOAN_OFFICER / MANAGER / ADMIN / STAFF
   *  - Appraisal (APPRAISED):   LOAN_OFFICER / MANAGER / ADMIN
   *  - Approval (APPROVED):     MANAGER / COMMITTEE_CHAIR / ADMIN (approval roles)
   *  - Rejection (REJECTED):    LOAN_OFFICER / MANAGER / ADMIN
   */
  async advanceStage(
    loanId: string,
    dto: {
      newStage: LoanStatus;
      comments?: string;
      approvedAmount?: string;
    },
    currentUser: { id: string; role: string },
  ): Promise<LoanApplicationEntity> {
    const loan = await this.loanAppRepo.findOne({
      where: { id: loanId },
      relations: { member: true, product: true },
    });
    if (!loan) throw new NotFoundException(`Loan ${loanId} not found.`);

    const target = dto.newStage;
    const order = [
      LoanStatus.SUBMITTED,
      LoanStatus.VERIFIED,
      LoanStatus.APPRAISED,
      LoanStatus.APPROVED,
      LoanStatus.DISBURSED,
    ];
    const currentIdx = order.indexOf(loan.status);
    const targetIdx = order.indexOf(target);

    if (target === LoanStatus.DISBURSED) {
      throw new BadRequestException(
        'Disbursement must be processed via POST /loans/:id/disburse (generates amortization + GL posting).',
      );
    }
    if (target === LoanStatus.REJECTED) {
      if (![LoanStatus.SUBMITTED, LoanStatus.VERIFIED, LoanStatus.APPRAISED].includes(loan.status)) {
        throw new BadRequestException(`A ${loan.status} loan cannot be rejected.`);
      }
      loan.status = LoanStatus.REJECTED;
      loan.appraisalNote = dto.comments ?? 'Rejected';
      loan.appraisedByUserId = currentUser.id;
      loan.appraisedAt = new Date();
      return this.loanAppRepo.save(loan);
    }

    if (currentIdx === -1 || targetIdx === -1 || targetIdx !== currentIdx + 1) {
      throw new BadRequestException(
        `Invalid stage transition ${loan.status} → ${target}. Must advance one stage at a time.`,
      );
    }

    // Role gates per stage
    if (target === LoanStatus.VERIFIED) {
      this.requireRole(currentUser.role, ['LOAN_OFFICER', 'MANAGER', 'ADMIN', 'SYSTEM_ADMIN', 'STAFF']);
    } else if (target === LoanStatus.APPRAISED) {
      this.requireRole(currentUser.role, ['LOAN_OFFICER', 'MANAGER', 'ADMIN', 'SYSTEM_ADMIN']);
    } else if (target === LoanStatus.APPROVED) {
      this.requireRole(currentUser.role, ['MANAGER', 'COMMITTEE_CHAIR', 'ADMIN', 'SYSTEM_ADMIN']);
    }

    loan.status = target;

    if (target === LoanStatus.APPRAISED) {
      loan.appraisalNote = dto.comments ?? loan.appraisalNote;
      loan.appraisedByUserId = currentUser.id;
      loan.appraisedAt = new Date();
    }
    if (target === LoanStatus.APPROVED) {
      // Separation of Duties: Applicant cannot approve their own loan
      if (loan.member && loan.member.id === currentUser.id) {
        throw new ForbiddenException(
          'Separation of Duties violation: A member cannot approve their own loan application.',
        );
      }
      // Separation of Duties: Appraising officer cannot also be the final approving authority
      if (
        loan.appraisedByUserId &&
        loan.appraisedByUserId === currentUser.id &&
        currentUser.role !== 'SYSTEM_ADMIN'
      ) {
        throw new ForbiddenException(
          'Separation of Duties violation: The officer who appraised this loan cannot also approve it.',
        );
      }

      loan.approvalNote = dto.comments ?? loan.approvalNote;
      loan.approvedByUserId = currentUser.id;
      loan.approvedAt = new Date();

      // Approval may adjust the final amount (SS-022). Recompute interest by term.
      if (dto.approvedAmount) {
        const amount = new BigNumber(dto.approvedAmount);
        if (amount.isLessThanOrEqualTo(0)) {
          throw new BadRequestException('Approved amount must be greater than zero.');
        }
        loan.principalAmount = amount;
      }
      const tenureYears = Math.ceil(loan.tenureMonths / 12);
      const rateMap: Record<number, number> = {
        1: 0.12, 2: 0.13, 3: 0.14, 4: 0.14, 5: 0.15, 6: 0.16, 7: 0.16, 8: 0.17, 9: 0.17,
      };
      loan.interestRate = new BigNumber(rateMap[tenureYears] ?? 0.14);
    }

    return this.loanAppRepo.save(loan);
  }

  private requireRole(role: string, allowed: string[]): void {
    if (!allowed.includes(role)) {
      throw new BadRequestException(
        `Role ${role} is not authorized for this stage. Required: ${allowed.join(', ')}.`,
      );
    }
  }

  // ─── Portfolio / PAR / overdue (SS-029, SS-036, SS-037) ───────────────────

  /**
   * GET /loans — paginated portfolio list with filters.
   */
  async listLoans(params: {
    status?: LoanStatus;
    productType?: string;
    memberCode?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    const qb = this.loanAppRepo
      .createQueryBuilder('loan')
      .leftJoinAndSelect('loan.member', 'member')
      .leftJoinAndSelect('loan.product', 'product')
      .orderBy('loan.createdAt', 'DESC');

    if (params.status) {
      qb.andWhere('loan.status = :status', { status: params.status });
    }
    if (params.productType) {
      qb.andWhere('product.productType = :productType', { productType: params.productType });
    }
    if (params.memberCode) {
      qb.andWhere('member.memberCode = :memberCode', { memberCode: params.memberCode });
    }
    if (params.search) {
      const s = `%${params.search}%`;
      qb.andWhere(
        '(member.memberCode LIKE :s OR LOWER(member.firstName) LIKE LOWER(:s) OR member.phoneNumber LIKE :s)',
        { s },
      );
    }

    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, params.pageSize ?? 50));
    const [rows, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();

    return { page, pageSize, total, loans: rows };
  }

  /**
   * GET /loans/par-metrics — Portfolio-at-Risk at 30/60/90/180 day thresholds
   * (SS-036). PAR% = outstanding balance of loans with overdue days > threshold
   * ÷ total outstanding balance of the DISBURSED portfolio.
   */
  async getParMetrics() {
    const loans = await this.loanAppRepo.find({
      where: { status: LoanStatus.DISBURSED },
      relations: { member: true },
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let totalOutstanding = new BigNumber(0);
    const loanOverdue = await Promise.all(
      loans.map(async (loan) => {
        const schedule = await this.scheduleRepo.find({
          where: { loanApplication: { id: loan.id } },
          order: { installmentNumber: 'ASC' },
        });
        const outstanding = schedule.reduce(
          (sum, i) => sum.plus(new BigNumber(i.totalDue).minus(new BigNumber(i.paidAmount))),
          new BigNumber(0),
        );
        totalOutstanding = totalOutstanding.plus(outstanding);

        // Days overdue = days past the earliest unpaid installment's due date
        const unpaid = schedule.filter((i) => i.status !== LoanScheduleStatus.PAID);
        let overdueDays = 0;
        if (unpaid.length > 0) {
          const earliestDue = new Date(unpaid[0].dueDate);
          earliestDue.setHours(0, 0, 0, 0);
          const diff = Math.floor((today.getTime() - earliestDue.getTime()) / 86400000);
          overdueDays = Math.max(0, diff);
        }
        return { loan, outstanding, overdueDays };
      }),
    );

    const thresholds = [30, 60, 90, 180];
    const par = thresholds.map((days) => {
      const atRisk = loanOverdue
        .filter((l) => l.overdueDays > days)
        .reduce((sum, l) => sum.plus(l.outstanding), new BigNumber(0));
      const percentage = totalOutstanding.isZero()
        ? 0
        : atRisk.dividedBy(totalOutstanding).times(100);
      return { thresholdDays: days, parAmount: atRisk.toFixed(4), parPercentage: percentage.toFixed(2) };
    });

    return {
      generatedAt: new Date().toISOString(),
      totalDisbursedLoans: loans.length,
      totalOutstanding: totalOutstanding.toFixed(4),
      par: par,
      portfolioQuality: totalOutstanding.isZero()
        ? 'N/A'
        : par[0].parPercentage <= '5'
          ? 'HEALTHY'
          : par[0].parPercentage <= '10'
            ? 'WATCH'
            : 'AT_RISK',
    };
  }

  /**
   * GET /loans/overdue — overdue loans with borrower contact info (SS-037).
   */
  async getOverdueLoans(params: { daysThreshold?: number }) {
    const threshold = Math.max(1, params.daysThreshold ?? 30);
    const loans = await this.loanAppRepo.find({
      where: { status: LoanStatus.DISBURSED },
      relations: { member: true, product: true },
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const overdue: Array<Record<string, unknown>> = [];
    for (const loan of loans) {
      const schedule = await this.scheduleRepo.find({
        where: { loanApplication: { id: loan.id } },
        order: { installmentNumber: 'ASC' },
      });
      const unpaid = schedule.filter((i) => i.status !== LoanScheduleStatus.PAID);
      if (unpaid.length === 0) continue;

      const earliestDue = new Date(unpaid[0].dueDate);
      earliestDue.setHours(0, 0, 0, 0);
      const overdueDays = Math.max(0, Math.floor((today.getTime() - earliestDue.getTime()) / 86400000));
      if (overdueDays < threshold) continue;

      const amountDue = unpaid.reduce(
        (sum, i) => sum.plus(new BigNumber(i.totalDue).minus(new BigNumber(i.paidAmount))),
        new BigNumber(0),
      );
      const outstanding = schedule.reduce(
        (sum, i) => sum.plus(new BigNumber(i.totalDue).minus(new BigNumber(i.paidAmount))),
        new BigNumber(0),
      );

      overdue.push({
        loanId: loan.id,
        loanAccountNumber: `LN-${loan.member.memberCode}-${loan.id.slice(0, 6)}`,
        productType: loan.product?.productType ?? null,
        principalAmount: new BigNumber(loan.principalAmount).toFixed(4),
        outstandingBalance: outstanding.toFixed(4),
        amountDue: amountDue.toFixed(4),
        overdueDays,
        earliestDueDate: unpaid[0].dueDate,
        borrower: {
          memberCode: loan.member.memberCode,
          fullName: `${loan.member.firstName} ${loan.member.fatherName} ${loan.member.grandFatherName}`,
          phoneNumber: loan.member.phoneNumber,
        },
      });
    }

    overdue.sort((a, b) => (b.overdueDays as number) - (a.overdueDays as number));
    return {
      generatedAt: new Date().toISOString(),
      thresholdDays: threshold,
      totalOverdueLoans: overdue.length,
      loans: overdue,
    };
  }

  /**
   * GET /loans/:id/repayments — payment history derived from immutable journal
   * entries (referenceId prefix LOAN-REPAY-{loanId}).
   */
  async getRepaymentHistory(loanId: string) {
    const loan = await this.getLoanById(loanId);

    const journals = await this.journalRepo
      .createQueryBuilder('journal')
      .leftJoinAndSelect('journal.postings', 'posting')
      .leftJoinAndSelect('posting.account', 'account')
      .where('journal.referenceId LIKE :prefix', { prefix: `LOAN-REPAY-${loanId}%` })
      .orderBy('journal.createdAt', 'ASC')
      .getMany();

    const payments = journals.map((journal) => {
      let principal = new BigNumber(0);
      let interest = new BigNumber(0);
      let total = new BigNumber(0);
      for (const posting of journal.postings) {
        if (posting.account.accountType === AccountType.LOAN_RECEIVABLE) {
          principal = principal.plus(posting.amount);
        } else if (posting.account.accountType === AccountType.INTEREST_INCOME) {
          interest = interest.plus(posting.amount);
        }
      }
      total = principal.plus(interest);
      return {
        referenceId: journal.referenceId,
        paymentDate: journal.createdAt,
        narration: journal.narration,
        principalPaid: principal.toFixed(4),
        interestPaid: interest.toFixed(4),
        totalPaid: total.toFixed(4),
      };
    });

    const totals = payments.reduce(
      (acc, p) => {
        acc.principal = acc.principal.plus(p.principalPaid);
        acc.interest = acc.interest.plus(p.interestPaid);
        acc.total = acc.total.plus(p.totalPaid);
        return acc;
      },
      { principal: new BigNumber(0), interest: new BigNumber(0), total: new BigNumber(0) },
    );

    return {
      loanId,
      memberCode: loan.member.memberCode,
      payments,
      totals: {
        principalPaid: totals.principal.toFixed(4),
        interestPaid: totals.interest.toFixed(4),
        totalPaid: totals.total.toFixed(4),
      },
    };
  }
}
