import {
  Controller,
  Post,
  Get,
  Put,
  Delete,
  Body,
  Param,
  Query,
  ValidationPipe,
  UsePipes,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { MemberService } from './member.service';
import { RegisterMemberDto } from '../dto/register-member.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MemberEntity, MemberRole, MemberStatus, DocumentType } from '@app/database';
import { Public } from '../auth/decorators/public.decorator';

@ApiTags('members')
@Controller('members')
@UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
export class MemberController {
  constructor(private readonly memberService: MemberService) {}

  /**
   * Register a new SACCO member (Public self-registration for mobile app).
   */
  @Post('register')
  @Public()
  @ApiOperation({ summary: 'Register a new SACCO member' })
  @ApiResponse({ status: 201, description: 'Member registered; member code returned' })
  @ApiResponse({ status: 409, description: 'Member with this phone number already exists' })
  async register(@Body() dto: RegisterMemberDto) {
    return this.memberService.registerMember(dto);
  }

  /**
   * Activate member via mandatory share purchase & registration fee (SS-002, R-01, R-02).
   */
  @Post(':code/activate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.ADMIN, MemberRole.STAFF, MemberRole.CASHIER, MemberRole.MANAGER)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Activate a member',
    description:
      'Activate member via mandatory share purchase & registration fee (SS-002, R-01, R-02).',
  })
  @ApiResponse({ status: 201, description: 'Member activated' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Insufficient role' })
  async activateMember(@Param('code') code: string) {
    return this.memberService.activateMember(code);
  }

  /**
   * Search / List members (SS-008).
   */
  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.ADMIN, MemberRole.STAFF, MemberRole.MANAGER, MemberRole.LOAN_OFFICER, MemberRole.ACCOUNTANT, MemberRole.AUDITOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Search / list members', description: 'SS-008.' })
  @ApiQuery({ name: 'status', required: false, enum: MemberStatus })
  @ApiQuery({ name: 'role', required: false, description: 'Filter by member role' })
  @ApiQuery({ name: 'search', required: false, description: 'Search by name, phone, or code' })
  @ApiResponse({ status: 200, description: 'List of members' })
  async listMembers(
    @Query('status') status?: MemberStatus,
    @Query('role') role?: string,
    @Query('search') search?: string,
  ) {
    return this.memberService.getAllMembers({ status, role, search });
  }

  /**
   * Fetch the authenticated member's own profile with a role-safe dashboard
   * summary (Phase 1). Declared before @Get(':code') so the static path wins.
   */
  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get the authenticated member\'s profile + dashboard summary',
    description:
      'Returns the signed-in member\'s profile plus a ledger-derived summary: share count, share value, regular savings balance, active loan balance, and max loan capacity.',
  })
  @ApiResponse({ status: 200, description: 'Member profile and dashboard summary' })
  async getMe(@CurrentUser() currentUser: MemberEntity) {
    return this.memberService.getMyProfileSummary(currentUser.id);
  }

  /**
   * Fetch a member profile by member code.
   */
  @Get(':code')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Fetch a member profile by member code' })
  @ApiResponse({ status: 200, description: 'Member profile' })
  @ApiResponse({ status: 403, description: 'Members can only view their own profile' })
  @ApiResponse({ status: 404, description: 'Member not found' })
  async getMember(
    @Param('code') code: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    if (
      currentUser.role === MemberRole.MEMBER &&
      currentUser.memberCode !== code
    ) {
      throw new ForbiddenException('You can only view your own member profile.');
    }
    return this.memberService.getMemberByCode(code);
  }

  /**
   * Add document attachment (SS-001, SS-031).
   */
  @Post(':code/documents')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Add a document attachment to a member', description: 'SS-001, SS-031.' })
  @ApiResponse({ status: 201, description: 'Document added' })
  @ApiResponse({ status: 403, description: 'Members can only upload their own documents' })
  async addDocument(
    @Param('code') code: string,
    @Body() body: { documentType: DocumentType; fileName: string; filePath: string; mimeType?: string; fileSize?: number; expiryDate?: string },
    @CurrentUser() currentUser: MemberEntity,
  ) {
    if (currentUser.role === MemberRole.MEMBER && currentUser.memberCode !== code) {
      throw new ForbiddenException('You can only upload documents for your own profile.');
    }
    return this.memberService.addDocument(code, body);
  }

  /**
   * Get member documents.
   */
  @Get(':code/documents')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get a member\'s documents' })
  @ApiResponse({ status: 200, description: 'List of member documents' })
  async getDocuments(
    @Param('code') code: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    if (currentUser.role === MemberRole.MEMBER && currentUser.memberCode !== code) {
      throw new ForbiddenException('You can only view your own documents.');
    }
    return this.memberService.getMemberDocuments(code);
  }

  /**
   * Verify KYC document (SS-031).
   */
  @Post('documents/:id/verify')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.ADMIN, MemberRole.STAFF, MemberRole.LOAN_OFFICER, MemberRole.MANAGER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Verify a KYC document', description: 'SS-031.' })
  @ApiResponse({ status: 201, description: 'Document verified' })
  async verifyDocument(
    @Param('id') documentId: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.memberService.verifyDocument(documentId, currentUser.id);
  }

  /**
   * Bulk import members from spreadsheet (SS-007).
   */
  @Post('bulk-import')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.ADMIN, MemberRole.STAFF, MemberRole.MANAGER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Bulk import members from a spreadsheet', description: 'SS-007.' })
  @ApiResponse({ status: 201, description: 'Import summary (created / failed counts)' })
  async bulkImport(@Body() body: { records: Array<{ fullName: string; phoneNumber: string; kebeleId: string }> }) {
    return this.memberService.bulkImport(body.records || []);
  }

  /**
   * Process member exit and savings refund (SS-017, R-15).
   */
  @Post(':code/exit')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.ADMIN, MemberRole.STAFF, MemberRole.MANAGER, MemberRole.ACCOUNTANT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Process member exit and savings refund', description: 'SS-017, R-15.' })
  @ApiResponse({ status: 201, description: 'Member exit processed' })
  async processExit(@Param('code') code: string) {
    return this.memberService.processMemberExit(code);
  }

  /**
   * Update member profile and / or lifecycle status (MM-U-001, SS-004/SS-005).
   */
  @Put(':code')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.MANAGER, MemberRole.COMMITTEE_CHAIR, MemberRole.STAFF)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Update a member profile and / or lifecycle status',
    description: 'MM-U-001. Immutable fields are rejected; status transitions are validated and audit-logged.',
  })
  @ApiResponse({ status: 200, description: 'Member updated with audit trail' })
  @ApiResponse({ status: 400, description: 'Invalid status transition or immutable field change' })
  @ApiResponse({ status: 409, description: 'Duplicate phone number' })
  @ApiResponse({ status: 404, description: 'Member not found' })
  async updateMember(
    @Param('code') code: string,
    @Body()
    body: {
      firstName?: string;
      fatherName?: string;
      grandFatherName?: string;
      phoneNumber?: string;
      employerName?: string;
      employerAddress?: string;
      businessLicenseNumber?: string;
      spouseFullName?: string;
      spousePhoneNumber?: string;
      spouseConsentVerified?: boolean;
      status?: MemberStatus;
      statusReason?: string;
    },
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.memberService.updateMember(code, body, { id: currentUser.id, role: currentUser.role });
  }

  /**
   * Soft-delete a member (MM-D-001). Member must be in EXITED status with no
   * active relationships. Hard delete is FORBIDDEN (10-year data retention).
   */
  @Delete(':code')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(MemberRole.ADMIN, MemberRole.SYSTEM_ADMIN, MemberRole.MANAGER)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Soft-delete a member',
    description: 'MM-D-001. Requires EXITED status and zero outstanding relationships. Hard delete FORBIDDEN.',
  })
  @ApiResponse({ status: 200, description: 'Member soft-deleted' })
  @ApiResponse({ status: 409, description: 'Member has active relationships' })
  @ApiResponse({ status: 422, description: 'Member not in EXITED status' })
  async deleteMember(
    @Param('code') code: string,
    @CurrentUser() currentUser: MemberEntity,
  ) {
    return this.memberService.softDeleteMember(code, { id: currentUser.id, role: currentUser.role });
  }
}
