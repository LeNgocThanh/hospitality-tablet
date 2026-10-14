import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StatusCatalog } from '@app/hotel';
import {
  TransportPartner,
  TransportPaymentMethod,
  TransportPaymentStatus,
  TransportRequest,
  TransportRequestEvent,
  TransportRequestStatus,
} from './entities/transport.entity';

const ENDED_TRANSPORT_STATUSES: TransportRequestStatus[] = ['completed', 'cancelled', 'no_show'];
const PRICE_LOCKED_STATUSES: TransportRequestStatus[] = ['guest_confirmed', 'partner_confirmed', 'scheduled', 'in_progress', 'completed', 'cancelled', 'no_show'];
const VALID_TRANSPORT_STATUSES: TransportRequestStatus[] = [
  'submitted',
  'checking',
  'quote_pending',
  'quoted',
  'quote_rejected',
  'guest_confirmed',
  'partner_confirmed',
  'scheduled',
  'in_progress',
  'completed',
  'cancelled',
  'no_show',
];

@Injectable()
export class TransportService {
  constructor(
    @InjectRepository(TransportPartner) private readonly partnerRepo: Repository<TransportPartner>,
    @InjectRepository(TransportRequest) private readonly requestRepo: Repository<TransportRequest>,
    @InjectRepository(TransportRequestEvent) private readonly eventRepo: Repository<TransportRequestEvent>,
    @InjectRepository(StatusCatalog) private readonly statusCatalogRepo: Repository<StatusCatalog>,
  ) {}

  listPartners(hotelId: string) {
    return this.partnerRepo.find({ where: { hotelId }, order: { enabled: 'DESC', createdAt: 'DESC' } });
  }

  savePartner(hotelId: string, data: Partial<TransportPartner>) {
    return this.partnerRepo.save(this.partnerRepo.create({
      ...data,
      hotelId,
      vehicleTags: Array.isArray(data.vehicleTags) ? data.vehicleTags : [],
    }));
  }

  async updatePartner(hotelId: string, id: string, data: Partial<TransportPartner>) {
    const partner = await this.partnerRepo.findOne({ where: { id, hotelId } });
    if (!partner) throw new NotFoundException('TRANSPORT_PARTNER_NOT_FOUND');
    return this.partnerRepo.save({
      ...partner,
      ...data,
      hotelId,
      vehicleTags: Array.isArray(data.vehicleTags) ? data.vehicleTags : partner.vehicleTags,
    });
  }

  async deletePartner(hotelId: string, id: string) {
    const partner = await this.partnerRepo.findOne({ where: { id, hotelId } });
    if (!partner) throw new NotFoundException('TRANSPORT_PARTNER_NOT_FOUND');
    const used = await this.requestRepo.count({ where: { hotelId, partnerId: id } });
    if (used > 0) {
      await this.partnerRepo.save({ ...partner, enabled: false, metadata: { ...(partner.metadata ?? {}), archivedAt: new Date().toISOString() } });
      return { success: true, archived: true };
    }
    await this.partnerRepo.delete({ id, hotelId });
    return { success: true };
  }

  async getCatalog(hotelId: string) {
    const partners = await this.partnerRepo.find({ where: { hotelId, enabled: true }, order: { createdAt: 'DESC' } });
    return { partners };
  }

  async createRequest(hotelId: string, data: Partial<TransportRequest>) {
    const request = await this.requestRepo.save(this.requestRepo.create({
      ...data,
      hotelId,
      requestCode: data.requestCode ?? `TR-${Date.now().toString(36).toUpperCase()}`,
      status: data.status ?? 'submitted',
      passengerCount: Math.max(1, Number(data.passengerCount ?? 1)),
      luggageCount: Math.max(0, Number(data.luggageCount ?? 0)),
      currency: data.currency ?? 'VND',
      paymentStatus: data.paymentStatus ?? 'unpaid',
      metadata: {
        ...(data.metadata ?? {}),
        sourceType: 'guest_request',
      },
    }));
    await this.eventRepo.save(this.eventRepo.create({
      hotelId,
      requestId: request.id,
      fromStatus: 'none',
      toStatus: request.status,
      actor: data.metadata?.actor,
      note: data.note,
      payload: { requestType: request.requestType, pickupTime: request.pickupTime },
    }));
    return this.getRequest(hotelId, request.id);
  }

  async getRequest(hotelId: string, id: string) {
    const request = await this.requestRepo.findOne({ where: { id, hotelId } });
    if (!request) throw new NotFoundException('TRANSPORT_REQUEST_NOT_FOUND');
    const events = await this.eventRepo.find({ where: { hotelId, requestId: id }, order: { createdAt: 'DESC' } });
    return { ...request, events };
  }

