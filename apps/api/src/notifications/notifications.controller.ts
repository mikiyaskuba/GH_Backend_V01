import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { MemberRole, NotificationChannel, NotificationStatus } from '@app/database';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { NotificationsService } from './notifications.service';

const TEMPLATE_WRITE_ROLES = [
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
  MemberRole.MANAGER,
  MemberRole.STAFF,
];

@ApiTags('notifications')
@Controller('notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  // ── SMS templates (SS-050) ────────────────────────────────────────────────

  @Post('sms-templates')
  @Roles(...TEMPLATE_WRITE_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create an SMS template', description: 'NOT-C-001. Body supports {placeholders}.' })
  @ApiResponse({ status: 201, description: 'SMS template created' })
  async createSmsTemplate(@Body() body: { name: string; category: string; body: string }) {
    return this.notificationsService.createSmsTemplate(body);
  }

  @Get('sms-templates')
  @Roles(...TEMPLATE_WRITE_ROLES, MemberRole.ACCOUNTANT, MemberRole.LOAN_OFFICER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List SMS templates', description: 'NOT-R-001.' })
  @ApiResponse({ status: 200, description: 'List of active SMS templates' })
  async listSmsTemplates(@Query('category') category?: string) {
    return this.notificationsService.listSmsTemplates(category);
  }

  @Put('sms-templates/:id')
  @Roles(...TEMPLATE_WRITE_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update an SMS template', description: 'NOT-U-001.' })
  @ApiResponse({ status: 200, description: 'SMS template updated' })
  async updateSmsTemplate(
    @Param('id') id: string,
    @Body() body: { name?: string; category?: string; body?: string; isActive?: boolean },
  ) {
    return this.notificationsService.updateSmsTemplate(id, body);
  }

  @Delete('sms-templates/:id')
  @Roles(MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.MANAGER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Soft-delete an SMS template', description: 'NOT-D-001. Prevents use in new notifications.' })
  @ApiResponse({ status: 200, description: 'SMS template soft-deleted' })
  async deleteSmsTemplate(@Param('id') id: string) {
    return this.notificationsService.deleteSmsTemplate(id);
  }

  // ── Send + history (SS-049) ───────────────────────────────────────────────

  @Post('send')
  @Roles(...TEMPLATE_WRITE_ROLES, MemberRole.ACCOUNTANT, MemberRole.LOAN_OFFICER, MemberRole.CASHIER)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Send a notification (SMS)',
    description:
      'NOT-C-002. Accepts a templateId + variables, or a literal body. Delivery is simulated via the configured gateway.',
  })
  @ApiResponse({ status: 201, description: 'Notification queued / delivered' })
  async send(
    @Body()
    body: {
      recipientMemberId?: string;
      recipientPhoneNumber?: string;
      channel?: NotificationChannel;
      templateId?: string;
      body?: string;
      variables?: Record<string, string>;
    },
  ) {
    return this.notificationsService.sendNotification(body);
  }

  @Get()
  @Roles(...TEMPLATE_WRITE_ROLES, MemberRole.ACCOUNTANT, MemberRole.AUDITOR, MemberRole.LOAN_OFFICER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List notification history', description: 'NOT-R-002.' })
  @ApiResponse({ status: 200, description: 'Paginated notification history' })
  async listNotifications(
    @Query('status') status?: NotificationStatus,
    @Query('channel') channel?: NotificationChannel,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.notificationsService.listNotifications({
      status,
      channel,
      page: page ? parseInt(page, 10) : undefined,
      pageSize: pageSize ? parseInt(pageSize, 10) : undefined,
    });
  }
}
