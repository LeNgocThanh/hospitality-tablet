import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import axios from 'axios';
import * as crypto from 'crypto';
import FormData from 'form-data';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { LostFoundCaseStatus, LostFoundCaseType, LostFoundItemCategory, LostFoundLocationType, LostFoundService, LostFoundTaskStatus } from '@app/lost-found';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { buildAuditActorLabel } from './audit-actor';

class UpsertLostFoundCaseDto {
  @IsOptional() @IsString() type?: LostFoundCaseType;
  @IsOptional() @IsString() guestName?: string;
  @IsOptional() @IsString() guestPhone?: string;
  @IsOptional() @IsString() guestEmail?: string;
  @IsOptional() @IsString() roomNumber?: string;
  @IsOptional() @IsString() locationType?: LostFoundLocationType;
  @IsOptional() @IsString() locationText?: string;
  @IsOptional() @IsString() itemCategory?: LostFoundItemCategory;
  @IsOptional() @IsString() itemName?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() lostAt?: string;
  @IsOptional() @IsString() foundAt?: string;
  @IsOptional() attachments?: any[];
  @IsOptional() metadata?: Record<string, any>;
}

class UpdateLostFoundStatusDto {
  @IsString()
  @IsIn(['reported', 'searching', 'pending_guest_info', 'not_found', 'dormant', 'reopened', 'found', 'matched', 'return_scheduled', 'returned', 'archived', 'cancelled'])
  status: LostFoundCaseStatus;
  @IsOptional() @IsString() note?: string;
  @IsOptional() attachments?: Array<Record<string, any>>;
}

class LostFoundTaskDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() assignedUserId?: string;
  @IsOptional() @IsString() assignedUserName?: string;
  @IsOptional() @IsString() assignedDepartmentKey?: string;
  @IsOptional() @IsString() dueAt?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() metadata?: Record<string, any>;
}

class UpdateLostFoundTaskStatusDto {
  @IsString()
  @IsIn(['open', 'claimed', 'done', 'cancelled'])
  status: LostFoundTaskStatus;
  @IsOptional() @IsString() note?: string;
  @IsOptional() metadata?: Record<string, any>;
}

class UpsertLostFoundStorageDto {
  @IsOptional() @IsString() code?: string;
  @IsOptional() name?: Record<string, string> | string;
  @IsOptional() @IsString() locationText?: string;
  @IsOptional() @IsString() departmentKey?: string;
  @IsOptional() @IsString() managerName?: string;
  @IsOptional() enabled?: boolean;
  @IsOptional() metadata?: Record<string, any>;
}

class StoreLostFoundCaseDto {
  @IsString()
  storageLocationId: string;
  @IsOptional() @IsString() storageSlot?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() attachments?: Array<Record<string, any>>;
}

class ReleaseLostFoundCaseDto {
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() releasedByName?: string;
  @IsOptional() attachments?: Array<Record<string, any>>;
}

