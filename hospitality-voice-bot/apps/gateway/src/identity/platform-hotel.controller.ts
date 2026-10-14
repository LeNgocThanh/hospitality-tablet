import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { HotelService } from '@app/hotel';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from './permission.guard';

class PlatformHotelDto {
  @IsString()
  slug: string;

  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;
}

class UpdatePlatformHotelDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  isActive?: boolean;
}

@ApiTags('Platform Hotels')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions('platform:manage')
@Controller('v1/platform/hotels')
export class PlatformHotelController {
  constructor(private readonly hotel: HotelService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách khách sạn cấp platform' })
  listHotels() {
    return this.hotel.findAll(true);
  }

  @Post()
  @ApiOperation({ summary: 'Tạo khách sạn cấp platform' })
  createHotel(@Body() dto: PlatformHotelDto) {
    return this.hotel.create(dto);
  }

  @Put(':slug')
  @ApiOperation({ summary: 'Cập nhật khách sạn cấp platform' })
  updateHotel(@Param('slug') slug: string, @Body() dto: UpdatePlatformHotelDto) {
    return this.hotel.update(slug, dto);
  }

  @Delete(':slug')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Soft delete khách sạn cấp platform' })
  deleteHotel(@Param('slug') slug: string) {
    return this.hotel.softDelete(slug).then(() => ({ success: true }));
  }
}
