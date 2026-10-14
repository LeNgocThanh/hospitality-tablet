import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import axios from 'axios';
import * as crypto from 'crypto';
import FormData from 'form-data';
import { IsIn, IsOptional, IsString } from 'class-validator';
import {
  MaintenanceKnowledgeCaseStatus,
  MaintenanceKnowledgePublicationTarget,
  MaintenanceLocationType,
  MaintenanceSeverity,
  MaintenanceService,
  MaintenanceTicketStatus,
  MaintenanceWorkStage,
} from '@app/maintenance';
import { NotificationsService } from '../notifications/notifications.service';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { buildAuditActorLabel } from './audit-actor';

class MaintenanceCategoryDto {
  @IsString() key: string;
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() description?: string | Record<string, string>;
  @IsOptional() @IsString() icon?: string;
  @IsOptional() priority?: number;
  @IsOptional() enabled?: boolean;
  @IsOptional() metadata?: Record<string, any>;
}

class CreateMaintenanceTicketDto {
  @IsOptional() @IsString() categoryId?: string;
  @IsOptional() title?: string | Record<string, string>;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsIn(['low', 'medium', 'high', 'urgent']) severity?: MaintenanceSeverity;
  @IsOptional() @IsIn(['room', 'public_area', 'restaurant', 'back_of_house', 'other']) locationType?: MaintenanceLocationType;
  @IsOptional() @IsString() roomNumber?: string;
  @IsOptional() @IsString() area?: string;
  @IsOptional() @IsString() assetCode?: string;
  @IsOptional() @IsString() reporterName?: string;
  @IsOptional() @IsString() reporterPhone?: string;
  @IsOptional() attachments?: Array<Record<string, any>>;
  @IsOptional() metadata?: Record<string, any>;
}

class UpdateMaintenanceTicketStatusDto {
  @IsString()
  @IsIn(['submitted', 'triaged', 'inspection_started', 'inspected', 'approval_required', 'approved', 'rejected', 'accepted', 'inspecting', 'repair_started', 'waiting_parts', 'fixing', 'repaired', 'verification_required', 'resolved', 'verified', 'completed', 'cancelled', 'cannot_access_room', 'duplicate', 'external_vendor_required', 'on_hold'])
  status: MaintenanceTicketStatus;
  @IsOptional() @IsString() note?: string;
}

class MaintenanceWorkLogDto {
  @IsOptional() @IsIn(['triage', 'inspection', 'approval', 'repair', 'parts', 'verification', 'completion', 'general'])
  stage?: MaintenanceWorkStage;
  @IsOptional() @IsString() eventType?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() attachments?: Array<Record<string, any>>;
  @IsOptional() materials?: Array<Record<string, any>>;
  @IsOptional() laborItems?: Array<Record<string, any>>;
  @IsOptional() cost?: Record<string, any>;
  @IsOptional() approval?: Record<string, any>;
  @IsOptional() checklist?: Record<string, any>;
  @IsOptional() @IsString() nextStatus?: MaintenanceTicketStatus;
  @IsOptional() payload?: Record<string, any>;
}

class AssignMaintenanceTicketDto {
  @IsOptional() @IsString() assignedUserId?: string;
  @IsOptional() @IsString() assignedUserName?: string;
  @IsOptional() @IsString() assignedDepartmentKey?: string;
  @IsOptional() @IsString() note?: string;
}

class DeleteMaintenanceMediaDto {
  @IsString() publicId: string;
  @IsOptional() @IsIn(['image', 'video', 'raw', 'auto']) resourceType?: 'image' | 'video' | 'raw' | 'auto';
}

