import { Test, TestingModule } from '@nestjs/testing';
import { MemberRole } from '@app/database';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

describe('ReportsController', () => {
  let controller: ReportsController;
  let reportsService: any;

  beforeEach(async () => {
    reportsService = {
      getBalanceSheet: jest.fn(),
      getTrialBalance: jest.fn(),
      getMemberStatement: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReportsController],
      providers: [{ provide: ReportsService, useValue: reportsService }],
    }).compile();

    controller = module.get<ReportsController>(ReportsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('getBalanceSheet', () => {
    it('should delegate to reportsService.getBalanceSheet', async () => {
      const mockReport = { generatedAt: new Date().toISOString(), isBalanced: true };
      reportsService.getBalanceSheet.mockResolvedValue(mockReport);

      const result = await controller.getBalanceSheet();
      expect(reportsService.getBalanceSheet).toHaveBeenCalled();
      expect(result).toEqual(mockReport);
    });
  });

  describe('getTrialBalance', () => {
    it('should delegate to reportsService.getTrialBalance', async () => {
      const mockReport = { generatedAt: new Date().toISOString(), isZeroSum: true };
      reportsService.getTrialBalance.mockResolvedValue(mockReport);

      const result = await controller.getTrialBalance();
      expect(reportsService.getTrialBalance).toHaveBeenCalled();
      expect(result).toEqual(mockReport);
    });
  });

  describe('getMemberStatement', () => {
    const adminUser: any = { memberCode: 'GEB-001', role: MemberRole.ADMIN };
    const memberUser: any = { memberCode: 'GEB-002', role: MemberRole.MEMBER };

    it('should allow ADMIN to fetch statement for any member', async () => {
      const mockReport = { memberCode: 'GEB-003', entries: [] };
      reportsService.getMemberStatement.mockResolvedValue(mockReport);

      const result = await controller.getMemberStatement('GEB-003', adminUser);
      expect(reportsService.getMemberStatement).toHaveBeenCalledWith('GEB-003');
      expect(result).toEqual(mockReport);
    });

    it('should restrict MEMBER to fetching their own statement regardless of param', async () => {
      const mockReport = { memberCode: 'GEB-002', entries: [] };
      reportsService.getMemberStatement.mockResolvedValue(mockReport);

      const result = await controller.getMemberStatement('GEB-003', memberUser);
      expect(reportsService.getMemberStatement).toHaveBeenCalledWith('GEB-002');
      expect(result).toEqual(mockReport);
    });
  });
});
