import { Injectable } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { normalizeHotelBillingPolicy, SERVICE_MONEY_METHODS, ServicePaymentMethod } from '@app/billing';
import { HotelService } from '@app/hotel';
import {
  ApprovalLimit,
  LAUNDRY_CONDITION_TAGS,
  LAUNDRY_INCIDENT_TYPES,
  LAUNDRY_MAX_ORDER_LINES,
  LaundryCompensationMode,
  LaundryIncidentType,
  LaundryInspectionService,
  LaundryMedia,
  normalizeLaundrySettings,
} from '@app/laundry';
import { NotificationsService } from '../notifications/notifications.service';

class MediaDto {
  @IsString() @MaxLength(500) url: string;
  @IsOptional() @IsString() @MaxLength(300) publicId?: string;
  @IsOptional() @IsIn(['image', 'video']) type?: 'image' | 'video';
  @IsOptional() @IsString() @MaxLength(200) originalName?: string;
}

class ConditionDto {
  @IsOptional() @IsArray() @ArrayMaxSize(LAUNDRY_CONDITION_TAGS.length) @IsIn(LAUNDRY_CONDITION_TAGS as unknown as string[], { each: true }) tags?: string[];
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => MediaDto) photos?: MediaDto[];
}

class InspectionLineDto {
  @IsOptional() @IsUUID() lineId?: string;
  @IsOptional() @IsUUID() itemId?: string;
  @IsOptional() @IsUUID() priceId?: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(99) quantity: number;
  /** Dòng theo kg: số kg cân thật (đợt 2d). */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.1) @Max(100) weightKg?: number;
  @IsOptional() @ValidateNested() @Type(() => ConditionDto) condition?: ConditionDto;
}

/** Kết quả kiểm đồ: các dòng sửa/thêm, tình trạng từng món (đợt 2c). */
export class LaundryInspectionDto {
  @IsArray() @ArrayMaxSize(LAUNDRY_MAX_ORDER_LINES) @ValidateNested({ each: true }) @Type(() => InspectionLineDto) lines: InspectionLineDto[];
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class CreateLaundryIncidentDto {
  @IsOptional() @IsUUID() lineId?: string;
  @IsIn(LAUNDRY_INCIDENT_TYPES) type: LaundryIncidentType;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(99) affectedQuantity?: number;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => MediaDto) photos?: MediaDto[];
}

export class UpdateLaundryIncidentDto {
  @IsOptional() @IsIn(['open', 'investigating', 'dismissed']) status?: 'open' | 'investigating' | 'dismissed';
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => MediaDto) photos?: MediaDto[];
}

export class ResolveLaundryIncidentDto {
  @IsString() @MaxLength(1000) note: string;
  @IsOptional() @IsIn(['waive', 'payout']) compensationMode?: LaundryCompensationMode;
  @IsOptional() @Type(() => Number) @IsNumber() @IsPositive() compensationAmount?: number;
  @IsOptional() @IsIn(SERVICE_MONEY_METHODS) method?: ServicePaymentMethod;
}

/**
 * Điều phối kiểm đồ / sự cố cho admin và staff (đợt 2c): đọc cấu hình khách sạn, gọi service, gửi thông báo.
 */
@Injectable()
export class LaundryInspectionFacade {
  constructor(
    private readonly hotels: HotelService,
    private readonly inspection: LaundryInspectionService,
    private readonly notifications: NotificationsService,
  ) {}

  private async settings(hotelId: string) {
    const hotel = await this.hotels.findBySlug(hotelId);
    return {
      laundry: normalizeLaundrySettings(hotel.settings?.laundry),
      policy: normalizeHotelBillingPolicy(hotel.settings),
      timeZone: hotel.settings?.timezone || undefined,
    };
  }

  async inspect(hotelId: string, id: string, dto: LaundryInspectionDto, actorLabel: string, actor: any) {
    const { laundry, timeZone } = await this.settings(hotelId);
    const result = await this.inspection.inspectOrder(hotelId, id, {
      lines: dto.lines.map(line => ({ ...line, condition: line.condition ? { ...line.condition, photos: line.condition.photos as LaundryMedia[] } : undefined })),
      note: dto.note,
      actor: actorLabel,
      settings: laundry,
    });
    const changedPrice = Math.abs(result.total - result.previousTotal) > 0.005;
    const eventType = result.outcome === 'pending_guest'
      ? 'laundry_order.revision_pending'
      : changedPrice ? 'laundry_order.revised' : result.previousStatus !== result.order.status ? 'laundry_order.status_changed' : null;
    if (eventType) {
      this.notifications.notifyLaundryOrderEvent({ eventType, order: result.order, status: result.order.status, previousStatus: result.previousStatus, timeZone, actor }).catch(() => {});
    }
    return result;
  }

  async createIncident(hotelId: string, orderId: string, dto: CreateLaundryIncidentDto, actorLabel: string, actor: any) {
    const { incident, order } = await this.inspection.createIncident(hotelId, orderId, { ...dto, photos: dto.photos as LaundryMedia[], actor: actorLabel });
    this.notifications.notifyLaundryOrderEvent({ eventType: 'laundry_order.incident_reported', order, status: order.status, actor }).catch(() => {});
    return incident;
  }

  updateIncident(hotelId: string, id: string, dto: UpdateLaundryIncidentDto, actorLabel: string) {
    return this.inspection.updateIncident(hotelId, id, { ...dto, photos: dto.photos as LaundryMedia[] | undefined, actor: actorLabel });
  }

  async resolveIncident(hotelId: string, id: string, dto: ResolveLaundryIncidentDto, actorLabel: string, approvalLimitFor: (threshold: number) => ApprovalLimit) {
    const { laundry, policy } = await this.settings(hotelId);
    return this.inspection.resolveIncident(hotelId, id, {
      note: dto.note,
      actor: actorLabel,
      compensation: dto.compensationMode && dto.compensationAmount ? { mode: dto.compensationMode, amount: dto.compensationAmount, method: dto.method } : null,
      approvalLimit: approvalLimitFor(policy.refundApprovalThreshold),
      maxMultiple: laundry.compensation.maxMultiple,
    });
  }
}
