import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  MemberEntity,
  NotificationChannel,
  NotificationEntity,
  NotificationStatus,
  SmsTemplateEntity,
} from '@app/database';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(SmsTemplateEntity)
    private readonly templateRepo: Repository<SmsTemplateEntity>,
    @InjectRepository(NotificationEntity)
    private readonly notificationRepo: Repository<NotificationEntity>,
    @InjectRepository(MemberEntity)
    private readonly memberRepo: Repository<MemberEntity>,
  ) {}

  /** Extracts {placeholders} from a template body. */
  private extractVariables(body: string): string[] {
    const matches = body.match(/\{([a-zA-Z0-9_]+)\}/g) ?? [];
    return [...new Set(matches.map((m) => m.slice(1, -1)))];
  }

  // ── SMS templates (NOT-C-001 / NOT-R-001 / NOT-U-001 / NOT-D-001) ────────

  async createSmsTemplate(dto: { name: string; category: string; body: string }): Promise<SmsTemplateEntity> {
    if (!dto.body.includes('{') && !dto.body.includes('}')) {
      throw new BadRequestException('Template body should contain at least one {placeholder}.');
    }
    return this.templateRepo.save(
      this.templateRepo.create({
        name: dto.name,
        category: dto.category,
        body: dto.body,
        variablesJson: JSON.stringify(this.extractVariables(dto.body)),
        isActive: true,
      }),
    );
  }

  async listSmsTemplates(category?: string): Promise<SmsTemplateEntity[]> {
    const where = category ? { category } : {};
    return this.templateRepo.find({
      where: { ...where, isActive: true },
      order: { createdAt: 'DESC' },
    });
  }

  async updateSmsTemplate(
    id: string,
    dto: { name?: string; category?: string; body?: string; isActive?: boolean },
  ): Promise<SmsTemplateEntity> {
    const template = await this.templateRepo.findOne({ where: { id } });
    if (!template) throw new NotFoundException(`SMS template ${id} not found.`);
    if (dto.name) template.name = dto.name;
    if (dto.category) template.category = dto.category;
    if (dto.body) {
      template.body = dto.body;
      template.variablesJson = JSON.stringify(this.extractVariables(dto.body));
    }
    if (dto.isActive !== undefined) template.isActive = dto.isActive;
    return this.templateRepo.save(template);
  }

  async deleteSmsTemplate(id: string): Promise<{ message: string }> {
    const template = await this.templateRepo.findOne({ where: { id } });
    if (!template) throw new NotFoundException(`SMS template ${id} not found.`);
    template.isActive = false; // Soft-delete: prevent use in new notifications
    await this.templateRepo.save(template);
    return { message: `SMS template '${template.name}' soft-deleted.` };
  }

  // ── Send + history (NOT-C-002 / NOT-R-002) ────────────────────────────────

  /**
   * POST /notifications/send — queue a notification for delivery.
   *
   * Delivery currently runs through a simulated gateway: the record is created
   * as PENDING and immediately marked SENT with a provider-style response.
   * Swap `deliverViaGateway` for a real Africa's Talking / Twilio integration
   * without changing the endpoint contract.
   */
  async sendNotification(dto: {
    recipientMemberId?: string;
    recipientPhoneNumber?: string;
    channel?: NotificationChannel;
    templateId?: string;
    body?: string;
    variables?: Record<string, string>;
  }): Promise<NotificationEntity> {
    let phone = dto.recipientPhoneNumber ?? null;
    let body = dto.body ?? null;

    if (dto.recipientMemberId) {
      const member = await this.memberRepo.findOne({ where: { id: dto.recipientMemberId } });
      if (!member) throw new NotFoundException(`Recipient member ${dto.recipientMemberId} not found.`);
      phone = phone ?? member.phoneNumber;
    }

    if (dto.templateId) {
      const template = await this.templateRepo.findOne({ where: { id: dto.templateId, isActive: true } });
      if (!template) throw new NotFoundException(`SMS template ${dto.templateId} not found or inactive.`);
      body = this.substitute(template.body, dto.variables ?? {});
    }

    if (!body) {
      throw new BadRequestException('Either a templateId or a literal body is required.');
    }
    if (!phone) {
      throw new BadRequestException('A recipient phone number is required.');
    }

    const notification = this.notificationRepo.create({
      recipientMemberId: dto.recipientMemberId ?? null,
      recipientPhoneNumber: phone,
      channel: dto.channel ?? NotificationChannel.SMS,
      templateId: dto.templateId ?? null,
      body,
      status: NotificationStatus.PENDING,
    });

    return this.deliverViaGateway(notification);
  }

  async listNotifications(params: { status?: NotificationStatus; channel?: NotificationChannel; page?: number; pageSize?: number }) {
    const qb = this.notificationRepo.createQueryBuilder('n').orderBy('n.createdAt', 'DESC');
    if (params.status) qb.andWhere('n.status = :status', { status: params.status });
    if (params.channel) qb.andWhere('n.channel = :channel', { channel: params.channel });

    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, params.pageSize ?? 50));
    const [rows, total] = await qb.skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
    return { page, pageSize, total, notifications: rows };
  }

  // ── Internal ──────────────────────────────────────────────────────────────

  private substitute(body: string, variables: Record<string, string>): string {
    return body.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
      if (variables[key] === undefined) {
        throw new BadRequestException(`Missing template variable '{${key}}'.`);
      }
      return variables[key];
    });
  }

  /** Simulated gateway delivery. Replace with a real SMS provider call here. */
  private async deliverViaGateway(notification: NotificationEntity): Promise<NotificationEntity> {
    try {
      notification.status = NotificationStatus.SENT;
      notification.sentAt = new Date();
      notification.providerResponse = `SIMULATED-OK-${Math.random().toString(36).slice(2, 10)}`;
      this.logger.log(
        `[SMS][${notification.channel}] → ${notification.recipientPhoneNumber}: ${notification.body}`,
      );
    } catch (err: any) {
      notification.status = NotificationStatus.FAILED;
      notification.providerResponse = err?.message ?? 'Gateway error';
    }
    return this.notificationRepo.save(notification);
  }
}
