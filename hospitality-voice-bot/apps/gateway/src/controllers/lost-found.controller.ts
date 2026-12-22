import { BadRequestException, Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { GuestScope, GuestScopeGuard } from '../auth/guest-scope.guard';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import axios from 'axios';
import * as crypto from 'crypto';
import FormData from 'form-data';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { LostFoundCaseStatus, LostFoundCaseType, LostFoundItemCategory, LostFoundLocationType, LostFoundService } from '@app/lost-found';

class CreateLostFoundCaseDto {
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
  @IsOptional() @IsString() sessionId?: string;
  @IsOptional() metadata?: Record<string, any>;
}

class DeleteLostFoundMediaDto {
  @IsString() publicId: string;
  @IsOptional() @IsIn(['image', 'video', 'raw', 'auto']) resourceType?: 'image' | 'video' | 'raw' | 'auto';
}

@ApiTags('Lost Found')
@UseGuards(GuestScopeGuard)
@Controller('v1/lost-found')
export class LostFoundController {
  constructor(private readonly lostFound: LostFoundService) {}

  @GuestScope('miniapp:lost_found:read')
  @Get('cases/recent')
  @ApiOperation({ summary: 'Guest recent lost and found cases by API key/session' })
  recentCases(@Query('sessionId') sessionId: string | undefined, @Request() req: any) {
    return this.lostFound.listRecentCasesForSource(req.user.hotelId, {
      sourceApiKeyId: req.user?.keyId,
      sessionId,
    });
  }

  @GuestScope('miniapp:lost_found:read')
  @Get('cases/:id')
  @ApiOperation({ summary: 'Guest get lost and found case status' })
  getCase(@Param('id') id: string, @Query('sessionId') sessionId: string | undefined, @Request() req: any) {
    return this.lostFound.getGuestCase(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId,
    });
  }

  @GuestScope('miniapp:lost_found:create')
  @Patch('cases/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Guest cancel early lost and found case' })
  cancelCase(@Param('id') id: string, @Body() body: { sessionId?: string; reason?: string }, @Request() req: any) {
    return this.lostFound.cancelGuestCase(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId: body.sessionId,
      reason: body.reason,
    });
  }

  @GuestScope('miniapp:lost_found:create')
  @Post('cases')
  @ApiOperation({ summary: 'Guest create lost and found case' })
  createCase(@Body() dto: CreateLostFoundCaseDto, @Request() req: any) {
    const context = req.user?.context ?? {};
    return this.lostFound.createCase(req.user.hotelId, {
      ...dto,
      roomNumber: dto.roomNumber || context.roomNumber,
      lostAt: dto.lostAt ? new Date(dto.lostAt) : undefined,
      foundAt: dto.foundAt ? new Date(dto.foundAt) : undefined,
      reportedBy: req.user?.keyLabel ?? 'guest',
      metadata: {
        ...(dto.metadata ?? {}),
        sessionId: dto.sessionId,
        sourceApiKeyId: req.user?.keyId,
        sourceApiKeyLabel: req.user?.keyLabel,
        sourceApiKeyType: req.user?.keyType,
        apiKeyContext: context,
      },
    }, req.user?.keyLabel ?? 'guest');
  }

  @GuestScope('miniapp:lost_found:create')
  @Post('media/upload')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Guest upload lost and found image/video to Cloudinary' })
  async uploadMedia(@Request() req: any, @UploadedFile() file: Express.Multer.File, @Body('resourceType') resourceType?: 'image' | 'video' | 'raw' | 'auto') {
    if (!file) throw new BadRequestException('Missing file');
    const config = this.cloudinaryConfig();
    const kind = resourceType === 'video' ? 'video' : resourceType === 'raw' ? 'raw' : file.mimetype?.startsWith('video/') ? 'video' : 'image';
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = this.cloudinaryPublicId(req.user.hotelId);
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

  @GuestScope('miniapp:lost_found:create')
  @Post('media/delete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Guest delete lost and found image/video from Cloudinary' })
  async deleteMedia(@Body() dto: DeleteLostFoundMediaDto) {
    const config = this.cloudinaryConfig();
    const kind = dto.resourceType === 'video' ? 'video' : dto.resourceType === 'raw' ? 'raw' : 'image';
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = this.cloudinarySignature({ public_id: dto.publicId, timestamp }, config.apiSecret);
    const form = new FormData();
    form.append('api_key', config.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('public_id', dto.publicId);
    form.append('signature', signature);
    const res = await axios.post(`https://api.cloudinary.com/v1_1/${config.cloudName}/${kind}/destroy`, form, { headers: form.getHeaders() });
    return { success: res.data.result === 'ok' || res.data.result === 'not found', result: res.data.result };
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