class UpdateMaintenanceKnowledgeCaseDto {
  @IsOptional() title?: string | Record<string, string>;
  @IsOptional() @IsString() problemSummary?: string;
  @IsOptional() symptoms?: string[];
  @IsOptional() @IsString() rootCause?: string;
  @IsOptional() diagnosisSteps?: string[];
  @IsOptional() solutionSteps?: string[];
  @IsOptional() checklist?: Array<Record<string, any>>;
  @IsOptional() tools?: Array<Record<string, any>>;
  @IsOptional() materials?: Array<Record<string, any>>;
  @IsOptional() @IsString() safetyNotes?: string;
  @IsOptional() estimatedTimeMinutes?: number;
  @IsOptional() costRange?: Record<string, any>;
  @IsOptional() applicability?: Record<string, any>;
}

class UpdateMaintenanceKnowledgeCaseStatusDto {
  @IsString()
  @IsIn(['draft', 'reviewing', 'approved', 'published', 'rejected', 'archived'])
  status: MaintenanceKnowledgeCaseStatus;
}

class PublishMaintenanceKnowledgeCaseDto {
  @IsString()
  @IsIn(['tip', 'checklist', 'playbook', 'internal_rag'])
  targetType: MaintenanceKnowledgePublicationTarget;
  @IsOptional() @IsString() targetId?: string;
  @IsOptional() payloadSnapshot?: Record<string, any>;
}

