import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { GuestScope, GuestScopeGuard } from '../auth/guest-scope.guard';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { TransportRequestType, TransportService } from '@app/transport';

class CreateTransportRequestDto {
  @IsOptional() @IsString() requestType?: TransportRequestType;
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
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() sessionId?: string;
  @IsOptional() metadata?: Record<string, any>;
}

@ApiTags('Transport')
@UseGuards(GuestScopeGuard)
@Controller('v1/transport')
export class TransportController {
  constructor(private readonly transport: TransportService) {}

  @GuestScope('miniapp:transport:read')
  @Get('catalog')
  @ApiOperation({ summary: 'Danh mục đối tác xe cho khách theo API key' })
  getCatalog(@Request() req: any) {
    return this.transport.getCatalog(req.user.hotelId);
  }

  @GuestScope('miniapp:transport:read')
  @Get('requests/:id')
  @ApiOperation({ summary: 'Khách xem trạng thái yêu cầu đặt xe' })
  getRequest(@Param('id') id: string, @Query('sessionId') sessionId: string | undefined, @Request() req: any) {
    return this.transport.getGuestRequest(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId,
    });
  }

  @GuestScope('miniapp:transport:create')
  @Patch('requests/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Khách hủy yêu cầu đặt xe khi còn giai đoạn sớm' })
  cancelRequest(@Param('id') id: string, @Body() body: { sessionId?: string; reason?: string }, @Request() req: any) {
    return this.transport.cancelGuestRequest(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId: body.sessionId,
      reason: body.reason,
    });
  }

  @GuestScope('miniapp:transport:create')
  @Post('requests')
  @ApiOperation({ summary: 'Khách tạo yêu cầu đặt xe/đưa đón' })
  createRequest(@Body() dto: CreateTransportRequestDto, @Request() req: any) {
    const context = req.user?.context ?? {};
    return this.transport.createRequest(req.user.hotelId, {
      ...dto,
      roomNumber: dto.roomNumber || context.roomNumber,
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
  }
}