@ApiTags('Lost Found Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions('miniapp:lost_found:read')
@Controller('v1/admin/hotels/:slug/lost-found')
export class LostFoundAdminController {
  constructor(private readonly lostFound: LostFoundService) {}

  @Get('cases')
  @ApiOperation({ summary: 'Admin list lost and found cases' })
  listCases(
    @Param('slug') slug: string,
    @Query('status') status?: LostFoundCaseStatus,
    @Query('type') type?: LostFoundCaseType,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('q') q?: string,
  ) {
    return this.lostFound.listCases(slug, { status, type, from, to, q });
  }

  @Get('storage-locations')
  @ApiOperation({ summary: 'Admin list lost and found storage locations' })
  listStorageLocations(@Param('slug') slug: string, @Query('includeDisabled') includeDisabled?: string) {
    return this.lostFound.listStorageLocations(slug, includeDisabled === 'true');
  }

  @Post('storage-locations')
  @RequirePermissions('miniapp:lost_found:manage')
  @ApiOperation({ summary: 'Admin create lost and found storage location' })
  createStorageLocation(@Param('slug') slug: string, @Body() dto: UpsertLostFoundStorageDto) {
    return this.lostFound.createStorageLocation(slug, dto as any);
  }

  @Patch('storage-locations/:storageId')
  @RequirePermissions('miniapp:lost_found:manage')
  @ApiOperation({ summary: 'Admin update lost and found storage location' })
  updateStorageLocation(@Param('slug') slug: string, @Param('storageId') storageId: string, @Body() dto: UpsertLostFoundStorageDto) {
    return this.lostFound.updateStorageLocation(slug, storageId, dto as any);
  }

  @Delete('storage-locations/:storageId')
  @RequirePermissions('miniapp:lost_found:manage')
  @ApiOperation({ summary: 'Admin disable lost and found storage location' })
  disableStorageLocation(@Param('slug') slug: string, @Param('storageId') storageId: string) {
    return this.lostFound.disableStorageLocation(slug, storageId);
  }

  @Post('cases')
  @RequirePermissions('miniapp:lost_found:manage')
  @ApiOperation({ summary: 'Admin create lost and found case' })
  createCase(@Param('slug') slug: string, @Body() dto: UpsertLostFoundCaseDto, @Request() req: any) {
    return this.lostFound.createCase(slug, this.datePayload(dto), buildAuditActorLabel(req.user));
  }

  @Get('cases/:id')
  @ApiOperation({ summary: 'Admin get lost and found case detail' })
  getCase(@Param('slug') slug: string, @Param('id') id: string) {
    return this.lostFound.getCase(slug, id);
  }

  @Patch('cases/:id')
  @RequirePermissions('miniapp:lost_found:manage')
  @ApiOperation({ summary: 'Admin update lost and found case' })
  updateCase(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpsertLostFoundCaseDto, @Request() req: any) {
    return this.lostFound.updateCase(slug, id, this.datePayload(dto), buildAuditActorLabel(req.user));
  }

  @Patch('cases/:id/status')
  @RequirePermissions('miniapp:lost_found:status:update')
  @ApiOperation({ summary: 'Admin update lost and found status' })
  updateStatus(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateLostFoundStatusDto, @Request() req: any) {
    return this.lostFound.updateCaseStatus(slug, id, dto.status, dto.note, buildAuditActorLabel(req.user), undefined, dto.attachments);
  }

  @Post('cases/:id/storage/store')
  @RequirePermissions('miniapp:lost_found:status:update')
  @ApiOperation({ summary: 'Admin store lost and found case item' })
  storeCase(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: StoreLostFoundCaseDto, @Request() req: any) {
    return this.lostFound.storeCase(slug, id, {
      ...dto,
      actorUserId: req.user?.sub ?? req.user?.id,
      actorName: buildAuditActorLabel(req.user),
    }, buildAuditActorLabel(req.user));
  }

  @Post('cases/:id/storage/release')
  @RequirePermissions('miniapp:lost_found:status:update')
  @ApiOperation({ summary: 'Admin release lost and found case item from storage' })
  releaseCase(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: ReleaseLostFoundCaseDto, @Request() req: any) {
    return this.lostFound.releaseCaseFromStorage(slug, id, dto, buildAuditActorLabel(req.user));
  }

  @Post('media/upload')
  @RequirePermissions('miniapp:lost_found:status:update')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Upload ảnh đồ thất lạc/tìm thấy lên Cloudinary' })
  async uploadMedia(@Param('slug') slug: string, @UploadedFile() file: Express.Multer.File, @Body('resourceType') resourceType?: 'image' | 'video' | 'raw' | 'auto') {
    if (!file) throw new BadRequestException('Missing file');
    const config = this.cloudinaryConfig();
    const kind = resourceType === 'video' ? 'video' : resourceType === 'raw' ? 'raw' : file.mimetype?.startsWith('video/') ? 'video' : 'image';
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = this.cloudinaryPublicId(slug);
    const folder = config.folder;
    const signature = this.cloudinarySignature({ folder, public_id: publicId, timestamp }, config.apiSecret);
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

  @Post('cases/:id/tasks')
  @RequirePermissions('miniapp:lost_found:manage')
  @ApiOperation({ summary: 'Admin create short-lived task for lost and found case' })
  createTask(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: LostFoundTaskDto, @Request() req: any) {
    return this.lostFound.createTask(slug, id, {
      ...dto,
      dueAt: dto.dueAt ? new Date(dto.dueAt) : undefined,
    }, buildAuditActorLabel(req.user));
  }

  @Patch('cases/:id/tasks/:taskId/status')
  @RequirePermissions('miniapp:lost_found:status:update')
  @ApiOperation({ summary: 'Admin update lost and found task status' })
  updateTaskStatus(@Param('slug') slug: string, @Param('id') id: string, @Param('taskId') taskId: string, @Body() dto: UpdateLostFoundTaskStatusDto, @Request() req: any) {
    return this.lostFound.updateTaskStatus(slug, id, taskId, dto.status, dto.note, buildAuditActorLabel(req.user), dto.metadata);
  }

  private datePayload(dto: UpsertLostFoundCaseDto) {
    return {
      ...dto,
      lostAt: dto.lostAt ? new Date(dto.lostAt) : undefined,
      foundAt: dto.foundAt ? new Date(dto.foundAt) : undefined,
    };
  }

  private cloudinaryConfig() {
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
      folder: process.env.CLOUDINARY_LOST_ITEMS_FOLDER || process.env.CLOUDINARY_FOLDER || 'lost_items_images',
    };
  }

  private cloudinaryPublicId(slug: string) {
    const safeSlug = slug.replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
    const timestamp = new Date().toISOString().replace(/[-:.TZ]/g, '');
    const random = crypto.randomBytes(4).toString('hex');
    return `${safeSlug}_${timestamp}_${random}`;
  }

  private cloudinarySignature(params: Record<string, string | number | undefined>, apiSecret: string) {
    const payload = Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== '')
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => `${key}=${value}`)
      .join('&');
    return crypto.createHash('sha1').update(`${payload}${apiSecret}`).digest('hex');
  }
}
