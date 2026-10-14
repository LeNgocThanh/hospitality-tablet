import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
import { FileInterceptor } from '@nestjs/platform-express';
import axios from 'axios';
import * as crypto from 'crypto';
import FormData from 'form-data';
import { Public, JwtAuthGuard } from '../auth/auth.guard';
import { IdentityService } from './identity.service';
import { PermissionGuard, RequirePermissions } from './permission.guard';

class IdentityLoginDto {
  @IsOptional()
  @IsString()
  identifier?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsString()
  @MinLength(6)
  password: string;
}

class RefreshTokenDto {
  @IsString()
  refreshToken: string;
}

class UpdateOwnProfileDto {
  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsEmail()
  email?: string | null;

  @IsOptional()
  @IsString()
  phone?: string | null;

  @IsOptional()
  @IsString()
  avatarUrl?: string | null;

  @IsOptional()
  @IsString()
  telegramChatId?: string | null;

  @IsOptional()
  @IsString()
  telegramUsername?: string | null;

  @IsOptional()
  @IsString()
  zaloUserId?: string | null;

  @IsOptional()
  @IsString()
  zaloPhone?: string | null;

  @IsOptional()
  @IsString()
  facebookId?: string | null;

  @IsOptional()
  @IsString()
  facebookMessengerId?: string | null;

  @IsOptional()
  @IsString()
  facebookProfileUrl?: string | null;

  @IsOptional()
  @IsString()
  preferredNotifyChannel?: string | null;

  @IsOptional()
  @IsBoolean()
  notificationEnabled?: boolean;

  @IsOptional()
  metadata?: Record<string, any>;
}

class ChangeOwnPasswordDto {
  @IsString()
  currentPassword: string;

  @IsString()
  @MinLength(6)
  newPassword: string;
}

class CreateHotelUserDto {
  @IsOptional()
  @IsString()
  username?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  @IsString()
  displayName: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsArray()
  roleKeys?: string[];

  @IsOptional()
  @IsArray()
  permissions?: string[];

  @IsOptional()
  @IsArray()
  departmentKeys?: string[];
}

class UpdateHotelUserDto {
  @IsOptional()
  @IsArray()
  roleKeys?: string[];

  @IsOptional()
  @IsArray()
  permissions?: string[];

  @IsOptional()
  @IsArray()
  departmentKeys?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class CreatePlatformUserDto {
  @IsOptional()
  @IsString()
  username?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsString()
  displayName: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsArray()
  platformRoleKeys?: string[];

  @IsOptional()
  @IsArray()
  platformPermissions?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class UpdatePlatformUserDto {
  @IsOptional()
  @IsString()
  username?: string | null;

  @IsOptional()
  @IsEmail()
  email?: string | null;

  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsString()
  phone?: string | null;

  @IsOptional()
  @IsArray()
  platformRoleKeys?: string[];

  @IsOptional()
  @IsArray()
  platformPermissions?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class PlatformMembershipDto {
  @IsString()
  hotelId: string;

  @IsOptional()
  @IsArray()
  roleKeys?: string[];

  @IsOptional()
  @IsArray()
  permissions?: string[];

  @IsOptional()
  @IsArray()
  departmentKeys?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class RoleDto {
  @IsOptional()
  @IsString()
  hotelId?: string;

  @IsString()
  roleKey: string;

  @IsOptional()
  name?: string | Record<string, string>;

  @IsOptional()
  @IsArray()
  permissions?: string[];

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  metadata?: Record<string, any>;
}

@ApiTags('Identity')
@Controller('v1')
export class IdentityController {
  constructor(private readonly identity: IdentityService) {}

  @Public()
  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'User/staff login bằng username, email hoặc phone' })
  login(@Body() dto: IdentityLoginDto) {
    return this.identity.login(dto.identifier ?? dto.email ?? '', dto.password);
  }

  @Public()
  @Post('auth/refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Refresh access token và rotate refresh token' })
  refresh(@Body() dto: RefreshTokenDto) {
    return this.identity.refresh(dto.refreshToken);
  }

  @Post('auth/logout')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Logout và revoke refresh token nếu truyền kèm' })
  logout(@Body() dto: Partial<RefreshTokenDto>) {
    return this.identity.logout(dto.refreshToken);
  }

  @Get('auth/me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Thông tin actor hiện tại' })
  me(@Request() req: any) {
    return this.identity.me(req.user);
  }

