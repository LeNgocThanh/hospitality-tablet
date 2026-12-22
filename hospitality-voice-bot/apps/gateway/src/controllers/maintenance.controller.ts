import { BadRequestException, Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { GuestScope, GuestScopeGuard } from '../auth/guest-scope.guard';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import axios from 'axios';
import * as crypto from 'crypto';
import FormData from 'form-data';
import { IsArray, IsIn, IsOptional, IsString } from 'class-validator';
import { MaintenanceLocationType, MaintenanceService, MaintenanceSeverity } from '@app/maintenance';
import { NotificationsService } from '../notifications/notifications.service';

class CreateMaintenanceTicketDto {
  @IsOptional() @IsString() categoryId?: string;
  @IsOptional() title?: string | Record<string, string>;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() severity?: MaintenanceSeverity;
  @IsOptional() @IsString() locationType?: MaintenanceLocationType;
  @IsOptional() @IsString() roomNumber?: string;
  @IsOptional() @IsString() area?: string;
  @IsOptional() @IsString() assetCode?: string;
  @IsOptional() @IsString() reporterName?: string;
  @IsOptional() @IsString() reporterPhone?: string;
  @IsOptional() @IsString() sessionId?: string;
  @IsOptional() @IsArray() attachments?: Array<Record<string, any>>;
  @IsOptional() metadata?: Record<string, any>;
}

class DeleteMaintenanceMediaDto {
  @IsString() publicId: string;
  @IsOptional() @IsIn(['image', 'video', 'raw', 'auto']) resourceType?: 'image' | 'video' | 'raw' | 'auto';
}

@ApiTags('Maintenance')
@UseGuards(GuestScopeGuard)
@Controller('v1/maintenance')
export class MaintenanceController {
  constructor(
    private readonly maintenance: MaintenanceService,
    private readonly notifications: NotificationsService,
  ) {}

  @GuestScope('miniapp:maintenance:read')
  @Get('catalog')
  @ApiOperation({ summary: 'Danh mục lỗi/bảo trì cho khách theo API key' })
  getCatalog(@Request() req: any) {
    return this.maintenance.getCatalog(req.user.hotelId);
  }

  @GuestScope('miniapp:maintenance:read')
  @Get('tickets/:id')
  @ApiOperation({ summary: 'Khách xem trạng thái ticket bảo trì' })
  getTicket(@Param('id') id: string, @Query('sessionId') sessionId: string | undefined, @Request() req: any) {
    return this.maintenance.getGuestTicket(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId,
    });
  }

  @GuestScope('miniapp:maintenance:create')
  @Patch('tickets/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Khách hủy ticket bảo trì khi còn mới gửi' })
  cancelTicket(@Param('id') id: string, @Body() body: { sessionId?: string; reason?: string }, @Request() req: any) {
    return this.maintenance.cancelGuestTicket(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId: body.sessionId,
      reason: body.reason,
    });
  }

  @GuestScope('miniapp:maintenance:create')
  @Post('tickets')
  @ApiOperation({ summary: 'Khách tạo ticket bảo trì' })
  async createTicket(@Body() dto: CreateMaintenanceTicketDto, @Request() req: any) {
    const context = req.user?.context ?? {};
    const locationType = dto.locationType ?? 'room';
    const ticket = await this.maintenance.createTicket(req.user.hotelId, {
      ...dto,
      locationType,
      roomNumber: locationType === 'room' ? (dto.roomNumber || context.roomNumber) : undefined,
      metadata: {
        ...(dto.metadata ?? {}),
        sessionId: dto.sessionId,
        sourceApiKeyId: req.user?.keyId,
        sourceApiKeyLabel: req.user?.keyLabel,
        sourceApiKeyType: req.user?.keyType,
        apiKeyContext: context,
        actor: req.user?.keyLabel ?? 'guest',
      },
    });
    this.notifications.notifyMaintenanceTicketEvent({
      eventType: 'maintenance.ticket.created',
      ticket,
      actor: { source: 'guest', apiKeyLabel: req.user?.keyLabel },
    }).catch(() => {});
    return ticket;
  }

  @GuestScope('miniapp:maintenance:create')
  @Post('media/upload')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Khách upload ảnh/video sự cố bảo trì lên Cloudinary' })
  async uploadMedia(@Request() req: any, @UploadedFile() file: Express.Multer.File, @Body('resourceType') resourceType?: 'image' | 'video' | 'raw' | 'auto') {
    if (!file) throw new BadRequestException('Missing file');
    const config = this._cloudinaryConfig();
    const kind = resourceType === 'video' ? 'video' : resourceType === 'raw' ? 'raw' : file.mimetype?.startsWith('video/') ? 'video' : 'image';
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = this._cloudinaryPublicId(req.user.hotelId);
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

  @GuestScope('miniapp:maintenance:create')
  @Post('media/delete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Khách xóa ảnh/video sự cố bảo trì trên Cloudinary' })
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
