import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { Test, TestingModule } from '@nestjs/testing';
import { CoreLedgerService } from './core-ledger.service';
import { DataSource } from 'typeorm';

describe('CoreLedgerService', () => {
  let service: CoreLedgerService;

  // 1. Create mock objects for DataSource and EntityManager
  const mockEntityManager = {
    findOne: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
  };

  const mockDataSource = {
    createQueryRunner: jest.fn(),
    transaction: jest.fn((cb) => cb(mockEntityManager)),
    getRepository: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CoreLedgerService,
        // 2. Provide the mock implementation for DataSource
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
      ],
    }).compile();

    service = module.get<CoreLedgerService>(CoreLedgerService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});