import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import axios from 'axios';
import * as crypto from 'crypto';
import FormData from 'form-data';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { SignageService } from '@app/signage';

@ApiTags('Signage Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('v1/admin/hotels/:slug/signage')
export class SignageAdminController {
  constructor(private readonly signage: SignageService) {}

  @Get()
  @RequirePermissions('hotel:read')
  @ApiOperation({ summary: 'Danh sách nội dung màn hình chờ' })
  list(@Param('slug') slug: string) {
    return this.signage.list(slug);
  }

  @Get('analytics/summary')
  @RequirePermissions('hotel:read')
  @ApiOperation({ summary: 'Tổng quan hiệu quả signage' })
  analyticsSummary(@Param('slug') slug: string, @Query() query: any) {
    return this.signage.analyticsSummary(slug, this.analyticsFilter(query));
  }

  @Get('analytics/by-content')
  @RequirePermissions('hotel:read')
  @ApiOperation({ summary: 'Hiệu quả signage theo nội dung' })
  analyticsByContent(@Param('slug') slug: string, @Query() query: any) {
    return this.signage.analyticsByContent(slug, this.analyticsFilter(query));
  }

  @Get('analytics/by-device')
  @RequirePermissions('hotel:read')
  @ApiOperation({ summary: 'Hiệu quả signage theo tablet/phòng' })
  analyticsByDevice(@Param('slug') slug: string, @Query() query: any) {
    return this.signage.analyticsByDevice(slug, this.analyticsFilter(query));
  }

  @Get('analytics/events')
  @RequirePermissions('hotel:read')
  @ApiOperation({ summary: 'Event signage gần đây' })
  analyticsEvents(@Param('slug') slug: string, @Query() query: any) {
    return this.signage.analyticsEvents(slug, this.analyticsFilter(query));
  }

  @Post()
  @RequirePermissions('hotel:manage')
  @ApiOperation({ summary: 'Tạo nội dung màn hình chờ' })
  create(@Param('slug') slug: string, @Body() body: any) {
    return this.signage.create(slug, body);
  }

  @Put(':id')
  @RequirePermissions('hotel:manage')
  @ApiOperation({ summary: 'Cập nhật nội dung màn hình chờ' })
  update(@Param('slug') slug: string, @Param('id') id: string, @Body() body: any) {
    return this.signage.update(slug, id, body);
  }

  @Delete(':id')
  @RequirePermissions('hotel:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa nội dung màn hình chờ' })
  delete(@Param('slug') slug: string, @Param('id') id: string) {
    return this.signage.delete(slug, id);
  }

  @Post('media/upload')
  @RequirePermissions('hotel:manage')
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Upload media signage lên Cloudinary' })
  async uploadMedia(@Param('slug') slug: string, @UploadedFile() file: Express.Multer.File, @Body('resourceType') resourceType?: 'image' | 'video' | 'raw' | 'auto') {
    if (!file) throw new BadRequestException('Missing file');
    const config = this.cloudinaryConfig();
    const kind = resourceType === 'video' ? 'video' : resourceType === 'raw' ? 'raw' : 'image';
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
      folder: process.env.CLOUDINARY_SIGNAGE_FOLDER || process.env.CLOUDINARY_FOLDER || 'hospitality/signage',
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

  private analyticsFilter(query: any) {
    return {
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      contentId: query.contentId || undefined,
      apiKeyId: query.apiKeyId || undefined,
      roomNumber: query.roomNumber || undefined,
      scopeType: query.scopeType || undefined,
      limit: query.limit ? Number(query.limit) : undefined,
    };
  }
}