  async getGuestRequest(hotelId: string, id: string, context: { apiKeyId?: string; sessionId?: string }) {
    const request = await this.getRequest(hotelId, id);
    const metadata = request.metadata ?? {};
    if (metadata.sourceApiKeyId && context.apiKeyId && metadata.sourceApiKeyId === context.apiKeyId) return request;
    if (metadata.sessionId && context.sessionId && metadata.sessionId === context.sessionId) return request;
    throw new NotFoundException('TRANSPORT_REQUEST_NOT_FOUND');
  }

  async listRecentRequestsForSource(hotelId: string, query: { sourceApiKeyId?: string; sessionId?: string; endedSinceDays?: number } = {}) {
    const endedSince = new Date(Date.now() - Math.max(1, Number(query.endedSinceDays ?? 2)) * 24 * 60 * 60 * 1000);
    const qb = this.requestRepo.createQueryBuilder('request').where('request.hotelId = :hotelId', { hotelId });
    if (query.sourceApiKeyId || query.sessionId) {
      qb.andWhere(`((request.metadata ->> 'sourceApiKeyId') = :sourceApiKeyId OR (request.metadata ->> 'sessionId') = :sessionId)`, {
        sourceApiKeyId: query.sourceApiKeyId ?? '',
        sessionId: query.sessionId ?? '',
      });
    }
    qb.andWhere('(request.status NOT IN (:...endedStatuses) OR request.updatedAt >= :endedSince)', {
      endedStatuses: ['completed', 'cancelled', 'no_show'],
      endedSince,
    });
    return qb.orderBy('request.updatedAt', 'DESC').limit(80).getMany();
  }

  async listStaffRequestsInbox(hotelId: string, query: { statusGroup?: 'active' | 'ended' | 'all'; limit?: number } = {}) {
    const statusGroup = query.statusGroup ?? 'active';
    const qb = this.requestRepo.createQueryBuilder('request')
      .where('request.hotelId = :hotelId', { hotelId });
    if (statusGroup === 'active') {
      qb.andWhere('request.status NOT IN (:...endedStatuses)', { endedStatuses: ENDED_TRANSPORT_STATUSES });
    } else if (statusGroup === 'ended') {
      qb.andWhere('request.status IN (:...endedStatuses)', { endedStatuses: ENDED_TRANSPORT_STATUSES });
    }
    const rows = await qb.orderBy('request.createdAt', 'DESC').limit(Math.max(1, Number(query.limit ?? 50))).getMany();
    return rows.map(request => ({
      ...request,
      statusGroup: ENDED_TRANSPORT_STATUSES.includes(request.status) ? 'ended' : 'active',
    }));
  }


  listRequests(hotelId: string, query: { status?: TransportRequestStatus; from?: string; to?: string } = {}) {
    const qb = this.requestRepo.createQueryBuilder('request').where('request.hotelId = :hotelId', { hotelId });
    if (query.status) qb.andWhere('request.status = :status', { status: query.status });
    if (query.from) qb.andWhere('request.createdAt >= :from', { from: new Date(query.from) });
    if (query.to) qb.andWhere('request.createdAt <= :to', { to: new Date(query.to) });
    return qb.orderBy('request.createdAt', 'DESC').getMany();
  }

  async updateRequestStatus(hotelId: string, id: string, status: TransportRequestStatus, note?: string, actor?: string, metadataPatch?: Record<string, any>) {
    const request = await this.requestRepo.findOne({ where: { id, hotelId } });
    if (!request) throw new NotFoundException('TRANSPORT_REQUEST_NOT_FOUND');
    await this.assertStatusTransition(request.status, status);
    const previous = request.status;
    request.status = status;
    request.metadata = {
      ...(request.metadata ?? {}),
      ...(metadataPatch ?? {}),
      lastStatusNote: note,
      lastStatusActor: actor,
      lastStatusAt: new Date().toISOString(),
    };
    const saved = await this.requestRepo.save(request);
    await this.eventRepo.save(this.eventRepo.create({ hotelId, requestId: id, fromStatus: previous, toStatus: status, actor, note }));
    return this.getRequest(hotelId, saved.id);
  }

  async updateRequest(hotelId: string, id: string, data: Partial<TransportRequest>, actor?: string) {
    const request = await this.requestRepo.findOne({ where: { id, hotelId } });
    if (!request) throw new NotFoundException('TRANSPORT_REQUEST_NOT_FOUND');
    const partnerPriceChanged = data.partnerPrice !== undefined && Number(data.partnerPrice ?? 0) !== Number(request.partnerPrice ?? 0);
    const guestPriceChanged = data.guestPrice !== undefined && Number(data.guestPrice ?? 0) !== Number(request.guestPrice ?? 0);
    if (PRICE_LOCKED_STATUSES.includes(request.status) && (partnerPriceChanged || guestPriceChanged)) {
      throw new BadRequestException('TRANSPORT_PRICE_LOCKED_AFTER_GUEST_CONFIRMATION');
    }
    const partner = data.partnerId ? await this.partnerRepo.findOne({ where: { id: data.partnerId, hotelId } }) : null;
    const saved = await this.requestRepo.save({
      ...request,
      ...data,
      hotelId,
      partnerName: partner?.name ?? data.partnerName ?? request.partnerName,
      passengerCount: data.passengerCount !== undefined ? Math.max(1, Number(data.passengerCount)) : request.passengerCount,
      luggageCount: data.luggageCount !== undefined ? Math.max(0, Number(data.luggageCount)) : request.luggageCount,
    });
    await this.eventRepo.save(this.eventRepo.create({
      hotelId,
      requestId: id,
      fromStatus: request.status,
      toStatus: saved.status,
      actor,
      note: data.internalNote || data.note,
      payload: { action: 'updated' },
    }));
    return this.getRequest(hotelId, saved.id);
  }

