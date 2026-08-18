import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import BigNumber from 'bignumber.js';

import { AuthService } from '../src/auth/auth.service';
import { MemberService } from '../src/member/member.service';
import { LoanService } from '../src/loan/loan.service';
import { ReportsService } from '../src/reports/reports.service';
import { AuthController } from '../src/auth/auth.controller';
import { MemberController } from '../src/member/member.controller';
import { LoanController } from '../src/loan/loan.controller';
import { ReportsController } from '../src/reports/reports.controller';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { MemberRole, MemberStatus } from '@app/database';

describe('API E2E Tests', () => {
  let app: INestApplication;

  const mockAuthService = {
    login: jest.fn().mockResolvedValue({
      access_token: 'mocked-e2e-jwt-token',
      memberCode: 'GEB-2026-0001',
      role: MemberRole.ADMIN,
    }),
    setPassword: jest.fn().mockResolvedValue({
      message: 'Password updated for member GEB-2026-0001.',
    }),
  };

  const mockMemberService = {
    registerMember: jest.fn().mockResolvedValue({
      member: {
        id: 'member-uuid-1',
        memberCode: 'GEB-2026-0001',
        firstName: 'Abebe',
        status: MemberStatus.ACTIVE,
      },
      accounts: [
        { accountNumber: 'GEB-2026-0001-SHA', accountType: 'SHARE_CAPITAL' },
        { accountNumber: 'GEB-2026-0001-SAV', accountType: 'REGULAR_SAVINGS' },
      ],
    }),
    getMemberByCode: jest.fn().mockResolvedValue({
      id: 'member-uuid-1',
      memberCode: 'GEB-2026-0001',
      firstName: 'Abebe',
      fatherName: 'Bikila',
      status: MemberStatus.ACTIVE,
    }),
  };

  const mockLoanService = {
    applyForLoan: jest.fn().mockResolvedValue({
      id: '550e8400-e29b-41d4-a716-446655440000',
      memberCode: 'GEB-2026-0001',
      principalAmount: '10000',
      status: 'SUBMITTED',
    }),
    disburseLoan: jest.fn().mockResolvedValue({
      id: '550e8400-e29b-41d4-a716-446655440000',
      status: 'DISBURSED',
    }),
    repayLoan: jest.fn().mockResolvedValue({
      applied: [{ installmentNumber: 1, paidAmount: '1000' }],
    }),
    getLoanById: jest.fn().mockResolvedValue({
      id: '550e8400-e29b-41d4-a716-446655440000',
      principalAmount: '10000',
      member: { id: 'member-uuid-1' },
    }),
    getLoanSchedule: jest.fn().mockResolvedValue([
      { installmentNumber: 1, totalDue: '1000', paidAmount: '0' },
    ]),
  };

  const mockReportsService = {
    getBalanceSheet: jest.fn().mockResolvedValue({
      generatedAt: '2026-08-09T00:00:00.000Z',
      assets: [],
      liabilities: [],
      equity: [],
      totals: {
        totalAssets: '10000.0000',
        totalLiabilities: '6000.0000',
        totalEquity: '4000.0000',
        isBalanced: true,
      },
    }),
    getTrialBalance: jest.fn().mockResolvedValue({
      generatedAt: '2026-08-09T00:00:00.000Z',
      entries: [],
      totalDebits: '10000.0000',
      totalCredits: '10000.0000',
      isZeroSum: true,
    }),
    getMemberStatement: jest.fn().mockResolvedValue({
      memberCode: 'GEB-2026-0001',
      memberName: 'Abebe Bikila Kebede',
      entries: [],
      runningBalance: '5000.0000',
    }),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [AuthController, MemberController, LoanController, ReportsController],
      providers: [
        { provide: AuthService, useValue: mockAuthService },
        { provide: MemberService, useValue: mockMemberService },
        { provide: LoanService, useValue: mockLoanService },
        { provide: ReportsService, useValue: mockReportsService },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: any) => {
          const req = context.switchToHttp().getRequest();
          req.user = {
            id: 'member-uuid-1',
            memberCode: 'GEB-2026-0001',
            role: MemberRole.ADMIN,
          };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Auth API Endpoints', () => {
    it('POST /auth/login should authenticate user and return token', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ memberCode: 'GEB-2026-0001', password: 'Password123!' })
        .expect(201);

      expect(response.body).toHaveProperty('access_token');
      expect(response.body.memberCode).toBe('GEB-2026-0001');
    });

    it('POST /auth/members/:code/set-password should update user password', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/members/GEB-2026-0001/set-password')
        .send({ password: 'NewPassword123!' })
        .expect(201);

      expect(response.body.message).toContain('GEB-2026-0001');
    });
  });

  describe('Member API Endpoints', () => {
    it('POST /members/register should register a new member', async () => {
      const response = await request(app.getHttpServer())
        .post('/members/register')
        .send({
          firstName: 'Abebe',
          fatherName: 'Bikila',
          grandFatherName: 'Kebede',
          phoneNumber: '+251911223344',
          kebeleOrFaydaId: 'FAY-100',
          isSingle: false,
          password: 'SecurePassword123!',
        })
        .expect(201);

      expect(response.body.member.memberCode).toBe('GEB-2026-0001');
      expect(response.body.accounts).toHaveLength(2);
    });

    it('GET /members/:code should return member profile', async () => {
      const response = await request(app.getHttpServer())
        .get('/members/GEB-2026-0001')
        .expect(200);

      expect(response.body.memberCode).toBe('GEB-2026-0001');
    });
  });

  describe('Loan API Endpoints', () => {
    it('POST /loans/apply should submit loan application', async () => {
      const response = await request(app.getHttpServer())
        .post('/loans/apply')
        .send({
          memberCode: 'GEB-2026-0001',
          principalAmount: '10000',
          interestRate: '0.12',
          tenureMonths: 12,
          purpose: 'Business',
          guarantors: [{ guarantorMemberId: '550e8400-e29b-41d4-a716-446655440001', proposedLockAmount: '5000' }],
        })
        .expect(201);

      expect(response.body.status).toBe('SUBMITTED');
    });

    it('POST /loans/:id/disburse should disburse loan', async () => {
      const response = await request(app.getHttpServer())
        .post('/loans/550e8400-e29b-41d4-a716-446655440000/disburse')
        .send({})
        .expect(201);

      expect(response.body.status).toBe('DISBURSED');
    });

    it('POST /loans/:id/repay should record repayment', async () => {
      const response = await request(app.getHttpServer())
        .post('/loans/550e8400-e29b-41d4-a716-446655440000/repay')
        .send({ amount: '1000' })
        .expect(201);

      expect(response.body.applied).toBeDefined();
    });

    it('GET /loans/:id should fetch loan details', async () => {
      const response = await request(app.getHttpServer())
        .get('/loans/550e8400-e29b-41d4-a716-446655440000')
        .expect(200);

      expect(response.body.id).toBe('550e8400-e29b-41d4-a716-446655440000');
    });

    it('GET /loans/:id/schedule should fetch loan schedule', async () => {
      const response = await request(app.getHttpServer())
        .get('/loans/550e8400-e29b-41d4-a716-446655440000/schedule')
        .expect(200);

      expect(response.body).toHaveLength(1);
    });
  });

  describe('Reports API Endpoints', () => {
    it('GET /reports/balance-sheet should return balance sheet report', async () => {
      const response = await request(app.getHttpServer())
        .get('/reports/balance-sheet')
        .expect(200);

      expect(response.body.totals.isBalanced).toBe(true);
    });

    it('GET /reports/trial-balance should return trial balance report', async () => {
      const response = await request(app.getHttpServer())
        .get('/reports/trial-balance')
        .expect(200);

      expect(response.body.isZeroSum).toBe(true);
    });

    it('GET /reports/member-statement/:code should return member statement', async () => {
      const response = await request(app.getHttpServer())
        .get('/reports/member-statement/GEB-2026-0001')
        .expect(200);

      expect(response.body.memberCode).toBe('GEB-2026-0001');
    });
  });
});
