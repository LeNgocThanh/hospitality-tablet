import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsOptional, IsString } from 'class-validator';
import { HotelService } from '@app/hotel';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from './permission.guard';

class DepartmentCatalogDto {
  @IsString()
  departmentKey: string;

  @IsOptional()
  name?: string | Record<string, string>;

  @IsOptional()
  description?: string | Record<string, string>;

  @IsOptional()
  @IsString()
  icon?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  enabled?: boolean;

  @IsOptional()
  priority?: number;

  @IsOptional()
  metadata?: Record<string, any>;
}

class MiniAppCatalogDto {
  @IsString()
  appKey: string;

  @IsOptional()
  name?: string | Record<string, string>;

  @IsOptional()
  description?: string | Record<string, string>;

  @IsOptional()
  @IsString()
  icon?: string;

  @IsOptional()
  @IsString()
  route?: string;

  @IsOptional()
  @IsString()
  url?: string;

  @IsOptional()
  @IsString()
  launchMode?: 'iframe' | 'micro_frontend' | 'external';

  @IsOptional()
  @IsArray()
  allowedOrigins?: string[];

  @IsOptional()
  @IsString()
  groupKey?: string;

  @IsOptional()
  enabled?: boolean;

  @IsOptional()
  priority?: number;

  @IsOptional()
  @IsArray()
  triggerKeywords?: string[];

  @IsOptional()
  routingPriority?: number;

  @IsOptional()
  @IsString()
  statusDomain?: string;

  @IsOptional()
  @IsString()
  statusWorkflowKey?: string;

  @IsOptional()
  @IsString()
  departmentKey?: string;

  @IsOptional()
  @IsArray()
  departmentKeys?: string[];

  @IsOptional()
  sla?: Record<string, any>;

  @IsOptional()
  notificationRules?: Record<string, any>;

  @IsOptional()
  permissions?: Record<string, any>;

  @IsOptional()
  requiredScopes?: Record<string, any>;

  @IsOptional()
  contextSchema?: Record<string, any>;

  @IsOptional()
  eventSchema?: Record<string, any>;

  @IsOptional()
  inboxMapping?: Record<string, any>;

  @IsOptional()
  metadata?: Record<string, any>;
}

class StatusCatalogDto {
  @IsString()
  domain: string;

  @IsString()
  value: string;

  @IsOptional()
  label?: string | Record<string, string>;

  @IsOptional()
  @IsString()
  group?: string;

  @IsOptional()
  terminal?: boolean;

  @IsOptional()
  priority?: number;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsString()
  icon?: string;

  @IsOptional()
  metadata?: Record<string, any>;
}

@ApiTags('Platform Catalogs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions('platform:manage')
@Controller('v1/platform')
export class PlatformCatalogController {
  constructor(private readonly hotel: HotelService) {}

  @Get('department-catalogs')
  @ApiOperation({ summary: 'Danh mục bộ phận gốc cấp platform' })
  listDepartmentCatalogs() {
    return this.hotel.listDepartmentCatalogs();
  }

  @Post('department-catalogs')
  @ApiOperation({ summary: 'Tạo bộ phận gốc cấp platform' })
  createDepartmentCatalog(@Body() dto: DepartmentCatalogDto) {
    return this.hotel.createDepartmentCatalog(dto);
  }

  @Put('department-catalogs/:id')
  @ApiOperation({ summary: 'Cập nhật bộ phận gốc cấp platform' })
  updateDepartmentCatalog(@Param('id') id: string, @Body() dto: DepartmentCatalogDto) {
    return this.hotel.updateDepartmentCatalog(id, dto);
  }

  @Delete('department-catalogs/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xóa bộ phận gốc cấp platform' })
  deleteDepartmentCatalog(@Param('id') id: string) {
    return this.hotel.deleteDepartmentCatalog(id).then(() => ({ success: true }));
  }

  @Get('mini-app-catalogs')
  @ApiOperation({ summary: 'Danh mục mini app gốc cấp platform' })
  listMiniAppCatalogs() {
    return this.hotel.listMiniAppCatalogs();
  }

  @Post('mini-app-catalogs')
  @ApiOperation({ summary: 'Tạo mini app gốc cấp platform' })
  createMiniAppCatalog(@Body() dto: MiniAppCatalogDto) {
    return this.hotel.createMiniAppCatalog(dto);
  }

  @Put('mini-app-catalogs/:id')
  @ApiOperation({ summary: 'Cập nhật mini app gốc cấp platform' })
  updateMiniAppCatalog(@Param('id') id: string, @Body() dto: MiniAppCatalogDto) {
    return this.hotel.updateMiniAppCatalog(id, dto);
  }

  @Delete('mini-app-catalogs/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xóa mini app gốc cấp platform' })
  deleteMiniAppCatalog(@Param('id') id: string) {
    return this.hotel.deleteMiniAppCatalog(id).then(() => ({ success: true }));
  }

  @Get('status-catalogs')
  @ApiOperation({ summary: 'Danh mục trạng thái gốc cấp platform' })
  listStatusCatalogs() {
    return this.hotel.listStatusCatalogs();
  }

  @Post('status-catalogs')
  @ApiOperation({ summary: 'Tạo trạng thái gốc cấp platform' })
  createStatusCatalog(@Body() dto: StatusCatalogDto) {
    return this.hotel.createStatusCatalog(dto);
  }

  @Put('status-catalogs/:id')
  @ApiOperation({ summary: 'Cập nhật trạng thái gốc cấp platform' })
  updateStatusCatalog(@Param('id') id: string, @Body() dto: StatusCatalogDto) {
    return this.hotel.updateStatusCatalog(id, dto);
  }

  @Delete('status-catalogs/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xóa trạng thái gốc cấp platform' })
  deleteStatusCatalog(@Param('id') id: string) {
    return this.hotel.deleteStatusCatalog(id).then(() => ({ success: true }));
  }
}
