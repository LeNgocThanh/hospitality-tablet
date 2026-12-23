import { BadRequestException, Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { BILLING_PERMISSIONS, OpenRoomCharge, SERVICE_MONEY_METHODS, ServiceLedgerService, ServicePaymentMethod } from '@app/billing';
import { LaundryService } from '@app/laundry';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { buildAuditActorLabel } from './audit-actor';

class SettleRoomChargesDto {
  @IsString() @IsIn(SERVICE_MONEY_METHODS) method: ServicePaymentMethod;
  @IsOptional() @IsString() @MaxLength(120) reference?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export type RoomChargeGroup = { roomNumber: string; currency: string; total: number; items: OpenRoomCharge[] };

/** Gộp khoản ghi phòng còn mở theo phòng. */
export function groupRoomCharges(rows: OpenRoomCharge[]): RoomChargeGroup[] {
  const groups = new Map<string, RoomChargeGroup>();
  for (const row of rows) {
    const key = row.roomNumber ?? '';
    const group = groups.get(key) ?? { roomNumber: key, currency: row.currency, total: 0, items: [] };
    group.total = Math.round((group.total + row.amount) * 100) / 100;
    group.items.push(row);
    groups.set(key, group);
  }
  return Array.from(groups.values());
}

/**
 * Khoản ghi vào phòng còn chờ thu (đợt 2b, Q35). Lễ tân thu một lần lúc khách checkout.
 * Lượt lưu trú/folio để dành cho PMS: hiện gom theo số phòng.
 */
@ApiTags('Room Charges Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(BILLING_PERMISSIONS.read)
@Controller('v1/admin/hotels/:slug/room-charges')
export class RoomChargesAdminController {
  constructor(
    private readonly ledger: ServiceLedgerService,
    private readonly laundry: LaundryService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Khoản ghi phòng còn mở, gộp theo phòng' })
  async list(@Param('slug') slug: string, @Query('roomNumber') roomNumber?: string) {
    const rows = await this.ledger.listOpenRoomCharges(slug, { roomNumber: roomNumber?.trim() || undefined });
    return groupRoomCharges(rows);
  }

  @Post(':roomNumber/settle')
  @RequirePermissions(BILLING_PERMISSIONS.read, BILLING_PERMISSIONS.settleRoomCharge)
  @ApiOperation({ summary: 'Thu toàn bộ khoản ghi phòng còn mở của một phòng' })
  async settle(@Param('slug') slug: string, @Param('roomNumber') roomNumber: string, @Body() dto: SettleRoomChargesDto, @Request() req: any) {
    const rows = await this.ledger.listOpenRoomCharges(slug, { roomNumber });
    if (!rows.length) throw new BadRequestException('NO_OPEN_ROOM_CHARGE');
    const actor = buildAuditActorLabel(req.user);
    const results: Array<{ targetType: string; targetId: string; targetCode?: string; settled: number }> = [];
    for (const row of rows) {
      if (row.targetType !== 'laundry_order') throw new BadRequestException('ROOM_CHARGE_TARGET_UNSUPPORTED');
      const result = await this.laundry.settleRoomCharge(slug, row.targetId, { method: dto.method, reference: dto.reference, note: dto.note, actor });
      results.push({ targetType: row.targetType, targetId: row.targetId, targetCode: row.targetCode, settled: result.settled });
    }
    return { roomNumber, settled: Math.round(results.reduce((sum, item) => sum + item.settled, 0) * 100) / 100, items: results };
  }
}
