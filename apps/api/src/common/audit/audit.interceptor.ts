import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Observable, tap } from 'rxjs';
import { AuditLogEntity } from '@app/database';

/**
 * Financial mutation routes that MUST leave an immutable audit trail
 * (Phase 0 — security & financial-integrity blockers).
 */
const FINANCIAL_MUTATIONS: Array<{ pattern: RegExp; action: string }> = [
  { pattern: /^\/savings\/deposit$/, action: 'SAVINGS_DEPOSIT' },
  { pattern: /^\/savings\/accounts\/[^/]+\/withdrawals$/, action: 'SAVINGS_WITHDRAWAL' },
  { pattern: /^\/shares\/purchase$/, action: 'SHARE_PURCHASE' },
  { pattern: /^\/loans\/[^/]+\/repay$/, action: 'LOAN_REPAY' },
  { pattern: /^\/loans\/[^/]+\/disburse$/, action: 'LOAN_DISBURSE' },
  { pattern: /^\/members\/[^/]+\/activate$/, action: 'MEMBER_ACTIVATE' },
];

const MAX_PAYLOAD_LENGTH = 8000;

/**
 * AuditInterceptor — appends an immutable AuditLogEntity row for every
 * successful financial mutation (deposit, withdrawal, share purchase, loan
 * repayment, loan disbursement, member activation).
 *
 * Captured per plan: operatorId (requesting user), targetId (affected member /
 * account / loan), action, payload (response), and ipAddress.
 *
 * Registered globally via APP_INTERCEPTOR; non-financial routes pass through
 * untouched. Audit write failures are logged but never fail the business
 * request (the ledger posting itself remains the source of truth).
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(
    @InjectRepository(AuditLogEntity)
    private readonly auditRepo: Repository<AuditLogEntity>,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const request = context.switchToHttp().getRequest();
    const method: string = request.method ?? '';
    const rawUrl: string = (request.originalUrl ?? request.url ?? '').split('?')[0];
    const normalized = rawUrl.replace(/^\/api\/v1/, '');

    const match = FINANCIAL_MUTATIONS.find((m) => m.pattern.test(normalized));
    // Only financial POST/PUT/DELETE requests are audited
    if (!match || !['POST', 'PUT', 'DELETE'].includes(method.toUpperCase())) {
      return next.handle();
    }

    return next.handle().pipe(
      tap({
        next: (responseData) => {
          void this.record(request, match.action, responseData);
        },
      }),
    );
  }

  private async record(
    request: { user?: { id?: string; role?: string }; body?: Record<string, unknown>; params?: Record<string, string>; ip?: string; headers?: Record<string, unknown> },
    action: string,
    responseData: unknown,
  ): Promise<void> {
    try {
      const body = request.body ?? {};
      const params = request.params ?? {};
      const targetId =
        (body.memberCode as string | undefined) ??
        params.id ??
        params.code ??
        // Self-service mutations (e.g. a member depositing to their own account)
        // record the operator themselves as the target.
        (request.user?.id ?? null);

      const rawPayload = responseData ?? null;
      const payload =
        rawPayload === null
          ? null
          : JSON.stringify(rawPayload).slice(0, MAX_PAYLOAD_LENGTH);

      await this.auditRepo.save(
        this.auditRepo.create({
          userId: request.user?.id ?? null,
          userRole: request.user?.role ?? null,
          action,
          entityName: 'FinancialMutation',
          entityId: targetId,
          beforeValues: null,
          afterValues: payload,
          ipAddress: request.ip ?? null,
          userAgent:
            typeof request.headers?.['user-agent'] === 'string'
              ? (request.headers['user-agent'] as string)
              : null,
        }),
      );
    } catch (error) {
      this.logger.warn(
        `Audit record failed for ${action}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