  @Get('auth/profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Thông tin profile cá nhân của user hiện tại' })
  profile(@Request() req: any) {
    return this.identity.getOwnProfile(req.user);
  }

  @Patch('auth/profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật profile cá nhân và thông tin notification' })
  updateProfile(@Body() dto: UpdateOwnProfileDto, @Request() req: any) {
    return this.identity.updateOwnProfile(dto, req.user, {
      ip: req.ip,
      userAgent: req.headers?.['user-agent'],
    });
  }

  @Post('auth/profile/avatar')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor('file'))
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Upload avatar cá nhân lên Cloudinary và cập nhật profile' })
  async uploadAvatar(@UploadedFile() file: Express.Multer.File, @Request() req: any) {
    if (!file) throw new BadRequestException('Missing file');
    if (!file.mimetype?.startsWith('image/')) throw new BadRequestException('Avatar must be an image');
    const config = this.cloudinaryConfig();
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = this.cloudinaryPublicId(req.user?.userId || req.user?.username || 'user');
    const folder = config.folder;
    const signature = this.cloudinarySignature({ folder, public_id: publicId, timestamp }, config.apiSecret);
    const form = new FormData();
    form.append('file', file.buffer, { filename: file.originalname, contentType: file.mimetype });
    form.append('api_key', config.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('public_id', publicId);
    form.append('signature', signature);
    const res = await axios.post(`https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`, form, { headers: form.getHeaders() });
    const profile = await this.identity.updateOwnProfile({ avatarUrl: res.data.secure_url }, req.user, {
      ip: req.ip,
      userAgent: req.headers?.['user-agent'],
    });
    return {
      url: res.data.secure_url,
      publicId: res.data.public_id,
      resourceType: res.data.resource_type,
      format: res.data.format,
      bytes: res.data.bytes,
      originalName: file.originalname,
      ...profile,
    };
  }

  @Patch('auth/profile/password')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Đổi mật khẩu cá nhân' })
  changePassword(@Body() dto: ChangeOwnPasswordDto, @Request() req: any) {
    return this.identity.changeOwnPassword(dto, req.user, {
      ip: req.ip,
      userAgent: req.headers?.['user-agent'],
    });
  }

  @Get('auth/profile/events')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Log thay đổi profile cá nhân' })
  profileEvents(@Request() req: any) {
    return this.identity.listOwnProfileEvents(req.user);
  }

  @Get('admin/hotels/:slug/users')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('user:read')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Danh sách user thuộc khách sạn' })
  listHotelUsers(@Param('slug') slug: string, @Request() req: any) {
    return this.identity.listHotelUsers(slug, req.user);
  }

  @Post('admin/hotels/:slug/users')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('user:create')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo user hoặc gán user vào khách sạn' })
  createHotelUser(@Param('slug') slug: string, @Body() dto: CreateHotelUserDto, @Request() req: any) {
    return this.identity.createHotelUser({ ...dto, hotelId: slug }, req.user);
  }

  @Patch('admin/hotels/:slug/users/:userId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('user:update')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật membership/quyền user trong khách sạn' })
  updateHotelUser(
    @Param('slug') slug: string,
    @Param('userId') userId: string,
    @Body() dto: UpdateHotelUserDto,
    @Request() req: any,
  ) {
    return this.identity.updateHotelUser(slug, userId, dto, req.user);
  }

  @Delete('admin/hotels/:slug/users/:userId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('user:disable')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Disable user trong phạm vi khách sạn' })
  disableHotelUser(@Param('slug') slug: string, @Param('userId') userId: string, @Request() req: any) {
    return this.identity.disableHotelUser(slug, userId, req.user);
  }

  @Get('admin/roles')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('role:read')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Danh sách role template' })
  listRoles() {
    return this.identity.listRoles();
  }

  @Get('platform/permissions')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('platform:manage')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Permission catalog cấp platform' })
  listPermissions() {
    return this.identity.listPermissionCatalog();
  }

  @Get('platform/users')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('platform:manage')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Danh sách user toàn platform kèm memberships' })
  listPlatformUsers(@Request() req: any) {
    return this.identity.listPlatformUsers(req.user);
  }

  @Post('platform/users')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('platform:manage')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo user cấp platform không bắt buộc thuộc khách sạn' })
  createPlatformUser(@Body() dto: CreatePlatformUserDto, @Request() req: any) {
    return this.identity.createPlatformUser(dto, req.user);
  }

  @Patch('platform/users/:userId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('platform:manage')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật user cấp platform' })
  updatePlatformUser(@Param('userId') userId: string, @Body() dto: UpdatePlatformUserDto, @Request() req: any) {
    return this.identity.updatePlatformUser(userId, dto, req.user);
  }

  @Post('platform/users/:userId/memberships')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('platform:manage')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Gán user vào khách sạn từ Platform App' })
  createPlatformMembership(@Param('userId') userId: string, @Body() dto: PlatformMembershipDto, @Request() req: any) {
    return this.identity.createPlatformMembership(userId, dto, req.user);
  }

  @Patch('platform/users/:userId/memberships/:hotelId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('platform:manage')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật membership khách sạn từ Platform App' })
  updatePlatformMembership(
    @Param('userId') userId: string,
    @Param('hotelId') hotelId: string,
    @Body() dto: Partial<PlatformMembershipDto>,
    @Request() req: any,
  ) {
    return this.identity.updatePlatformMembership(userId, hotelId, dto, req.user);
  }

  @Delete('platform/users/:userId/memberships/:hotelId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('platform:manage')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Disable membership khách sạn từ Platform App' })
  disablePlatformMembership(@Param('userId') userId: string, @Param('hotelId') hotelId: string, @Request() req: any) {
    return this.identity.disablePlatformMembership(userId, hotelId, req.user);
  }

  @Get('platform/roles')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('platform:manage')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Danh sách role cấp platform' })
  listPlatformRoles() {
    return this.identity.listRoles();
  }

  @Post('platform/roles')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('platform:manage')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Tạo role cấp platform' })
  createRole(@Body() dto: RoleDto, @Request() req: any) {
    return this.identity.createRole(dto, req.user);
  }

  @Patch('platform/roles/:id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('platform:manage')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cập nhật role cấp platform' })
  updateRole(@Param('id') id: string, @Body() dto: Partial<RoleDto>, @Request() req: any) {
    return this.identity.updateRole(id, dto, req.user);
  }

  @Delete('platform/roles/:id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('platform:manage')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Xóa role cấp platform' })
  deleteRole(@Param('id') id: string, @Request() req: any) {
    return this.identity.deleteRole(id, req.user);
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
      folder: process.env.CLOUDINARY_AVATAR_FOLDER || process.env.CLOUDINARY_FOLDER || 'avatar_images',
    };
  }

  private cloudinaryPublicId(userId: string) {
    const safeUserId = String(userId || 'user').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    const timestamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
    return `${safeUserId}_${timestamp}`;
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
