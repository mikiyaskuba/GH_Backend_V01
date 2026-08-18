import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { MemberRole } from '@app/database';
import { LoanController } from './loan.controller';
import { LoanService } from './loan.service';

describe('LoanController', () => {
  let controller: LoanController;
  let loanService: any;

  beforeEach(async () => {
    loanService = {
      applyForLoan: jest.fn(),
      requestLoan: jest.fn(),
      disburseLoan: jest.fn(),
      repayLoan: jest.fn(),
      getLoanById: jest.fn(),
      getLoanSchedule: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [LoanController],
      providers: [{ provide: LoanService, useValue: loanService }],
    }).compile();

    controller = module.get<LoanController>(LoanController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('applyForLoan', () => {
    it('should delegate to loanService.applyForLoan', async () => {
      const dto: any = { memberCode: 'GEB-2026-0001', principalAmount: '10000' };
      loanService.applyForLoan.mockResolvedValue({ id: 'loan-1', ...dto });

      const result = await controller.applyForLoan(dto);
      expect(loanService.applyForLoan).toHaveBeenCalledWith(dto);
      expect(result).toEqual({ id: 'loan-1', ...dto });
    });
  });

  describe('requestLoan', () => {
    it('should submit a request for the authenticated member', async () => {
      const dto: any = {
        principalAmount: '10000',
        tenureMonths: 12,
        purpose: 'Personal',
      };
      const member: any = { id: 'member-1', role: MemberRole.MEMBER };
      const response = { id: 'loan-1', status: 'SUBMITTED', message: 'Submitted' };
      loanService.requestLoan.mockResolvedValue(response);

      await expect(controller.requestLoan(dto, member)).resolves.toEqual(response);
      expect(loanService.requestLoan).toHaveBeenCalledWith(member.id, dto);
    });
  });

  describe('disburseLoan', () => {
    it('should delegate to loanService.disburseLoan', async () => {
      const dto: any = {};
      loanService.disburseLoan.mockResolvedValue({ id: 'loan-1', status: 'DISBURSED' });

      const currentUser: any = { id: 'accountant-1', role: MemberRole.ACCOUNTANT };
      const result = await controller.disburseLoan('loan-uuid-1', dto, currentUser);
      expect(loanService.disburseLoan).toHaveBeenCalledWith('loan-uuid-1', dto, {
        id: currentUser.id,
        role: currentUser.role,
      });
      expect(result).toEqual({ id: 'loan-1', status: 'DISBURSED' });
    });
  });

  describe('repayLoan', () => {
    it('should delegate to loanService.repayLoan', async () => {
      const dto: any = { amount: '1000' };
      loanService.repayLoan.mockResolvedValue({ applied: [] });

      const result = await controller.repayLoan('loan-uuid-1', dto);
      expect(loanService.repayLoan).toHaveBeenCalledWith('loan-uuid-1', dto);
      expect(result).toEqual({ applied: [] });
    });
  });

  describe('getLoan', () => {
    const adminUser: any = { id: 'admin-1', role: MemberRole.ADMIN };
    const memberUser: any = { id: 'member-1', role: MemberRole.MEMBER };

    it('should allow ADMIN to fetch any loan details', async () => {
      const loan = { id: 'loan-uuid-1', member: { id: 'other-member' } };
      loanService.getLoanById.mockResolvedValue(loan);

      const result = await controller.getLoan('loan-uuid-1', adminUser);
      expect(loanService.getLoanById).toHaveBeenCalledWith('loan-uuid-1');
      expect(result).toEqual(loan);
    });

    it('should allow MEMBER to fetch their own loan details', async () => {
      const loan = { id: 'loan-uuid-1', member: { id: 'member-1' } };
      loanService.getLoanById.mockResolvedValue(loan);

      const result = await controller.getLoan('loan-uuid-1', memberUser);
      expect(loanService.getLoanById).toHaveBeenCalledWith('loan-uuid-1');
      expect(result).toEqual(loan);
    });

    it('should throw ForbiddenException when MEMBER attempts to view another member loan', async () => {
      const loan = { id: 'loan-uuid-1', member: { id: 'other-member' } };
      loanService.getLoanById.mockResolvedValue(loan);

      await expect(controller.getLoan('loan-uuid-1', memberUser)).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getSchedule', () => {
    const adminUser: any = { id: 'admin-1', role: MemberRole.ADMIN };
    const memberUser: any = { id: 'member-1', role: MemberRole.MEMBER };

    it('should allow ADMIN to view schedule for any loan', async () => {
      const loan = { id: 'loan-uuid-1', member: { id: 'other-member' } };
      loanService.getLoanById.mockResolvedValue(loan);
      loanService.getLoanSchedule.mockResolvedValue([{ installmentNumber: 1 }]);

      const result = await controller.getSchedule('loan-uuid-1', adminUser);
      expect(result).toEqual([{ installmentNumber: 1 }]);
    });

    it('should throw ForbiddenException when MEMBER attempts to view schedule of another member loan', async () => {
      const loan = { id: 'loan-uuid-1', member: { id: 'other-member' } };
      loanService.getLoanById.mockResolvedValue(loan);

      await expect(controller.getSchedule('loan-uuid-1', memberUser)).rejects.toThrow(ForbiddenException);
    });
  });
});
