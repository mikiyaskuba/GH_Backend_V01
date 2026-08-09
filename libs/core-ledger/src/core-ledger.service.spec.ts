import { Test, TestingModule } from '@nestjs/testing';
import { CoreLedgerService } from './core-ledger.service';
import { DataSource } from 'typeorm';

describe('CoreLedgerService', () => {
  let service: CoreLedgerService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CoreLedgerService,
        {
          provide: DataSource,
          useValue: {
            createQueryRunner: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<CoreLedgerService>(CoreLedgerService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
