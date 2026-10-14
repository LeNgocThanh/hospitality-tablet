import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import {
  TransportPaymentMethod,
  TransportPaymentStatus,
  TransportRequestStatus,
  TransportRequestType,
  TransportService,
} from '@app/transport';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { buildAuditActorLabel } from './audit-actor';

class TransportPartnerDto {
  @IsString() name: string;
  @IsOptional() @IsString() contactName?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() zalo?: string;
  @IsOptional() @IsString() whatsapp?: string;
  @IsOptional() vehicleTags?: string[];
  @IsOptional() @IsString() note?: string;
  @IsOptional() enabled?: boolean;
  @IsOptional() metadata?: Record<string, any>;
}

class UpdateTransportRequestDto {
  @IsOptional()
  @IsIn(['airport_pickup', 'airport_dropoff', 'point_transfer', 'hourly_rental', 'daily_rental', 'custom'])
  requestType?: TransportRequestType;
  @IsOptional() @IsString() guestName?: string;
  @IsOptional() @IsString() guestPhone?: string;
  @IsOptional() @IsString() contactMethod?: string;
  @IsOptional() @IsString() roomNumber?: string;
  @IsOptional() @IsString() pickupLocation?: string;
  @IsOptional() @IsString() dropoffLocation?: string;
  @IsOptional() @IsString() pickupTime?: string;
  @IsOptional() @IsString() flightNumber?: string;
  @IsOptional() @IsString() flightTime?: string;
  @IsOptional() passengerCount?: number;
  @IsOptional() luggageCount?: number;
  @IsOptional() @IsString() vehiclePreference?: string;
  @IsOptional() @IsString() durationText?: string;
  @IsOptional() @IsString() partnerId?: string;
  @IsOptional() @IsString() partnerName?: string;
  @IsOptional() @IsString() driverName?: string;
  @IsOptional() @IsString() driverPhone?: string;
  @IsOptional() @IsString() vehiclePlate?: string;
  @IsOptional() partnerPrice?: string | number;
  @IsOptional() guestPrice?: string | number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() internalNote?: string;
  @IsOptional() metadata?: Record<string, any>;
}

class UpdateTransportStatusDto {
  @IsString()
  @IsIn(['submitted', 'checking', 'quote_pending', 'quoted', 'quote_rejected', 'guest_confirmed', 'partner_confirmed', 'scheduled', 'in_progress', 'completed', 'cancelled', 'no_show'])
  status: TransportRequestStatus;
  @IsOptional() @IsString() note?: string;
}

class UpdateTransportPaymentDto {
  @IsString()
  @IsIn(['unpaid', 'paid', 'refunded', 'voided'])
  paymentStatus: TransportPaymentStatus;
  @IsOptional()
  @IsIn(['cash', 'bank_transfer', 'card', 'qr', 'room_charge', 'other'])
  method?: TransportPaymentMethod;
  @IsOptional() @IsString() reference?: string;
  @IsOptional() @IsString() note?: string;
}

@ApiTags('Transport Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions('miniapp:transport:read')
@Controller('v1/admin/hotels/:slug/transport')
export class TransportAdminController {
  constructor(private readonly transport: TransportService) {}

  @Get('partners')
  @ApiOperation({ summary: 'Danh sách đối tác nhà xe' })
  listPartners(@Param('slug') slug: string) {
    return this.transport.listPartners(slug);
  }

  @Post('partners')
  @RequirePermissions('miniapp:transport:manage')
  createPartner(@Param('slug') slug: string, @Body() dto: TransportPartnerDto) {
    return this.transport.savePartner(slug, dto);
  }

  @Put('partners/:id')
  @RequirePermissions('miniapp:transport:manage')
  updatePartner(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: TransportPartnerDto) {
    return this.transport.updatePartner(slug, id, dto);
  }

  @Delete('partners/:id')
  @RequirePermissions('miniapp:transport:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  deletePartner(@Param('slug') slug: string, @Param('id') id: string) {
    return this.transport.deletePartner(slug, id);
  }

  @Get('requests')
  @ApiOperation({ summary: 'Danh sách yêu cầu đặt xe' })
  listRequests(@Param('slug') slug: string, @Query('status') status?: TransportRequestStatus, @Query('from') from?: string, @Query('to') to?: string) {
    return this.transport.listRequests(slug, { status, from, to });
  }

  @Get('reports/summary')
  @ApiOperation({ summary: 'Báo cáo tổng hợp transport' })
  getReport(@Param('slug') slug: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.transport.getReport(slug, from, to);
  }

  @Get('requests/:id')
  @ApiOperation({ summary: 'Chi tiết yêu cầu đặt xe' })
  getRequest(@Param('slug') slug: string, @Param('id') id: string) {
    return this.transport.getRequest(slug, id);
  }

  @Patch('requests/:id')
  @RequirePermissions('miniapp:transport:manage')
  @ApiOperation({ summary: 'Cập nhật thông tin đặt xe/báo giá/đối tác' })
  updateRequest(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateTransportRequestDto, @Request() req: any) {
    return this.transport.updateRequest(slug, id, this.moneyPayload(dto), buildAuditActorLabel(req.user));
  }

  @Patch('requests/:id/status')
  @RequirePermissions('miniapp:transport:status:update')
  @ApiOperation({ summary: 'Cập nhật trạng thái yêu cầu đặt xe' })
  updateStatus(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateTransportStatusDto, @Request() req: any) {
    return this.transport.updateRequestStatus(slug, id, dto.status, dto.note, buildAuditActorLabel(req.user));
  }

  @Patch('requests/:id/payment-status')
  @RequirePermissions('miniapp:transport:payment:update')
  @ApiOperation({ summary: 'Cập nhật thanh toán transport' })
  updatePayment(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateTransportPaymentDto, @Request() req: any) {
    return this.transport.updatePaymentStatus(slug, id, dto.paymentStatus, {
      method: dto.method,
      reference: dto.reference,
      note: dto.note,
    }, buildAuditActorLabel(req.user));
  }

  private moneyPayload(dto: UpdateTransportRequestDto) {
    return {
      ...dto,
      partnerPrice: dto.partnerPrice !== undefined ? String(dto.partnerPrice) : undefined,
      guestPrice: dto.guestPrice !== undefined ? String(dto.guestPrice) : undefined,
    };
  }
}