  async updatePaymentStatus(
    hotelId: string,
    id: string,
    paymentStatus: TransportPaymentStatus,
    data: { method?: TransportPaymentMethod; reference?: string; note?: string } = {},
    actor?: string,
  ) {
    const request = await this.requestRepo.findOne({ where: { id, hotelId } });
    if (!request) throw new NotFoundException('TRANSPORT_REQUEST_NOT_FOUND');
    const previous = request.paymentStatus ?? 'unpaid';
    request.paymentStatus = paymentStatus;
    request.paymentMethod = data.method ?? request.paymentMethod;
    request.paymentReference = data.reference ?? request.paymentReference;
    request.paidAt = paymentStatus === 'paid' ? new Date() : request.paidAt;
    request.metadata = {
      ...(request.metadata ?? {}),
      lastPaymentStatus: paymentStatus,
      lastPaymentStatusAt: new Date().toISOString(),
      lastPaymentStatusActor: actor,
      lastPaymentStatusNote: data.note,
    };
    const saved = await this.requestRepo.save(request);
    await this.eventRepo.save(this.eventRepo.create({
      hotelId,
      requestId: id,
      fromStatus: `payment.${previous}`,
      toStatus: `payment.${paymentStatus}`,
      actor,
      note: data.note,
      payload: { paymentMethod: data.method, paymentReference: data.reference },
    }));
    return this.getRequest(hotelId, saved.id);
  }

  async cancelGuestRequest(hotelId: string, id: string, context: { apiKeyId?: string; sessionId?: string; reason?: string }) {
    const request = await this.getGuestRequest(hotelId, id, context);
    if (!['submitted', 'checking', 'quote_pending', 'quoted', 'quote_rejected'].includes(request.status)) throw new BadRequestException('TRANSPORT_REQUEST_CANNOT_CANCEL');
    return this.updateRequestStatus(hotelId, id, 'cancelled', context.reason, 'guest');
  }

  async getReport(hotelId: string, from?: string, to?: string) {
    const requests = await this.listRequests(hotelId, { from, to });
    const byStatus = requests.reduce<Record<string, number>>((acc, request) => {
      acc[request.status] = (acc[request.status] ?? 0) + 1;
      return acc;
    }, {});
    const byType = requests.reduce<Record<string, number>>((acc, request) => {
      acc[request.requestType] = (acc[request.requestType] ?? 0) + 1;
      return acc;
    }, {});
    return {
      totalRequests: requests.length,
      completedRequests: requests.filter(request => request.status === 'completed').length,
      cancelledRequests: requests.filter(request => request.status === 'cancelled').length,
      quotedAmount: requests.reduce((sum, request) => sum + Number(request.guestPrice ?? 0), 0),
      paidAmount: requests.filter(request => request.paymentStatus === 'paid').reduce((sum, request) => sum + Number(request.guestPrice ?? 0), 0),
      byStatus,
      byType,
    };
  }

  private async assertStatusTransition(current: TransportRequestStatus, next: TransportRequestStatus) {
    if (current === next) return;
    if (ENDED_TRANSPORT_STATUSES.includes(current)) throw new BadRequestException('TRANSPORT_REQUEST_ALREADY_ENDED');
    const statuses = await this.statusCatalogRepo.find({ where: { domain: 'transport_request' }, order: { priority: 'ASC' } });
    const currentRow = statuses.find(item => item.value === current);
    const nextRow = statuses.find(item => item.value === next);
    if (!nextRow && !VALID_TRANSPORT_STATUSES.includes(next)) throw new BadRequestException('INVALID_TRANSPORT_STATUS');
    if (!currentRow || !nextRow) return;
    const allowedTo = Array.isArray(currentRow.metadata?.allowedTo) ? currentRow.metadata.allowedTo : [];
    if (allowedTo.length && !allowedTo.includes(next)) {
      throw new BadRequestException(`INVALID_TRANSPORT_TRANSITION:${current}->${next}`);
    }
    if (!allowedTo.length && Number(nextRow.priority ?? 0) <= Number(currentRow.priority ?? 0) && !nextRow.terminal) {
      throw new BadRequestException(`INVALID_TRANSPORT_TRANSITION:${current}->${next}`);
    }
  }
}
