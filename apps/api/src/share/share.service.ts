import { Injectable, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import {
  MemberEntity,
  AccountEntity,
  AccountType,
  ShareHoldingEntity,
} from '@app/database';
import { CoreLedgerService } from '@app/core-ledger';
import BigNumber from 'bignumber.js';

@Injectable()
export class ShareService {
  constructor(
    @InjectRepository(ShareHoldingEntity)
    private readonly shareHoldingRepo: Repository<ShareHoldingEntity>,
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    private readonly coreLedger: CoreLedgerService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Records purchase of additional shares (SS-009, SS-012).
   */
  async purchaseShares(params: {
    memberCode: string;
    numberOfShares: number;
    paymentSourceAccountType?: AccountType;
  }): Promise<{
    shareHolding: ShareHoldingEntity;
    transactionHash: string;
    totalShares: number;
    message: string;
  }> {
    if (params.numberOfShares <= 0) {
      throw new BadRequestException('Number of shares must be greater than zero.');
    }

    const member = await this.memberRepo.findOne({ where: { memberCode: params.memberCode } });
    if (!member) throw new NotFoundException(`Member ${params.memberCode} not found.`);

    const shareAccount = await this.accountRepo.findOne({
      where: { member: { id: member.id }, accountType: AccountType.SHARE_CAPITAL },
    });
    if (!shareAccount) throw new BadRequestException('Share capital account not found for member.');

    const sourceAccount = await this.accountRepo.findOne({
      where: { accountType: params.paymentSourceAccountType || AccountType.CASH_DRAWER },
    });
    if (!sourceAccount) {
      throw new BadRequestException(
        'Payment source account is not configured; share purchase cannot be posted safely.',
      );
    }

    const unitPrice = new BigNumber(200); // ETB 200 per share
    const totalAmount = unitPrice.times(params.numberOfShares);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const shareCount = await queryRunner.manager.count(ShareHoldingEntity);
      const certificateNumber = `CERT-${new Date().getFullYear()}-${String(shareCount + 1).padStart(5, '0')}`;

      const shareHolding = queryRunner.manager.create(ShareHoldingEntity, {
        member,
        certificateNumber,
        numberOfShares: params.numberOfShares,
        unitPrice,
        totalAmount,
        purchaseDate: new Date(),
      });
      const savedHolding = await queryRunner.manager.save(ShareHoldingEntity, shareHolding);

      // Auto-post to GL (Debit: Cash/Bank, Credit: Share Capital) (SS-012)
      const journal = await this.coreLedger.postTransactionWithManager(
          {
            referenceId: `SHARE-PURCHASE-${certificateNumber}-${Date.now()}`,
            narration: `Share purchase (${params.numberOfShares} shares @ 200 ETB) for ${member.memberCode}`,
            postings: [
              { accountId: sourceAccount.id, amount: totalAmount.negated() },
              { accountId: shareAccount.id, amount: totalAmount },
            ],
          },
          queryRunner.manager,
        );

      await queryRunner.commitTransaction();

      // Authoritative share count AFTER this purchase (all active certificates)
      const activeHoldings = await this.shareHoldingRepo.find({
        where: { member: { id: member.id }, isRedeemed: false },
      });
      const totalShares = activeHoldings.reduce((sum, h) => sum + h.numberOfShares, 0);

      return {
        shareHolding: savedHolding,
        transactionHash: journal.referenceId,
        totalShares,
        message: `Successfully purchased ${params.numberOfShares} shares with certificate ${certificateNumber}.`,
      };
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Retrieves all share holdings for a member.
   */
  async getMemberShares(memberCode: string) {
    const member = await this.memberRepo.findOne({ where: { memberCode } });
    if (!member) throw new NotFoundException(`Member ${memberCode} not found.`);

    const holdings = await this.shareHoldingRepo.find({
      where: { member: { id: member.id } },
      order: { purchaseDate: 'DESC' },
    });

    const totalShares = holdings.reduce((sum, h) => sum + h.numberOfShares, 0);
    const totalValue = holdings.reduce((sum, h) => sum.plus(h.totalAmount), new BigNumber(0));

    return {
      memberCode: member.memberCode,
      memberName: `${member.firstName} ${member.fatherName}`,
      totalShares,
      totalValue: totalValue.toFixed(4),
      certificates: holdings,
    };
  }

  /**
   * Generates AACUSCB regulatory share register report (SS-013).
   */
  async getShareRegisterReport() {
    const holdings = await this.shareHoldingRepo.find({
      relations: { member: true },
      order: { purchaseDate: 'ASC' },
    });

    let totalShares = 0;
    let totalCapital = new BigNumber(0);

    const rows = holdings.map((h) => {
      totalShares += h.numberOfShares;
      totalCapital = totalCapital.plus(h.totalAmount);
      return {
        certificateNumber: h.certificateNumber,
        memberCode: h.member.memberCode,
        memberName: `${h.member.firstName} ${h.member.fatherName} ${h.member.grandFatherName}`,
        phone: h.member.phoneNumber,
        numberOfShares: h.numberOfShares,
        unitPrice: h.unitPrice.toFixed(2),
        totalAmount: h.totalAmount.toFixed(2),
        purchaseDate: h.purchaseDate,
        isLockedForCollateral: h.isLockedForCollateral,
      };
    });

    return {
      generatedAt: new Date().toISOString(),
      institutionName: 'Gebrher SACCO',
      totalSharesIssued: totalShares,
      totalShareCapital: totalCapital.toFixed(2),
      shareRegister: rows,
    };
  }

  /**
   * Lists all share holdings with optional filters (SS-013).
   */
  async listShares(params: {
    memberCode?: string;
    certificateNumber?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    pageSize?: number;
  }) {
    const qb = this.shareHoldingRepo
      .createQueryBuilder('h')
      .leftJoinAndSelect('h.member', 'member')
      .orderBy('h.purchaseDate', 'DESC');

    if (params.memberCode) {
      qb.andWhere('member.memberCode = :memberCode', { memberCode: params.memberCode });
    }
    if (params.certificateNumber) {
      qb.andWhere('h.certificateNumber = :cert', { cert: params.certificateNumber });
    }
    if (params.dateFrom) {
      qb.andWhere('h.purchaseDate >= :dateFrom', { dateFrom: params.dateFrom });
    }
    if (params.dateTo) {
      qb.andWhere('h.purchaseDate <= :dateTo', { dateTo: params.dateTo });
    }

    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, params.pageSize ?? 50));
    const [rows, total] = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();

    let totalShares = 0;
    let totalValue = new BigNumber(0);
    for (const row of rows) {
      if (!row.isRedeemed) {
        totalShares += row.numberOfShares;
        totalValue = totalValue.plus(row.totalAmount);
      }
    }

    return {
      page,
      pageSize,
      total,
      totalActiveShares: totalShares,
      totalActiveValue: totalValue.toFixed(4),
      holdings: rows,
    };
  }

  /**
   * Retrieves a single share holding by id.
   */
  async getShareHolding(id: string) {
    const holding = await this.shareHoldingRepo.findOne({
      where: { id },
      relations: { member: true },
    });
    if (!holding) throw new NotFoundException(`Share holding ${id} not found.`);
    return holding;
  }

  /**
   * Builds printable digital certificate data (SS-009).
   */
  async getCertificate(id: string) {
    const holding = await this.getShareHolding(id);
    return {
      certificateNumber: holding.certificateNumber,
      issuedAt: holding.createdAt,
      institutionName: 'Gebrher Savings and Credit Cooperative (SACCO)',
      address: '4 Kilo, Denqishsha Complex, Bldg 2, 2nd Floor',
      member: {
        memberCode: holding.member.memberCode,
        fullName: `${holding.member.firstName} ${holding.member.fatherName} ${holding.member.grandFatherName}`,
        kebeleOrFaydaId: holding.member.kebeleOrFaydaId,
      },
      shares: {
        numberOfShares: holding.numberOfShares,
        unitPrice: holding.unitPrice.toFixed(2),
        totalAmount: holding.totalAmount.toFixed(2),
        purchaseDate: holding.purchaseDate,
        status: holding.isRedeemed ? 'REDEEMED' : 'ACTIVE',
      },
      signatures: {
        chairperson: '______________________',
        generalManager: '______________________',
      },
    };
  }

  /**
   * Redeems a share holding upon membership exit (SC-UD-001, R-14).
   *
   * Only permitted operation on share holdings. Requires ZERO outstanding loan
   * balance (shares serve as loan collateral). Posts a reversal GL entry
   * (debit share capital, credit cash/bank) and retains the record.
   */
  async redeemShares(
    id: string,
    currentUser: { id: string; role: string },
  ): Promise<{ message: string; holding: ShareHoldingEntity }> {
    const holding = await this.getShareHolding(id);
    if (holding.isRedeemed) {
      throw new ConflictException(
        `Share certificate ${holding.certificateNumber} is already redeemed.`,
      );
    }

    // R-14: share withdrawal lock — block redemption while any loan is outstanding
    const loanAccounts = await this.accountRepo.find({
      where: { member: { id: holding.member.id }, accountType: AccountType.LOAN_RECEIVABLE },
    });
    for (const acc of loanAccounts) {
      const bal = await this.coreLedger.getAccountBalance(acc.id);
      if (!bal.isZero()) {
        throw new BadRequestException(
          `Cannot redeem shares: member ${holding.member.memberCode} has an outstanding loan balance of ${bal.toFixed(2)} ETB (R-14 share withdrawal lock).`,
        );
      }
    }

    const shareAccount = await this.accountRepo.findOne({
      where: { member: { id: holding.member.id }, accountType: AccountType.SHARE_CAPITAL },
    });
    if (!shareAccount) throw new BadRequestException('Share capital account not found for member.');

    const cashDrawer = await this.accountRepo.findOne({
      where: { accountType: AccountType.CASH_DRAWER },
    });

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      holding.isRedeemed = true;
      holding.redeemedAt = new Date();
      holding.redeemedByUserId = currentUser.id;
      await queryRunner.manager.save(ShareHoldingEntity, holding);

      // Reversal GL entry: Debit Share Capital (−), Credit Cash/Bank (+)
      if (cashDrawer) {
        await this.coreLedger.postTransactionWithManager(
          {
            referenceId: `SHARE-REDEEM-${holding.certificateNumber}-${Date.now()}`,
            narration: `Share redemption (${holding.numberOfShares} shares @ 200 ETB) — ${holding.member.memberCode}`,
            postings: [
              { accountId: shareAccount.id, amount: holding.totalAmount.negated() },
              { accountId: cashDrawer.id, amount: holding.totalAmount },
            ],
          },
          queryRunner.manager,
        );
      }

      await queryRunner.commitTransaction();
      return {
        message: `Share certificate ${holding.certificateNumber} redeemed; refund of ${holding.totalAmount.toFixed(2)} ETB credited to cash.`,
        holding,
      };
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Automates annual dividend calculation based on shares held and tenure (SS-011).
   */
  async calculateAnnualDividends(totalProfitToDistribute: string | number) {
    const distributable = new BigNumber(totalProfitToDistribute);
    if (distributable.isLessThanOrEqualTo(0)) {
      throw new BadRequestException('Distributable dividend profit must be greater than zero.');
    }

    const holdings = await this.shareHoldingRepo.find({
      relations: { member: true },
    });

    const totalShares = holdings.reduce((sum, h) => sum + h.numberOfShares, 0);
    if (totalShares === 0) {
      throw new BadRequestException('No shares found to distribute dividends.');
    }

    const dividendPerShare = distributable.dividedBy(totalShares);

    const memberDividendsMap = new Map<string, { memberCode: string; memberName: string; shares: number; dividendAmount: BigNumber }>();

    for (const h of holdings) {
      const code = h.member.memberCode;
      const current = memberDividendsMap.get(code) || {
        memberCode: code,
        memberName: `${h.member.firstName} ${h.member.fatherName}`,
        shares: 0,
        dividendAmount: new BigNumber(0),
      };

      const holdingDividend = dividendPerShare.times(h.numberOfShares);
      current.shares += h.numberOfShares;
      current.dividendAmount = current.dividendAmount.plus(holdingDividend);
      memberDividendsMap.set(code, current);
    }

    const distribution = Array.from(memberDividendsMap.values()).map((d) => ({
      memberCode: d.memberCode,
      memberName: d.memberName,
      sharesHeld: d.shares,
      dividendEarned: d.dividendAmount.toFixed(4),
    }));

    return {
      calculatedAt: new Date().toISOString(),
      totalProfitDistributed: distributable.toFixed(4),
      totalSharesEligible: totalShares,
      dividendPerShare: dividendPerShare.toFixed(4),
      distribution,
    };
  }
}