@ApiTags('Maintenance Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions('miniapp:maintenance:read')
@Controller('v1/admin/hotels/:slug/maintenance')
export class MaintenanceAdminController {
  constructor(
    private readonly maintenance: MaintenanceService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get('categories')
  @ApiOperation({ summary: 'Danh sách nhóm lỗi/bảo trì' })
  listCategories(@Param('slug') slug: string) {
    return this.maintenance.listCategories(slug);
  }

  @Post('categories')
  @RequirePermissions('miniapp:maintenance:manage')
  createCategory(@Param('slug') slug: string, @Body() dto: MaintenanceCategoryDto) {
    return this.maintenance.saveCategory(slug, dto);
  }

  @Put('categories/:id')
  @RequirePermissions('miniapp:maintenance:manage')
  updateCategory(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: MaintenanceCategoryDto) {
    return this.maintenance.updateCategory(slug, id, dto);
  }

  @Delete('categories/:id')
  @RequirePermissions('miniapp:maintenance:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteCategory(@Param('slug') slug: string, @Param('id') id: string) {
    return this.maintenance.deleteCategory(slug, id);
  }

  @Get('tickets')
  @ApiOperation({ summary: 'Danh sách ticket bảo trì' })
  listTickets(
    @Param('slug') slug: string,
    @Query('status') status?: MaintenanceTicketStatus,
    @Query('severity') severity?: MaintenanceSeverity,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.maintenance.listTickets(slug, { status, severity, from, to });
  }

  @Post('tickets')
  @RequirePermissions('miniapp:maintenance:manage')
  async createTicket(@Param('slug') slug: string, @Body() dto: CreateMaintenanceTicketDto, @Request() req: any) {
    const ticket = await this.maintenance.createTicket(slug, {
      ...dto,
      metadata: {
        ...(dto.metadata ?? {}),
        actor: buildAuditActorLabel(req.user),
        source: 'admin',
      },
    });
    this.notifications.notifyMaintenanceTicketEvent({
      eventType: 'maintenance.ticket.created',
      ticket,
      actor: { source: 'admin', user: buildAuditActorLabel(req.user) },
    }).catch(() => {});
    return ticket;
  }

  @Get('reports/summary')
  @ApiOperation({ summary: 'Báo cáo tổng hợp bảo trì' })
  getReport(@Param('slug') slug: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.maintenance.getReport(slug, from, to);
  }

  @Get('knowledge-cases')
  @ApiOperation({ summary: 'Danh sách knowledge case bảo trì' })
  listKnowledgeCases(
    @Param('slug') slug: string,
    @Query('status') status?: MaintenanceKnowledgeCaseStatus,
    @Query('categoryId') categoryId?: string,
    @Query('sourceTicketId') sourceTicketId?: string,
  ) {
    return this.maintenance.listKnowledgeCases(slug, { status, categoryId, sourceTicketId });
  }

  @Get('knowledge-cases/:caseId')
  @ApiOperation({ summary: 'Chi tiết knowledge case bảo trì' })
  getKnowledgeCase(@Param('slug') slug: string, @Param('caseId') caseId: string) {
    return this.maintenance.getKnowledgeCase(slug, caseId);
  }

  @Put('knowledge-cases/:caseId')
  @RequirePermissions('miniapp:maintenance:manage')
  @ApiOperation({ summary: 'Cập nhật knowledge case bảo trì' })
  updateKnowledgeCase(@Param('slug') slug: string, @Param('caseId') caseId: string, @Body() dto: UpdateMaintenanceKnowledgeCaseDto) {
    return this.maintenance.updateKnowledgeCase(slug, caseId, dto as any);
  }

  @Patch('knowledge-cases/:caseId/status')
  @RequirePermissions('miniapp:maintenance:manage')
  @ApiOperation({ summary: 'Đổi trạng thái duyệt knowledge case bảo trì' })
  updateKnowledgeCaseStatus(@Param('slug') slug: string, @Param('caseId') caseId: string, @Body() dto: UpdateMaintenanceKnowledgeCaseStatusDto, @Request() req: any) {
    return this.maintenance.updateKnowledgeCaseStatus(slug, caseId, dto.status, buildAuditActorLabel(req.user));
  }

  @Delete('knowledge-cases/:caseId')
  @RequirePermissions('miniapp:maintenance:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa knowledge case bảo trì' })
  deleteKnowledgeCase(@Param('slug') slug: string, @Param('caseId') caseId: string) {
    return this.maintenance.deleteKnowledgeCase(slug, caseId);
  }

  @Post('knowledge-cases/:caseId/publish')
  @RequirePermissions('miniapp:maintenance:manage')
  @ApiOperation({ summary: 'Publish knowledge case bảo trì sang target nội bộ' })
  publishKnowledgeCase(@Param('slug') slug: string, @Param('caseId') caseId: string, @Body() dto: PublishMaintenanceKnowledgeCaseDto, @Request() req: any) {
    return this.maintenance.publishKnowledgeCase(slug, caseId, dto, buildAuditActorLabel(req.user));
  }

  @Get('knowledge-cases/:caseId/publications')
  @ApiOperation({ summary: 'Danh sách publication của knowledge case bảo trì' })
  listKnowledgePublications(@Param('slug') slug: string, @Param('caseId') caseId: string) {
    return this.maintenance.listKnowledgePublications(slug, caseId);
  }

  @Post('tickets/:id/knowledge-case')
  @RequirePermissions('miniapp:maintenance:manage')
  @ApiOperation({ summary: 'Tạo draft knowledge case từ ticket bảo trì đã hoàn tất' })
  createKnowledgeCaseFromTicket(@Param('slug') slug: string, @Param('id') id: string, @Request() req: any) {
    return this.maintenance.createKnowledgeCaseFromTicket(slug, id, buildAuditActorLabel(req.user));
  }

  @Get('tickets/:id')
  @ApiOperation({ summary: 'Chi tiết ticket bảo trì' })
  getTicket(@Param('slug') slug: string, @Param('id') id: string) {
    return this.maintenance.getTicket(slug, id);
  }

  @Patch('tickets/:id/status')
  @RequirePermissions('miniapp:maintenance:status:update')
  @ApiOperation({ summary: 'Cập nhật trạng thái ticket bảo trì' })
  updateTicketStatus(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateMaintenanceTicketStatusDto, @Request() req: any) {
    return this.maintenance.updateTicketStatus(slug, id, dto.status, dto.note, buildAuditActorLabel(req.user));
  }

  @Post('tickets/:id/worklogs')
  @RequirePermissions('miniapp:maintenance:status:update')
  @ApiOperation({ summary: 'Thêm worklog theo giai đoạn cho ticket bảo trì' })
  addWorkLog(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: MaintenanceWorkLogDto, @Request() req: any) {
    return this.maintenance.addWorkLog(slug, id, dto, buildAuditActorLabel(req.user));
  }

  @Post('media/upload')
  @RequirePermissions('miniapp:maintenance:status:update')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Upload ảnh/video/chứng từ bảo trì lên Cloudinary' })
  async uploadMedia(@Param('slug') slug: string, @UploadedFile() file: Express.Multer.File, @Body('resourceType') resourceType?: 'image' | 'video' | 'raw' | 'auto') {
    if (!file) throw new BadRequestException('Missing file');
    const config = this._cloudinaryConfig();
    const kind = resourceType === 'video' ? 'video' : resourceType === 'raw' ? 'raw' : file.mimetype?.startsWith('video/') ? 'video' : 'image';
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = this._cloudinaryPublicId(slug);
    const folder = config.folder;
    const signature = this._cloudinarySignature({ folder, public_id: publicId, timestamp }, config.apiSecret);
    const form = new FormData();
    form.append('file', file.buffer, { filename: file.originalname, contentType: file.mimetype });
    form.append('api_key', config.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('public_id', publicId);
    form.append('signature', signature);
    const res = await axios.post(`https://api.cloudinary.com/v1_1/${config.cloudName}/${kind}/upload`, form, { headers: form.getHeaders() });
    return {
      type: kind === 'video' ? 'video' : 'image',
      url: res.data.secure_url,
      publicId: res.data.public_id,
      resourceType: res.data.resource_type,
      format: res.data.format,
      bytes: res.data.bytes,
      originalName: file.originalname,
    };
  }

  @Post('media/delete')
  @RequirePermissions('miniapp:maintenance:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xóa ảnh/video/chứng từ bảo trì trên Cloudinary' })
  async deleteMedia(@Body() dto: DeleteMaintenanceMediaDto) {
    const config = this._cloudinaryConfig();
    const kind = dto.resourceType === 'video' ? 'video' : dto.resourceType === 'raw' ? 'raw' : 'image';
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = this._cloudinarySignature({ public_id: dto.publicId, timestamp }, config.apiSecret);
    const form = new FormData();
    form.append('api_key', config.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('public_id', dto.publicId);
    form.append('signature', signature);
    const res = await axios.post(`https://api.cloudinary.com/v1_1/${config.cloudName}/${kind}/destroy`, form, { headers: form.getHeaders() });
    return { success: res.data.result === 'ok' || res.data.result === 'not found', result: res.data.result };
  }

  @Patch('tickets/:id/assignment')
  @RequirePermissions('miniapp:maintenance:status:update')
  @ApiOperation({ summary: 'Gán người/bộ phận xử lý ticket bảo trì' })
  assignTicket(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: AssignMaintenanceTicketDto, @Request() req: any) {
    return this.maintenance.assignTicket(slug, id, dto, buildAuditActorLabel(req.user));
  }

  private _cloudinaryConfig() {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) {
      throw new BadRequestException('Missing Cloudinary env: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET');
    }
    return {
      cloudName,
      apiKey,
      apiSecret,
      folder: process.env.CLOUDINARY_MAINTENANCE_FOLDER || process.env.CLOUDINARY_FOLDER || 'hospitality/maintenance',
    };
  }

  private _cloudinaryPublicId(slug: string) {
    const safeSlug = slug.replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
    const timestamp = new Date().toISOString().replace(/[-:.TZ]/g, '');
    const random = crypto.randomBytes(4).toString('hex');
    return `${safeSlug}_${timestamp}_${random}`;
  }

  private _cloudinarySignature(params: Record<string, string | number | undefined>, apiSecret: string) {
    const payload = Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== '')
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => `${key}=${value}`)
      .join('&');
    return crypto.createHash('sha1').update(`${payload}${apiSecret}`).digest('hex');
  }
}
