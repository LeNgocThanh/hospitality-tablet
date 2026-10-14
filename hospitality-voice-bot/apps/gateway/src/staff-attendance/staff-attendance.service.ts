import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { Hotel, HotelService } from '@app/hotel';
import { StaffAvailabilityService } from '../staff-availability/staff-availability.service';
import { StaffAttendanceRecord, StaffAttendanceType } from './entities/staff-attendance-record.entity';

export type AttendanceSettings = {
  enabled: boolean;
  latitude?: number;
  longitude?: number;
  allowedRadiusMeters: number;
  maxAccuracyMeters: number;
  requireCheckInPhoto: boolean;
  requireCheckOutPhoto: boolean;
  timezone: string;
};

@Injectable()
export class StaffAttendanceService {
  constructor(
    @InjectRepository(StaffAttendanceRecord) private readonly records: Repository<StaffAttendanceRecord>,
    private readonly hotels: HotelService,
    private readonly availability: StaffAvailabilityService,
  ) {}

  async getSettings(hotelId: string): Promise<AttendanceSettings> {
    const hotel = await this.hotels.findBySlug(hotelId);
    return this.normalizeSettings(hotel);
  }

  async today(input: { hotelId: string; userId: string; departmentKey?: string }) {
    const settings = await this.getSettings(input.hotelId);
    const [from, to] = this.dayRange(settings.timezone);
    const rows = await this.records.find({
      where: {
        hotelId: input.hotelId,
        userId: input.userId,
        departmentKey: input.departmentKey || 'all',
        createdAt: Between(from, to),
      },
      order: { createdAt: 'DESC' },
    });
    return {
      settings,
      records: rows,
      lastCheckIn: rows.find(row => row.type === 'check_in') ?? null,
      lastCheckOut: rows.find(row => row.type === 'check_out') ?? null,
    };
  }

  async history(input: { hotelId: string; userId: string; departmentKey?: string; limit?: number; days?: number }) {
    const settings = await this.getSettings(input.hotelId);
    const limit = Math.min(100, Math.max(1, Number(input.limit ?? 30)));
    const days = Math.min(90, Math.max(1, Number(input.days ?? 14)));
    const from = new Date();
    from.setDate(from.getDate() - days);
    const where: any = {
      hotelId: input.hotelId,
      userId: input.userId,
      createdAt: Between(from, new Date()),
    };
    if (input.departmentKey && input.departmentKey !== 'all') where.departmentKey = input.departmentKey;
    const rows = await this.records.find({
      where,
      order: { createdAt: 'DESC' },
      take: limit,
    });
    return { settings, items: rows, limit, days };
  }

  async check(input: {
    hotelId: string;
    userId: string;
    departmentKey?: string;
    type: StaffAttendanceType;
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number;
    photo?: Record<string, any>;
    note?: string;
    actor: Record<string, any>;
  }) {
    const settings = await this.getSettings(input.hotelId);
    if (!settings.enabled) throw new BadRequestException('Attendance is disabled for this hotel');
    if (!Number.isFinite(input.latitude) || !Number.isFinite(input.longitude)) {
      throw new BadRequestException('latitude and longitude are required');
    }
    if (!Number.isFinite(settings.latitude) || !Number.isFinite(settings.longitude)) {
      throw new BadRequestException('Hotel attendance location is not configured');
    }
    const requiresPhoto = input.type === 'check_in' ? settings.requireCheckInPhoto : settings.requireCheckOutPhoto;
    if (requiresPhoto && !input.photo?.url) throw new BadRequestException('Attendance photo is required');

    const distanceMeters = this.distanceMeters(
      Number(input.latitude),
      Number(input.longitude),
      Number(settings.latitude),
      Number(settings.longitude),
    );
    const accuracyMeters = Number(input.accuracyMeters ?? 0);
    if (accuracyMeters > settings.maxAccuracyMeters) {
      throw new BadRequestException(`GPS accuracy is too low: ${Math.round(accuracyMeters)}m`);
    }
    if (distanceMeters > settings.allowedRadiusMeters) {
      throw new BadRequestException(`Too far from hotel: ${Math.round(distanceMeters)}m`);
    }

    const record = await this.records.save(this.records.create({
      hotelId: input.hotelId,
      userId: input.userId,
      departmentKey: input.departmentKey || 'all',
      type: input.type,
      status: 'valid',
      latitude: Number(input.latitude),
      longitude: Number(input.longitude),
      accuracyMeters,
      distanceMeters,
      photoUrl: input.photo?.url,
      photoPublicId: input.photo?.publicId,
      source: 'mobile',
      note: input.note?.trim() || undefined,
      actor: input.actor,
      metadata: {
        settingsSnapshot: settings,
        photo: input.photo ?? null,
      },
    }));

    await this.availability.updateStatus({
      hotelId: input.hotelId,
      userId: input.userId,
      departmentKey: input.departmentKey || 'all',
      status: input.type === 'check_in' ? 'available' : 'offwork',
      reason: input.note || (input.type === 'check_out' ? 'Check-out từ Staff Mobile' : undefined),
      metadata: { attendanceRecordId: record.id, attendanceType: input.type },
      requireApprovalForOffwork: input.type === 'check_out',
    }, input.actor);

    return { record, settings };
  }

  private normalizeSettings(hotel: Hotel | null): AttendanceSettings {
    const settings = hotel?.settings?.attendance ?? {};
    return {
      enabled: settings.enabled ?? false,
      latitude: Number(settings.latitude ?? hotel?.settings?.latitude),
      longitude: Number(settings.longitude ?? hotel?.settings?.longitude),
      allowedRadiusMeters: Math.max(10, Number(settings.allowedRadiusMeters ?? 100)),
      maxAccuracyMeters: Math.max(10, Number(settings.maxAccuracyMeters ?? 100)),
      requireCheckInPhoto: !!settings.requireCheckInPhoto,
      requireCheckOutPhoto: !!settings.requireCheckOutPhoto,
      timezone: settings.timezone ?? hotel?.settings?.timezone ?? 'Asia/Ho_Chi_Minh',
    };
  }

  private distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
    const radius = 6371000;
    const dLat = this.toRad(lat2 - lat1);
    const dLon = this.toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRad(lat1)) * Math.cos(this.toRad(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return radius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  private toRad(value: number) {
    return value * Math.PI / 180;
  }

  private dayRange(timezone: string): [Date, Date] {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const year = parts.find(part => part.type === 'year')?.value;
    const month = parts.find(part => part.type === 'month')?.value;
    const day = parts.find(part => part.type === 'day')?.value;
    const from = new Date(`${year}-${month}-${day}T00:00:00.000`);
    const to = new Date(`${year}-${month}-${day}T23:59:59.999`);
    return [from, to];
  }
}
