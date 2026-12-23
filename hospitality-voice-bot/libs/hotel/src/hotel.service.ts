import { Injectable, NotFoundException, ConflictException, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Brackets, In, Repository } from 'typeorm';
import * as crypto from 'crypto';
import { Hotel } from './entities/hotel.entity';
import { ApiKey, ApiKeyType } from './entities/api-key.entity';
import { LiveApiRuleEntity } from './entities/live-api-rule.entity';
import { ServiceRegistry } from './entities/service-registry.entity';
import { ServiceCatalog } from './entities/service-catalog.entity';
import { StatusCatalog } from './entities/status-catalog.entity';
import { DepartmentCatalog } from './entities/department-catalog.entity';
import { MiniAppCatalog } from './entities/mini-app-catalog.entity';
import { HotelDepartment } from './entities/hotel-department.entity';
import { ServiceSubmission, ServiceSubmissionStatus } from './entities/service-submission.entity';
import { ServiceSubmissionEvent } from './entities/service-submission-event.entity';

type LocalizedText = string | Record<string, string>;
type ServiceAuditFilter = {
  hotelSlug?: string;
  serviceId?: string;
  status?: ServiceSubmissionStatus;
  eventType?: string;
  source?: string;
  search?: string;
  from?: Date;
  to?: Date;
  page?: number;
  limit?: number;
};

type ServiceOperationsReportFilter = {
  hotelSlug?: string;
  from?: Date;
  to?: Date;
  groupBy?: 'day' | 'month' | 'quarter';
  departmentKey?: string;
  userId?: string;
  serviceId?: string;
};

type ApiKeyContext = {
  locationType?: 'room' | 'table' | 'lobby' | 'public';
  roomNumber?: string;
  tableCode?: string;
  displayLabel?: string;
};

type StaffServiceInboxFilter = {
  department?: string;
  statusGroup?: 'active' | 'ended' | 'all';
  limit?: number;
};

type ServiceHandoverTarget = 'next_shift' | 'department_pool' | 'general_pool';

@Injectable()
export class HotelService {
  private readonly logger = new Logger(HotelService.name);

  constructor(
    @InjectRepository(Hotel)  private readonly hotelRepo:  Repository<Hotel>,
    @InjectRepository(ApiKey) private readonly apiKeyRepo: Repository<ApiKey>,
    @InjectRepository(LiveApiRuleEntity) private readonly liveApiRepo: Repository<LiveApiRuleEntity>,
    @InjectRepository(ServiceRegistry) private readonly serviceRegistryRepo: Repository<ServiceRegistry>,
    @InjectRepository(ServiceCatalog) private readonly serviceCatalogRepo: Repository<ServiceCatalog>,
    @InjectRepository(StatusCatalog) private readonly statusCatalogRepo: Repository<StatusCatalog>,
    @InjectRepository(DepartmentCatalog) private readonly departmentCatalogRepo: Repository<DepartmentCatalog>,
    @InjectRepository(MiniAppCatalog) private readonly miniAppCatalogRepo: Repository<MiniAppCatalog>,
    @InjectRepository(HotelDepartment) private readonly hotelDepartmentRepo: Repository<HotelDepartment>,
    @InjectRepository(ServiceSubmission) private readonly serviceSubmissionRepo: Repository<ServiceSubmission>,
    @InjectRepository(ServiceSubmissionEvent) private readonly serviceSubmissionEventRepo: Repository<ServiceSubmissionEvent>,
  ) {}  // Hotels

  async findAll(includeInactive = false): Promise<Hotel[]> {
    return this.hotelRepo.find({
      where: includeInactive ? {} : { isActive: true },
      order: { name: 'ASC' },
    });
  }

  async findBySlug(slug: string): Promise<Hotel> {
    const hotel = await this.hotelRepo.findOne({ where: { slug } });
    if (!hotel) throw new NotFoundException(`Hotel '${slug}' not found`);
    return hotel;
  }

  async create(data: Partial<Hotel>): Promise<Hotel> {
    const exists = await this.hotelRepo.findOne({ where: { slug: data.slug } });
    if (exists) throw new ConflictException(`Hotel slug '${data.slug}' already exists`);
    const hotel = this.hotelRepo.create(data);
    return this.hotelRepo.save(hotel);
  }

  async update(slug: string, data: Partial<Hotel>): Promise<Hotel> {
    const hotel = await this.findBySlug(slug);
    Object.assign(hotel, data);
    return this.hotelRepo.save(hotel);
  }

  async softDelete(slug: string): Promise<void> {
    await this.hotelRepo.update({ slug }, { isActive: false });
  }

  async updateSettings(slug: string, settings: Record<string, any>): Promise<Hotel> {
    const hotel = await this.findBySlug(slug);
    hotel.settings = this.mergeSettings(hotel.settings ?? {}, settings ?? {});
    return this.hotelRepo.save(hotel);
  }

  async listLiveApis(hotelSlug: string): Promise<LiveApiRuleEntity[]> {
    const hotel = await this.findBySlug(hotelSlug);
    return this.liveApiRepo.find({ where: { hotelId: hotel.slug }, order: { priority: 'ASC', createdAt: 'ASC' } });
  }

  async replaceLiveApis(hotelSlug: string, rules: Partial<LiveApiRuleEntity>[]): Promise<LiveApiRuleEntity[]> {
    const hotel = await this.findBySlug(hotelSlug);
    await this.liveApiRepo.delete({ hotelId: hotel.slug });
    const entities = rules.map((rule, index) => this.liveApiRepo.create({
      hotelId: hotel.slug,
      name: rule.name ?? `Live API ${index + 1}`,
      kind: rule.kind ?? 'custom',
      enabled: rule.enabled ?? true,
      priority: rule.priority ?? index + 1,
      source: rule.source ?? 'fixed',
      provider: rule.provider,
      config: rule.config ?? {},
      fallbackTo: rule.fallbackTo ?? [],
      defaultValue: rule.defaultValue,
      noDataMessage: rule.noDataMessage,
    }));
    return this.liveApiRepo.save(entities);
  }

  async listServices(hotelSlug: string): Promise<ServiceRegistry[]> {
    const hotel = await this.findBySlug(hotelSlug);
    return this.serviceRegistryRepo.find({
      where: { hotelId: hotel.slug },
      order: { priority: 'DESC', createdAt: 'ASC' },
    });
  }

  async getService(hotelSlug: string, serviceId: string): Promise<ServiceRegistry> {
    const hotel = await this.findBySlug(hotelSlug);
    const service = await this.serviceRegistryRepo.findOne({ where: { id: serviceId, hotelId: hotel.slug } });
    if (!service) throw new NotFoundException(`Service '${serviceId}' not found`);
    return service;
  }

  async createService(hotelSlug: string, data: Partial<ServiceRegistry>): Promise<ServiceRegistry> {
    const hotel = await this.findBySlug(hotelSlug);
    const catalog = data.catalogKey
      ? await this.serviceCatalogRepo.findOne({ where: { serviceKey: data.catalogKey, enabled: true } })
      : null;
    if (data.catalogKey && !catalog) throw new NotFoundException(`Service catalog '${data.catalogKey}' not found`);
    const source = catalog
      ? {
        serviceKey: catalog.serviceKey,
        catalogKey: catalog.serviceKey,
        statusWorkflowKey: catalog.statusWorkflowKey,
        name: catalog.name,
        description: catalog.description,
        triggers: catalog.defaultTriggers,
        cta: catalog.defaultCta,
        formSchema: catalog.defaultFormSchema,
        metadata: catalog.defaultMetadata,
        departmentKey: catalog.departmentKey,
        departmentKeys: catalog.departmentKeys?.length ? catalog.departmentKeys : this._normalizeDepartmentKeys(catalog.departmentKey),
      }
      : {};
    data = { ...source, ...data };
    this._assertLocalizedText(data.name, 'Service name', true);
    this._assertLocalizedText(data.cta?.label as LocalizedText | undefined, 'CTA label', false);
    for (const field of data.formSchema ?? []) {
      this._assertLocalizedText(field.label as LocalizedText | undefined, `Field label "${field.key}"`, true);
      this._assertLocalizedText(field.placeholder as LocalizedText | undefined, `Field placeholder "${field.key}"`, false);
      this._assertLocalizedText(field.helpText as LocalizedText | undefined, `Field help text "${field.key}"`, false);
      for (const option of (field.options ?? []) as Array<{ label?: LocalizedText } | string>) {
        if (typeof option === 'string') continue;
        this._assertLocalizedText(option.label, `Select option label "${field.key}"`, true);
      }
    }
    this._assertLocalizedText(data.description as LocalizedText | undefined, 'Service description', false);
    this._assertLocalizedText(data.fallbackText as LocalizedText | undefined, 'Fallback text', false);
    const exists = await this.serviceRegistryRepo.findOne({
      where: { hotelId: hotel.slug, serviceKey: data.serviceKey },
    });
    if (exists) throw new ConflictException(`Service key '${data.serviceKey}' already exists`);
    const entity = this.serviceRegistryRepo.create({
      hotelId: hotel.slug,
      serviceKey: data.serviceKey ?? '',
      catalogKey: data.catalogKey,
      statusWorkflowKey: data.statusWorkflowKey,
      departmentKey: data.departmentKey,
      departmentKeys: this._normalizeDepartmentKeys(data.departmentKeys, data.departmentKey),
      name: this._normalizeLocalizedText(data.name, data.serviceKey ?? 'Service'),
      description: this._normalizeLocalizedText(data.description, ''),
      enabled: data.enabled ?? true,
      priority: data.priority ?? 0,
      triggers: data.triggers ?? [],
      cta: data.cta ?? {},
      formSchema: data.formSchema ?? [],
      endpoint: data.endpoint,
      fallbackText: this._normalizeLocalizedText(data.fallbackText, ''),
      metadata: data.metadata ?? {},
    });
    return this.serviceRegistryRepo.save(entity);
  }

  async updateService(hotelSlug: string, serviceId: string, data: Partial<ServiceRegistry>): Promise<ServiceRegistry> {
    const service = await this.getService(hotelSlug, serviceId);
    if (data.name !== undefined) this._assertLocalizedText(data.name, 'Service name', true);
    if (data.cta?.label !== undefined) this._assertLocalizedText(data.cta.label as LocalizedText | undefined, 'CTA label', false);
    if (data.description !== undefined) this._assertLocalizedText(data.description as LocalizedText | undefined, 'Service description', false);
    if (data.fallbackText !== undefined) this._assertLocalizedText(data.fallbackText as LocalizedText | undefined, 'Fallback text', false);
    for (const field of data.formSchema ?? []) {
      this._assertLocalizedText(field.label as LocalizedText | undefined, `Field label "${field.key}"`, true);
      this._assertLocalizedText(field.placeholder as LocalizedText | undefined, `Field placeholder "${field.key}"`, false);
      this._assertLocalizedText(field.helpText as LocalizedText | undefined, `Field help text "${field.key}"`, false);
      for (const option of (field.options ?? []) as Array<{ label?: LocalizedText } | string>) {
        if (typeof option === 'string') continue;
        this._assertLocalizedText(option.label, `Select option label "${field.key}"`, true);
      }
    }
    Object.assign(service, {
      serviceKey: data.serviceKey ?? service.serviceKey,
      catalogKey: data.catalogKey ?? service.catalogKey,
      statusWorkflowKey: data.statusWorkflowKey ?? service.statusWorkflowKey,
      departmentKey: data.departmentKey ?? service.departmentKey,
      departmentKeys: data.departmentKeys !== undefined || data.departmentKey !== undefined
        ? this._normalizeDepartmentKeys(data.departmentKeys, data.departmentKey)
        : this._normalizeDepartmentKeys(service.departmentKeys, service.departmentKey),
      name: data.name !== undefined ? this._normalizeLocalizedText(data.name, service.serviceKey) : service.name,
      description: data.description !== undefined ? this._normalizeLocalizedText(data.description, '') : service.description,
      enabled: data.enabled ?? service.enabled,
      priority: data.priority ?? service.priority,
      triggers: data.triggers ?? service.triggers,
      cta: data.cta ?? service.cta,
      formSchema: data.formSchema ?? service.formSchema,
      endpoint: data.endpoint ?? service.endpoint,
      fallbackText: data.fallbackText !== undefined ? this._normalizeLocalizedText(data.fallbackText, '') : service.fallbackText,
      metadata: data.metadata ?? service.metadata,
    });
    return this.serviceRegistryRepo.save(service);
  }

  async deleteService(hotelSlug: string, serviceId: string): Promise<void> {
    await this.getService(hotelSlug, serviceId);
    await this.serviceRegistryRepo.delete({ id: serviceId });
  }

  async reorderServices(hotelSlug: string, items: { id: string; priority: number }[]): Promise<ServiceRegistry[]> {
    const hotel = await this.findBySlug(hotelSlug);
    for (const item of items) {
      await this.serviceRegistryRepo.update({ id: item.id, hotelId: hotel.slug }, { priority: item.priority });
    }
    return this.listServices(hotelSlug);
  }

  /**
   * Q37 (đợt 2a laundry): dịch vụ "Giặt là" trong Service Registry mở thẳng mini-app giặt là,
   * không còn form và service submission riêng. Chỉ đổi bản ghi còn dùng CTA form mặc định.
   */
  private async _upgradeLaundryServiceToMiniApp() {
    const cta = this.defaultServiceCatalogs().find(item => item.serviceKey === 'laundry_service')?.defaultCta;
    if (!cta) return;
    const catalog = await this.serviceCatalogRepo.findOne({ where: { serviceKey: 'laundry_service' } });
    if (catalog && catalog.defaultCta?.type !== 'mini_app') {
      await this.serviceCatalogRepo.update(catalog.id, { defaultCta: cta as any });
    }
    const services = await this.serviceRegistryRepo.find({ where: [{ serviceKey: 'laundry_service' }, { catalogKey: 'laundry_service' }] });
    for (const service of services) {
      if (!service.cta?.type || service.cta.type === 'form') {
        await this.serviceRegistryRepo.update(service.id, { cta: { ...(service.cta ?? {}), ...cta } as any });
      }
    }
  }

  async ensureDefaultCatalogs(): Promise<void> {
    const serviceCount = await this.serviceCatalogRepo.count();
    if (serviceCount === 0) {
      await this.serviceCatalogRepo.save(this.defaultServiceCatalogs().map(item => this.serviceCatalogRepo.create(item)));
    }
    await this._upgradeLaundryServiceToMiniApp();

    const statusCount = await this.statusCatalogRepo.count();
    if (statusCount === 0) {
      await this.statusCatalogRepo.save(this.defaultStatusCatalogs().map(item => this.statusCatalogRepo.create(item)));
    }
    for (const item of this.defaultStatusCatalogs()) {
      if (!item.domain || !item.value) continue;
      const exists = await this.statusCatalogRepo.findOne({ where: { domain: item.domain, value: item.value } });
      if (!exists) await this.statusCatalogRepo.save(this.statusCatalogRepo.create(item));
      else if (item.domain === 'food_order' && item.value === 'draft' && (exists.label as any)?.vi === 'Nháp') {
        // Nhãn cũ "Nháp" đổi theo nghĩa mới (T2), giữ nguyên nếu khách sạn đã tự đổi nhãn.
        await this.statusCatalogRepo.update(exists.id, { label: item.label });
      } else if (item.domain === 'maintenance_ticket' || item.domain === 'laundry_order') {
        await this.statusCatalogRepo.update(exists.id, {
          label: item.label ?? exists.label,
          group: item.group ?? exists.group,
          terminal: item.terminal ?? exists.terminal,
          priority: item.priority ?? exists.priority,
          metadata: { ...(exists.metadata ?? {}), ...(item.metadata ?? {}) },
        });
      }
    }

    const departmentCount = await this.departmentCatalogRepo.count();
    if (departmentCount === 0) {
      await this.departmentCatalogRepo.save(this.defaultDepartmentCatalogs().map(item => this.departmentCatalogRepo.create(item)));
    }

    const miniAppCount = await this.miniAppCatalogRepo.count();
    if (miniAppCount === 0) {
      await this.miniAppCatalogRepo.save(this.defaultMiniAppCatalogs().map(item => this.miniAppCatalogRepo.create(item)));
    }
    await this.miniAppCatalogRepo.update({ appKey: 'food_order', route: '/food-order' }, { route: '', url: 'http://localhost:5175' });
    const foodOrderApp = await this.miniAppCatalogRepo.findOne({ where: { appKey: 'food_order' } });
    if (foodOrderApp) {
      foodOrderApp.launchMode = foodOrderApp.launchMode ?? 'iframe';
      foodOrderApp.allowedOrigins = Array.isArray(foodOrderApp.allowedOrigins) && foodOrderApp.allowedOrigins.length
        ? foodOrderApp.allowedOrigins
        : ['http://localhost:5175'];
      foodOrderApp.permissions = this._mergeMiniAppPermissions(foodOrderApp.permissions, {
        guestScopes: ['miniapp:food_order:create', 'miniapp:food_order:read'],
        staffScopes: ['miniapp:food_order:read', 'miniapp:food_order:status:update'],
        adminScopes: ['miniapp:food_order:manage', 'miniapp:food_order:payment:update'],
      });
      foodOrderApp.requiredScopes = {
        ...(foodOrderApp.requiredScopes ?? {}),
        guest: ['miniapp:food_order:create', 'miniapp:food_order:read'],
        staff: ['miniapp:food_order:read', 'miniapp:food_order:status:update'],
        admin: ['miniapp:food_order:manage', 'miniapp:food_order:payment:update'],
      };
      foodOrderApp.contextSchema = {
        ...(foodOrderApp.contextSchema ?? {}),
        required: ['hotelId', 'apiKeyId', 'sessionId', 'preferredLang'],
        optional: ['roomNumber', 'tableCode', 'displayLabel'],
      };
      foodOrderApp.eventSchema = {
        ...(foodOrderApp.eventSchema ?? {}),
        events: ['miniapp.opened', 'food_order.submitted', 'food_order.cancelled', 'food_order.payment_required', 'food_order.completed'],
      };
      foodOrderApp.triggerKeywords = Array.isArray(foodOrderApp.triggerKeywords) && foodOrderApp.triggerKeywords.length
        ? foodOrderApp.triggerKeywords
        : ['đặt món', 'gọi món', 'đặt đồ ăn', 'order food', 'food order'];
      foodOrderApp.routingPriority = foodOrderApp.routingPriority ?? 1;
      // T2: order `draft` (bàn chưa mở) huỷ được và có SLA xác nhận như order mới.
      const cancelable = Array.isArray(foodOrderApp.cancelableStatuses) ? foodOrderApp.cancelableStatuses : ['submitted'];
      foodOrderApp.cancelableStatuses = cancelable.includes('draft') ? cancelable : ['draft', ...cancelable];
      const foodSla = (foodOrderApp.sla ?? {}) as Record<string, any>;
      if (!foodSla.draft) foodOrderApp.sla = { ...foodSla, draft: { responseDueMin: Number(foodSla.submitted?.responseDueMin ?? 3) } };
      await this.miniAppCatalogRepo.save(foodOrderApp);
    }
    const laundryApp = await this.miniAppCatalogRepo.findOne({ where: { appKey: 'laundry' } });
    if (!laundryApp) {
      await this.miniAppCatalogRepo.save(this.miniAppCatalogRepo.create(this.defaultMiniAppCatalogs().find(item => item.appKey === 'laundry')));
    } else {
      laundryApp.permissions = this._mergeMiniAppPermissions(laundryApp.permissions, {
        guestScopes: ['miniapp:laundry:create', 'miniapp:laundry:read'],
        staffScopes: ['miniapp:laundry:read', 'miniapp:laundry:status:update', 'miniapp:laundry:payment:update'],
        adminScopes: ['miniapp:laundry:manage', 'miniapp:laundry:payment:update'],
      });
      laundryApp.requiredScopes = {
        ...(laundryApp.requiredScopes ?? {}),
        guest: ['miniapp:laundry:create', 'miniapp:laundry:read'],
        staff: ['miniapp:laundry:read', 'miniapp:laundry:status:update', 'miniapp:laundry:payment:update'],
        admin: ['miniapp:laundry:manage', 'miniapp:laundry:payment:update'],
      };
      // Đợt 2a: thêm bước kiểm đồ vào SLA, cập nhật sự kiện thông báo.
      const laundryDefaults = this.defaultMiniAppCatalogs().find(item => item.appKey === 'laundry');
      const laundrySla = (laundryApp.sla ?? {}) as Record<string, any>;
      if (!laundrySla.inspected) laundryApp.sla = { ...laundrySla, inspected: (laundryDefaults?.sla as any)?.inspected };
      if (!(laundryApp.sla as any)?.awaiting_guest) laundryApp.sla = { ...(laundryApp.sla ?? {}), awaiting_guest: (laundryDefaults?.sla as any)?.awaiting_guest };
      laundryApp.notificationRules = { ...(laundryApp.notificationRules ?? {}), events: (laundryDefaults?.notificationRules as any)?.events };
      laundryApp.eventSchema = { ...(laundryApp.eventSchema ?? {}), events: (laundryDefaults?.eventSchema as any)?.events };
      // Đợt 2b: trạng thái thanh toán tính từ sổ.
      laundryApp.paymentStatuses = (laundryDefaults as any)?.paymentStatuses ?? laundryApp.paymentStatuses;
      await this.miniAppCatalogRepo.save(laundryApp);
    }
    const maintenanceApp = await this.miniAppCatalogRepo.findOne({ where: { appKey: 'maintenance' } });
    if (!maintenanceApp) {
      await this.miniAppCatalogRepo.save(this.miniAppCatalogRepo.create(this.defaultMiniAppCatalogs().find(item => item.appKey === 'maintenance')));
    } else {
      maintenanceApp.permissions = this._mergeMiniAppPermissions(maintenanceApp.permissions, {
        guestScopes: ['miniapp:maintenance:create', 'miniapp:maintenance:read'],
        staffScopes: ['miniapp:maintenance:read', 'miniapp:maintenance:status:update'],
        adminScopes: ['miniapp:maintenance:manage'],
      });
      maintenanceApp.requiredScopes = {
        ...(maintenanceApp.requiredScopes ?? {}),
        guest: ['miniapp:maintenance:create', 'miniapp:maintenance:read'],
        staff: ['miniapp:maintenance:read', 'miniapp:maintenance:status:update'],
        admin: ['miniapp:maintenance:manage'],
      };
      await this.miniAppCatalogRepo.save(maintenanceApp);
    }
    const transportApp = await this.miniAppCatalogRepo.findOne({ where: { appKey: 'transport' } });
    if (!transportApp) {
      await this.miniAppCatalogRepo.save(this.miniAppCatalogRepo.create(this.defaultMiniAppCatalogs().find(item => item.appKey === 'transport')));
    } else {
      transportApp.permissions = this._mergeMiniAppPermissions(transportApp.permissions, {
        guestScopes: ['miniapp:transport:create', 'miniapp:transport:read'],
        staffScopes: ['miniapp:transport:read', 'miniapp:transport:status:update', 'miniapp:transport:payment:update'],
        adminScopes: ['miniapp:transport:manage', 'miniapp:transport:payment:update'],
      });
      transportApp.requiredScopes = {
        ...(transportApp.requiredScopes ?? {}),
        guest: ['miniapp:transport:create', 'miniapp:transport:read'],
        staff: ['miniapp:transport:read', 'miniapp:transport:status:update', 'miniapp:transport:payment:update'],
        admin: ['miniapp:transport:manage', 'miniapp:transport:payment:update'],
      };
      await this.miniAppCatalogRepo.save(transportApp);
    }
    const lostFoundApp = await this.miniAppCatalogRepo.findOne({ where: { appKey: 'lost_found' } });
    if (!lostFoundApp) {
      await this.miniAppCatalogRepo.save(this.miniAppCatalogRepo.create(this.defaultMiniAppCatalogs().find(item => item.appKey === 'lost_found')));
    } else {
      lostFoundApp.permissions = this._mergeMiniAppPermissions(lostFoundApp.permissions, {
        guestScopes: ['miniapp:lost_found:create', 'miniapp:lost_found:read'],
        staffScopes: ['miniapp:lost_found:read', 'miniapp:lost_found:status:update'],
        adminScopes: ['miniapp:lost_found:manage'],
      });
      lostFoundApp.requiredScopes = {
        ...(lostFoundApp.requiredScopes ?? {}),
        guest: ['miniapp:lost_found:create', 'miniapp:lost_found:read'],
        staff: ['miniapp:lost_found:read', 'miniapp:lost_found:status:update'],
        admin: ['miniapp:lost_found:manage'],
      };
      await this.miniAppCatalogRepo.save(lostFoundApp);
    }
    for (const defaults of this.defaultMiniAppCatalogs()) {
      if (!defaults.appKey) continue;
      const app = await this.miniAppCatalogRepo.findOne({ where: { appKey: defaults.appKey } });
      if (!app) continue;
      await this.miniAppCatalogRepo.save(this._mergeMiniAppCatalogV2Defaults(app, defaults));
    }
  }

  async listServiceCatalogs(): Promise<ServiceCatalog[]> {
    await this.ensureDefaultCatalogs();
    return this.serviceCatalogRepo.find({
      order: { groupKey: 'ASC', priority: 'DESC', serviceKey: 'ASC' },
    });
  }

  async createServiceCatalog(data: Partial<ServiceCatalog>): Promise<ServiceCatalog> {
    if (!data.serviceKey?.trim()) throw new BadRequestException('serviceKey is required');
    this._assertLocalizedText(data.name, 'Catalog name', true);
    const exists = await this.serviceCatalogRepo.findOne({ where: { serviceKey: data.serviceKey.trim() } });
    if (exists) throw new ConflictException(`Service catalog '${data.serviceKey}' already exists`);
    const entity = this.serviceCatalogRepo.create({
      serviceKey: data.serviceKey.trim(),
      name: this._normalizeLocalizedText(data.name, data.serviceKey.trim()),
      description: this._normalizeLocalizedText(data.description, ''),
      icon: data.icon,
      groupKey: data.groupKey ?? 'general',
      enabled: data.enabled ?? true,
      priority: data.priority ?? 0,
      defaultTriggers: data.defaultTriggers ?? [],
      defaultCta: data.defaultCta ?? {},
      defaultFormSchema: data.defaultFormSchema ?? [],
      defaultMetadata: data.defaultMetadata ?? {},
      statusDomain: data.statusDomain ?? 'service_submission',
      statusWorkflowKey: data.statusWorkflowKey ?? 'service_submission',
      departmentKey: data.departmentKey,
      departmentKeys: this._normalizeDepartmentKeys(data.departmentKeys, data.departmentKey),
    });
    return this.serviceCatalogRepo.save(entity);
  }

  async updateServiceCatalog(id: string, data: Partial<ServiceCatalog>): Promise<ServiceCatalog> {
    const entity = await this.serviceCatalogRepo.findOne({ where: { id } });
    if (!entity) throw new NotFoundException(`Service catalog '${id}' not found`);
    if (data.name !== undefined) this._assertLocalizedText(data.name, 'Catalog name', true);
    if (data.serviceKey?.trim() && data.serviceKey.trim() !== entity.serviceKey) {
      const exists = await this.serviceCatalogRepo.findOne({ where: { serviceKey: data.serviceKey.trim() } });
      if (exists) throw new ConflictException(`Service catalog '${data.serviceKey}' already exists`);
      entity.serviceKey = data.serviceKey.trim();
    }
    Object.assign(entity, {
      name: data.name !== undefined ? this._normalizeLocalizedText(data.name, entity.serviceKey) : entity.name,
      description: data.description !== undefined ? this._normalizeLocalizedText(data.description, '') : entity.description,
      icon: data.icon ?? entity.icon,
      groupKey: data.groupKey ?? entity.groupKey,
      enabled: data.enabled ?? entity.enabled,
      priority: data.priority ?? entity.priority,
      defaultTriggers: data.defaultTriggers ?? entity.defaultTriggers,
      defaultCta: data.defaultCta ?? entity.defaultCta,
      defaultFormSchema: data.defaultFormSchema ?? entity.defaultFormSchema,
      defaultMetadata: data.defaultMetadata ?? entity.defaultMetadata,
      statusDomain: data.statusDomain ?? entity.statusDomain,
      statusWorkflowKey: data.statusWorkflowKey ?? entity.statusWorkflowKey,
      departmentKey: data.departmentKey ?? entity.departmentKey,
      departmentKeys: data.departmentKeys !== undefined || data.departmentKey !== undefined
        ? this._normalizeDepartmentKeys(data.departmentKeys, data.departmentKey)
        : this._normalizeDepartmentKeys(entity.departmentKeys, entity.departmentKey),
    });
    return this.serviceCatalogRepo.save(entity);
  }

  async deleteServiceCatalog(id: string): Promise<void> {
    const entity = await this.serviceCatalogRepo.findOne({ where: { id } });
    if (!entity) throw new NotFoundException(`Service catalog '${id}' not found`);
    await this.serviceCatalogRepo.delete({ id });
  }

  async listStatusCatalogs(domain?: string): Promise<StatusCatalog[]> {
    await this.ensureDefaultCatalogs();
    return this.statusCatalogRepo.find({
      where: domain ? { domain } : {},
      order: { domain: 'ASC', priority: 'ASC', value: 'ASC' },
    });
  }

  async createStatusCatalog(data: Partial<StatusCatalog>): Promise<StatusCatalog> {
    if (!data.domain?.trim()) throw new BadRequestException('domain is required');
    if (!data.value?.trim()) throw new BadRequestException('value is required');
    this._assertLocalizedText(data.label, 'Status label', true);
    const exists = await this.statusCatalogRepo.findOne({ where: { domain: data.domain.trim(), value: data.value.trim() } });
    if (exists) throw new ConflictException(`Status '${data.domain}:${data.value}' already exists`);
    const entity = this.statusCatalogRepo.create({
      domain: data.domain.trim(),
      value: data.value.trim(),
      label: this._normalizeLocalizedText(data.label, data.value.trim()),
      group: data.group ?? 'active',
      terminal: data.terminal ?? false,
      priority: data.priority ?? 0,
      color: data.color,
      icon: data.icon,
      metadata: data.metadata ?? {},
    });
    return this.statusCatalogRepo.save(entity);
  }

  async updateStatusCatalog(id: string, data: Partial<StatusCatalog>): Promise<StatusCatalog> {
    const entity = await this.statusCatalogRepo.findOne({ where: { id } });
    if (!entity) throw new NotFoundException(`Status catalog '${id}' not found`);
    if (data.label !== undefined) this._assertLocalizedText(data.label, 'Status label', true);
    if ((data.domain?.trim() && data.domain.trim() !== entity.domain) || (data.value?.trim() && data.value.trim() !== entity.value)) {
      const domain = data.domain?.trim() || entity.domain;
      const value = data.value?.trim() || entity.value;
      const exists = await this.statusCatalogRepo.findOne({ where: { domain, value } });
      if (exists) throw new ConflictException(`Status '${domain}:${value}' already exists`);
      entity.domain = domain;
      entity.value = value;
    }
    Object.assign(entity, {
      label: data.label !== undefined ? this._normalizeLocalizedText(data.label, entity.value) : entity.label,
      group: data.group ?? entity.group,
      terminal: data.terminal ?? entity.terminal,
      priority: data.priority ?? entity.priority,
      color: data.color ?? entity.color,
      icon: data.icon ?? entity.icon,
      metadata: data.metadata ?? entity.metadata,
    });
    return this.statusCatalogRepo.save(entity);
  }

  async deleteStatusCatalog(id: string): Promise<void> {
    const entity = await this.statusCatalogRepo.findOne({ where: { id } });
    if (!entity) throw new NotFoundException(`Status catalog '${id}' not found`);
    await this.statusCatalogRepo.delete({ id });
  }

  async listDepartmentCatalogs(): Promise<DepartmentCatalog[]> {
    await this.ensureDefaultCatalogs();
    return this.departmentCatalogRepo.find({
      order: { priority: 'ASC', departmentKey: 'ASC' },
    });
  }

  async createDepartmentCatalog(data: Partial<DepartmentCatalog>): Promise<DepartmentCatalog> {
    if (!data.departmentKey?.trim()) throw new BadRequestException('departmentKey is required');
    this._assertLocalizedText(data.name, 'Department name', true);
    const departmentKey = data.departmentKey.trim();
    const exists = await this.departmentCatalogRepo.findOne({ where: { departmentKey } });
    if (exists) throw new ConflictException(`Department catalog '${departmentKey}' already exists`);
    return this.departmentCatalogRepo.save(this.departmentCatalogRepo.create({
      departmentKey,
      name: this._normalizeLocalizedText(data.name, departmentKey),
      description: this._normalizeLocalizedText(data.description, ''),
      icon: data.icon,
      color: data.color,
      enabled: data.enabled ?? true,
      priority: data.priority ?? 0,
      metadata: data.metadata ?? {},
    }));
  }

  async updateDepartmentCatalog(id: string, data: Partial<DepartmentCatalog>): Promise<DepartmentCatalog> {
    const entity = await this.departmentCatalogRepo.findOne({ where: { id } });
    if (!entity) throw new NotFoundException(`Department catalog '${id}' not found`);
    if (data.name !== undefined) this._assertLocalizedText(data.name, 'Department name', true);
    if (data.departmentKey?.trim() && data.departmentKey.trim() !== entity.departmentKey) {
      const exists = await this.departmentCatalogRepo.findOne({ where: { departmentKey: data.departmentKey.trim() } });
      if (exists) throw new ConflictException(`Department catalog '${data.departmentKey}' already exists`);
      entity.departmentKey = data.departmentKey.trim();
    }
    Object.assign(entity, {
      name: data.name !== undefined ? this._normalizeLocalizedText(data.name, entity.departmentKey) : entity.name,
      description: data.description !== undefined ? this._normalizeLocalizedText(data.description, '') : entity.description,
      icon: data.icon ?? entity.icon,
      color: data.color ?? entity.color,
      enabled: data.enabled ?? entity.enabled,
      priority: data.priority ?? entity.priority,
      metadata: data.metadata ?? entity.metadata,
    });
    return this.departmentCatalogRepo.save(entity);
  }

  async deleteDepartmentCatalog(id: string): Promise<void> {
    const entity = await this.departmentCatalogRepo.findOne({ where: { id } });
    if (!entity) throw new NotFoundException(`Department catalog '${id}' not found`);
    await this.departmentCatalogRepo.delete({ id });
  }

  async listMiniAppCatalogs(): Promise<MiniAppCatalog[]> {
    await this.ensureDefaultCatalogs();
    return this.miniAppCatalogRepo.find({
      order: { groupKey: 'ASC', priority: 'DESC', appKey: 'ASC' },
    });
  }

  async createMiniAppCatalog(data: Partial<MiniAppCatalog>): Promise<MiniAppCatalog> {
    if (!data.appKey?.trim()) throw new BadRequestException('appKey is required');
    this._assertLocalizedText(data.name, 'Mini app name', true);
    const appKey = data.appKey.trim();
    const exists = await this.miniAppCatalogRepo.findOne({ where: { appKey } });
    if (exists) throw new ConflictException(`Mini app catalog '${appKey}' already exists`);
    return this.miniAppCatalogRepo.save(this.miniAppCatalogRepo.create({
      appKey,
      name: this._normalizeLocalizedText(data.name, appKey),
      description: this._normalizeLocalizedText(data.description, ''),
      icon: data.icon,
      route: data.route,
      url: data.url,
      launchMode: this._normalizeMiniAppLaunchMode(data.launchMode),
      openMode: this._normalizeMiniAppOpenMode(data.openMode),
      supportsIframe: data.supportsIframe ?? true,
      allowedOrigins: this._normalizeStringList(data.allowedOrigins),
      groupKey: data.groupKey ?? 'guest_app',
      enabled: data.enabled ?? true,
      priority: data.priority ?? 0,
      triggerKeywords: this._normalizeStringList(data.triggerKeywords),
      intentKeys: this._normalizeStringList(data.intentKeys),
      fallbackText: data.fallbackText !== undefined ? this._normalizeLocalizedText(data.fallbackText, '') : undefined,
      routingPriority: data.routingPriority ?? 1,
      statusDomain: data.statusDomain ?? 'mini_app',
      statusWorkflowKey: data.statusWorkflowKey,
      departmentKey: data.departmentKey,
      departmentKeys: this._normalizeDepartmentKeys(data.departmentKeys, data.departmentKey),
      assignmentMode: this._normalizeMiniAppAssignmentMode(data.assignmentMode),
      defaultAssigneePolicy: data.defaultAssigneePolicy ?? {},
      terminalStatuses: this._normalizeStringList(data.terminalStatuses),
      cancelableStatuses: this._normalizeStringList(data.cancelableStatuses),
      paymentStatuses: this._normalizeStringList(data.paymentStatuses),
      sla: data.sla ?? {},
      notificationRules: data.notificationRules ?? {},
      escalationRules: data.escalationRules ?? {},
      permissions: data.permissions ?? {},
      requiredScopes: data.requiredScopes ?? {},
      contextSchema: data.contextSchema ?? {},
      eventSchema: data.eventSchema ?? {},
      inboxMapping: data.inboxMapping ?? {},
      payment: data.payment ?? {},
      ui: data.ui ?? {},
      metadata: data.metadata ?? {},
    }));
  }

  async updateMiniAppCatalog(id: string, data: Partial<MiniAppCatalog>): Promise<MiniAppCatalog> {
    const entity = await this.miniAppCatalogRepo.findOne({ where: { id } });
    if (!entity) throw new NotFoundException(`Mini app catalog '${id}' not found`);
    if (data.name !== undefined) this._assertLocalizedText(data.name, 'Mini app name', true);
    if (data.appKey?.trim() && data.appKey.trim() !== entity.appKey) {
      const exists = await this.miniAppCatalogRepo.findOne({ where: { appKey: data.appKey.trim() } });
      if (exists) throw new ConflictException(`Mini app catalog '${data.appKey}' already exists`);
      entity.appKey = data.appKey.trim();
    }
    Object.assign(entity, {
      name: data.name !== undefined ? this._normalizeLocalizedText(data.name, entity.appKey) : entity.name,
      description: data.description !== undefined ? this._normalizeLocalizedText(data.description, '') : entity.description,
      icon: data.icon ?? entity.icon,
      route: data.route ?? entity.route,
      url: data.url ?? entity.url,
      launchMode: data.launchMode !== undefined ? this._normalizeMiniAppLaunchMode(data.launchMode) : entity.launchMode,
      openMode: data.openMode !== undefined ? this._normalizeMiniAppOpenMode(data.openMode) : entity.openMode,
      supportsIframe: data.supportsIframe ?? entity.supportsIframe,
      allowedOrigins: data.allowedOrigins !== undefined ? this._normalizeStringList(data.allowedOrigins) : entity.allowedOrigins,
      groupKey: data.groupKey ?? entity.groupKey,
      enabled: data.enabled ?? entity.enabled,
      priority: data.priority ?? entity.priority,
      triggerKeywords: data.triggerKeywords !== undefined ? this._normalizeStringList(data.triggerKeywords) : entity.triggerKeywords,
      intentKeys: data.intentKeys !== undefined ? this._normalizeStringList(data.intentKeys) : entity.intentKeys,
      fallbackText: data.fallbackText !== undefined ? this._normalizeLocalizedText(data.fallbackText, '') : entity.fallbackText,
      routingPriority: data.routingPriority ?? entity.routingPriority,
      statusDomain: data.statusDomain ?? entity.statusDomain,
      statusWorkflowKey: data.statusWorkflowKey ?? entity.statusWorkflowKey,
      departmentKey: data.departmentKey ?? entity.departmentKey,
      departmentKeys: data.departmentKeys !== undefined || data.departmentKey !== undefined
        ? this._normalizeDepartmentKeys(data.departmentKeys, data.departmentKey)
        : this._normalizeDepartmentKeys(entity.departmentKeys, entity.departmentKey),
      assignmentMode: data.assignmentMode !== undefined ? this._normalizeMiniAppAssignmentMode(data.assignmentMode) : entity.assignmentMode,
      defaultAssigneePolicy: data.defaultAssigneePolicy ?? entity.defaultAssigneePolicy,
      terminalStatuses: data.terminalStatuses !== undefined ? this._normalizeStringList(data.terminalStatuses) : entity.terminalStatuses,
      cancelableStatuses: data.cancelableStatuses !== undefined ? this._normalizeStringList(data.cancelableStatuses) : entity.cancelableStatuses,
      paymentStatuses: data.paymentStatuses !== undefined ? this._normalizeStringList(data.paymentStatuses) : entity.paymentStatuses,
      sla: data.sla ?? entity.sla,
      notificationRules: data.notificationRules ?? entity.notificationRules,
      escalationRules: data.escalationRules ?? entity.escalationRules,
      permissions: data.permissions ?? entity.permissions,
      requiredScopes: data.requiredScopes ?? entity.requiredScopes,
      contextSchema: data.contextSchema ?? entity.contextSchema,
      eventSchema: data.eventSchema ?? entity.eventSchema,
      inboxMapping: data.inboxMapping ?? entity.inboxMapping,
      payment: data.payment ?? entity.payment,
      ui: data.ui ?? entity.ui,
      metadata: data.metadata ?? entity.metadata,
    });
    return this.miniAppCatalogRepo.save(entity);
  }

  async deleteMiniAppCatalog(id: string): Promise<void> {
    const entity = await this.miniAppCatalogRepo.findOne({ where: { id } });
    if (!entity) throw new NotFoundException(`Mini app catalog '${id}' not found`);
    await this.miniAppCatalogRepo.delete({ id });
  }

  async listHotelDepartments(hotelSlug: string): Promise<HotelDepartment[]> {
    const hotel = await this.findBySlug(hotelSlug);
    await this.ensureHotelDepartments(hotel.slug);
    return this.hotelDepartmentRepo.find({
      where: { hotelId: hotel.slug },
      order: { enabled: 'DESC', priority: 'ASC', departmentKey: 'ASC' },
    });
  }

  async replaceHotelDepartments(hotelSlug: string, departments: Partial<HotelDepartment>[]): Promise<HotelDepartment[]> {
    const hotel = await this.findBySlug(hotelSlug);
    await this.hotelDepartmentRepo.delete({ hotelId: hotel.slug });
    const entities = departments
      .filter(item => item.departmentKey?.trim())
      .map((item, index) => this.hotelDepartmentRepo.create({
        hotelId: hotel.slug,
        departmentKey: item.departmentKey!.trim(),
        name: this._normalizeLocalizedText(item.name, item.departmentKey!.trim()),
        description: this._normalizeLocalizedText(item.description, ''),
        icon: item.icon,
        color: item.color,
        enabled: item.enabled ?? true,
        priority: item.priority ?? index + 1,
        metadata: item.metadata ?? {},
      }));
    return this.hotelDepartmentRepo.save(entities);
  }

  private async ensureHotelDepartments(hotelId: string): Promise<void> {
    const count = await this.hotelDepartmentRepo.count({ where: { hotelId } });
    if (count > 0) return;
    const catalogs = (await this.listDepartmentCatalogs()).filter(item => item.enabled);
    await this.hotelDepartmentRepo.save(catalogs.map((item, index) => this.hotelDepartmentRepo.create({
      hotelId,
      departmentKey: item.departmentKey,
      name: item.name,
      description: item.description,
      icon: item.icon,
      color: item.color,
      enabled: true,
      priority: item.priority ?? index + 1,
      metadata: item.metadata ?? {},
    })));
  }

  async listServiceSubmissions(hotelSlug: string, serviceId?: string, sessionId?: string, from?: Date, to?: Date): Promise<ServiceSubmission[]> {
    const hotel = await this.findBySlug(hotelSlug);
    const where: Record<string, any> = { hotelId: hotel.slug };
    if (serviceId) where.serviceId = serviceId;
    if (sessionId) where.sessionId = sessionId;
    if (from || to) {
      where.createdAt = Between(from ?? new Date('2000-01-01T00:00:00.000Z'), to ?? new Date());
    }
    return this.serviceSubmissionRepo.find({
      where,
      order: { createdAt: 'DESC' },
      relations: { service: true },
    });
  }

  async getServiceSubmissionFilters(hotelSlug?: string) {
    const hotelIds = hotelSlug && hotelSlug !== 'all'
      ? [(await this.findBySlug(hotelSlug)).slug]
      : (await this.findAll()).map(hotel => hotel.slug);

    const services = hotelIds.length
      ? await this.serviceRegistryRepo.find({
        where: { hotelId: In(hotelIds) },
        order: { hotelId: 'ASC', priority: 'DESC', createdAt: 'ASC' },
      })
      : [];

    const statusRows = hotelIds.length
      ? await this.serviceSubmissionRepo
        .createQueryBuilder('submission')
        .select('submission.status', 'status')
        .addSelect('COUNT(*)', 'count')
        .where('submission.hotelId IN (:...hotelIds)', { hotelIds })
        .groupBy('submission.status')
        .orderBy('submission.status', 'ASC')
        .getRawMany<{ status: ServiceSubmissionStatus; count: string }>()
      : [];

    const fallbackStatuses: ServiceSubmissionStatus[] = ['submitted', 'acknowledged', 'processing', 'completed', 'cancelled'];
    const statusSet = new Set<ServiceSubmissionStatus>([
      ...fallbackStatuses,
      ...statusRows.map(row => row.status).filter(Boolean),
    ]);

    const serviceGroups = new Map<string, {
      id: string;
      hotelId: string;
      serviceKey: string;
      catalogKey?: string;
      name: string | Record<string, string>;
      enabled: boolean;
      priority: number;
      count: number;
    }>();
    for (const service of services) {
      const key = service.catalogKey || service.serviceKey || service.id;
      const current = serviceGroups.get(key);
      if (current) {
        current.count += 1;
        current.enabled = current.enabled || service.enabled;
        current.priority = Math.max(current.priority ?? 0, service.priority ?? 0);
      } else {
        serviceGroups.set(key, {
          id: key,
          hotelId: service.hotelId,
          serviceKey: service.serviceKey,
          catalogKey: service.catalogKey,
          name: service.name,
          enabled: service.enabled,
          priority: service.priority,
          count: 1,
        });
      }
    }

    return {
      services: Array.from(serviceGroups.values())
        .sort((left, right) => right.priority - left.priority || String(left.serviceKey).localeCompare(String(right.serviceKey))),
      statuses: Array.from(statusSet).map(status => ({
        value: status,
        label: this._statusLabel(status),
        count: Number(statusRows.find(row => row.status === status)?.count ?? 0),
      })),
    };
  }

  async listServiceSubmissionEvents(filter: ServiceAuditFilter = {}) {
    const page = Math.max(1, Number(filter.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(filter.limit ?? 50)));
    const query = this.serviceSubmissionEventRepo
      .createQueryBuilder('event')
      .leftJoinAndSelect('event.submission', 'submission')
      .leftJoinAndSelect('submission.service', 'service')
      .orderBy('event.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (filter.hotelSlug && filter.hotelSlug !== 'all') {
      const hotel = await this.findBySlug(filter.hotelSlug);
      query.andWhere('submission.hotelId = :hotelId', { hotelId: hotel.slug });
    }
    if (filter.serviceId?.startsWith('service:')) {
      const serviceKey = filter.serviceId.slice('service:'.length);
      query.andWhere('(service.catalogKey = :serviceKey OR service.serviceKey = :serviceKey)', { serviceKey });
    } else if (filter.serviceId) query.andWhere('submission.serviceId = :serviceId', { serviceId: filter.serviceId });
    if (filter.status) query.andWhere('submission.status = :status', { status: filter.status });
    if (filter.eventType) query.andWhere('event.eventType = :eventType', { eventType: filter.eventType });
    if (filter.source) query.andWhere("event.payload -> 'actor' ->> 'source' = :source", { source: filter.source });
    if (filter.from) query.andWhere('event.createdAt >= :from', { from: filter.from });
    if (filter.to) query.andWhere('event.createdAt <= :to', { to: filter.to });
    if (filter.search?.trim()) {
      const search = `%${filter.search.trim().toLowerCase()}%`;
      query.andWhere(`(
        LOWER(submission.hotelId) LIKE :search
        OR LOWER(COALESCE(submission.sessionId, '')) LIKE :search
        OR LOWER(COALESCE(submission.sourceApiKeyLabel, '')) LIKE :search
        OR LOWER(COALESCE(service.serviceKey, '')) LIKE :search
        OR LOWER(event.eventType) LIKE :search
        OR LOWER(CAST(event.payload AS TEXT)) LIKE :search
      )`, { search });
    }

    const [items, total] = await query.getManyAndCount();
    return { items, total, page, limit };
  }

  async getServiceOperationsReport(filter: ServiceOperationsReportFilter = {}) {
    const from = filter.from ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const to = filter.to ?? new Date();
    const groupBy = filter.groupBy ?? 'day';
    const query = this.serviceSubmissionRepo.createQueryBuilder('submission')
      .leftJoinAndSelect('submission.service', 'service')
      .where('COALESCE(submission.submittedAt, submission.createdAt) >= :from', { from })
      .andWhere('COALESCE(submission.submittedAt, submission.createdAt) <= :to', { to })
      .orderBy('submission.createdAt', 'DESC')
      .take(10000);

    if (filter.hotelSlug && filter.hotelSlug !== 'all') {
      const hotel = await this.findBySlug(filter.hotelSlug);
      query.andWhere('submission.hotelId = :hotelId', { hotelId: hotel.slug });
    }
    if (filter.serviceId) query.andWhere('submission.serviceId = :serviceId', { serviceId: filter.serviceId });
    if (filter.userId) query.andWhere('submission.assignedUserId = :userId', { userId: filter.userId });

    const submissions = await query.getMany();
    const filtered = submissions.filter(submission => {
      if (!filter.departmentKey || filter.departmentKey === 'all') return true;
      return this._departmentsForSubmission(submission).includes(filter.departmentKey);
    });
    const escalationEvents = filtered.length
      ? await this.serviceSubmissionEventRepo.find({
        where: {
          submissionId: In(filtered.map(submission => submission.id)),
          eventType: In([
            'service.escalation.unassigned',
            'service.escalation.unacknowledged',
            'service.escalation.service_due',
            'service.escalation.service_overdue',
            'service.escalation.assignee_unavailable',
          ]),
        },
      })
      : [];
    const escalationBySubmission = escalationEvents.reduce<Record<string, number>>((acc, event) => {
      if (!event.submissionId) return acc;
      acc[event.submissionId] = (acc[event.submissionId] ?? 0) + 1;
      return acc;
    }, {});

    const summary = this._emptyReportMetric('Tổng quan', 'all');
    const byPeriod = new Map<string, any>();
    const byDepartment = new Map<string, any>();
    const byUser = new Map<string, any>();
    const byService = new Map<string, any>();
    let firstResponseTotal = 0;
    let firstResponseCount = 0;
    let completionTotal = 0;
    let completionCount = 0;

    for (const submission of filtered) {
      const submittedAt = new Date(submission.submittedAt ?? submission.createdAt);
      const periodKey = this._reportPeriodKey(submittedAt, groupBy);
      const departments = this._departmentsForSubmission(submission);
      const userKey = submission.assignedUserId || 'unassigned';
      const userLabel = submission.assignedUserName || submission.assignedUserId || 'Chưa gán user';
      const serviceKey = submission.service?.catalogKey || submission.service?.serviceKey || submission.serviceId;
      const serviceLabel = this._pickText(submission.service?.name) || submission.service?.serviceKey || submission.serviceId;
      const hasSlaBreach = !!escalationBySubmission[submission.id];
      const slaState = ['completed', 'cancelled'].includes(submission.status) ? 'none' : this._staffSlaForSubmission(submission).state;

      this._applyReportMetric(summary, submission, hasSlaBreach, slaState);
      this._applyReportMetric(this._ensureMetric(byPeriod, periodKey, periodKey), submission, hasSlaBreach, slaState);
      this._applyReportMetric(this._ensureMetric(byUser, userKey, userLabel), submission, hasSlaBreach, slaState);
      this._applyReportMetric(this._ensureMetric(byService, serviceKey, serviceLabel), submission, hasSlaBreach, slaState);
      for (const department of departments) {
        this._applyReportMetric(this._ensureMetric(byDepartment, department, department), submission, hasSlaBreach, slaState);
      }

      const firstHandledAt = this._firstHandledAt(submission);
      if (firstHandledAt) {
        const responseMs = Math.max(0, firstHandledAt.getTime() - submittedAt.getTime());
        firstResponseTotal += responseMs;
        firstResponseCount += 1;
        this._applyReportTiming(summary, 'response', responseMs);
        this._applyReportTiming(this._ensureMetric(byPeriod, periodKey, periodKey), 'response', responseMs);
        this._applyReportTiming(this._ensureMetric(byUser, userKey, userLabel), 'response', responseMs);
        this._applyReportTiming(this._ensureMetric(byService, serviceKey, serviceLabel), 'response', responseMs);
        for (const department of departments) {
          this._applyReportTiming(this._ensureMetric(byDepartment, department, department), 'response', responseMs);
        }
      }
      if (['completed', 'cancelled'].includes(submission.status)) {
        const endedAt = new Date(submission.updatedAt);
        const completionMs = Math.max(0, endedAt.getTime() - submittedAt.getTime());
        completionTotal += completionMs;
        completionCount += 1;
        this._applyReportTiming(summary, 'completion', completionMs);
        this._applyReportTiming(this._ensureMetric(byPeriod, periodKey, periodKey), 'completion', completionMs);
        this._applyReportTiming(this._ensureMetric(byUser, userKey, userLabel), 'completion', completionMs);
        this._applyReportTiming(this._ensureMetric(byService, serviceKey, serviceLabel), 'completion', completionMs);
        for (const department of departments) {
          this._applyReportTiming(this._ensureMetric(byDepartment, department, department), 'completion', completionMs);
        }
      }
    }

    const finalize = (metric: any) => ({
      ...metric,
      completionRate: metric.total ? Math.round((metric.completed / metric.total) * 1000) / 10 : 0,
      cancelRate: metric.total ? Math.round((metric.cancelled / metric.total) * 1000) / 10 : 0,
      failureRate: metric.total ? Math.round((metric.failed / metric.total) * 1000) / 10 : 0,
      avgFirstResponseMinutes: metric.responseCount ? Math.round(metric.responseTotalMs / metric.responseCount / 60000) : 0,
      avgCompletionMinutes: metric.completionCount ? Math.round(metric.completionTotalMs / metric.completionCount / 60000) : 0,
    });

    return {
      filters: {
        hotelSlug: filter.hotelSlug ?? 'all',
        from: from.toISOString(),
        to: to.toISOString(),
        groupBy,
        departmentKey: filter.departmentKey ?? 'all',
        userId: filter.userId ?? '',
        serviceId: filter.serviceId ?? '',
      },
      summary: {
        ...finalize(summary),
        avgFirstResponseMinutes: firstResponseCount ? Math.round(firstResponseTotal / firstResponseCount / 60000) : 0,
        avgCompletionMinutes: completionCount ? Math.round(completionTotal / completionCount / 60000) : 0,
      },
      byPeriod: Array.from(byPeriod.values()).map(finalize).sort((a, b) => String(a.key).localeCompare(String(b.key))),
      byDepartment: Array.from(byDepartment.values()).map(finalize).sort((a, b) => b.total - a.total),
      byUser: Array.from(byUser.values()).map(finalize).sort((a, b) => b.total - a.total),
      byService: Array.from(byService.values()).map(finalize).sort((a, b) => b.total - a.total),
    };
  }

  async listActiveServiceSubmissionsForSource(
    hotelSlug: string,
    sourceApiKeyId?: string,
    sessionId?: string,
  ): Promise<ServiceSubmission[]> {
    const hotel = await this.findBySlug(hotelSlug);
    const activeStatuses: ServiceSubmissionStatus[] = ['draft', 'submitted', 'acknowledged', 'processing', 'sent', 'failed'];
    const where: any[] = [];
    if (sourceApiKeyId) {
      where.push({ hotelId: hotel.slug, sourceApiKeyId, status: In(activeStatuses) });
    }
    if (sessionId) {
      where.push({ hotelId: hotel.slug, sessionId, status: In(activeStatuses) });
    }
    if (where.length === 0) return [];

    const rows = await this.serviceSubmissionRepo.find({
      where,
      order: { createdAt: 'DESC' },
      relations: { service: true },
      take: 30,
    });
    const seen = new Set<string>();
    return rows
      .filter(item => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return this._isSubmissionStillRelevant(item);
      })
      .slice(0, 20);
  }

  async listRecentServiceSubmissionsForSource(
    hotelSlug: string,
    sourceApiKeyId?: string,
    sessionId?: string,
    endedSinceDays = 2,
  ): Promise<ServiceSubmission[]> {
    const hotel = await this.findBySlug(hotelSlug);
    if (!sourceApiKeyId && !sessionId) return [];

    const activeStatuses: ServiceSubmissionStatus[] = ['draft', 'submitted', 'acknowledged', 'processing', 'sent', 'failed'];
    const terminalStatuses: ServiceSubmissionStatus[] = ['completed', 'cancelled'];
    const endedSince = new Date(Date.now() - Math.max(1, endedSinceDays) * 24 * 60 * 60 * 1000);

    const query = this.serviceSubmissionRepo
      .createQueryBuilder('submission')
      .leftJoinAndSelect('submission.service', 'service')
      .where('submission.hotelId = :hotelId', { hotelId: hotel.slug })
      .andWhere(new Brackets(source => {
        if (sourceApiKeyId) source.orWhere('submission.sourceApiKeyId = :sourceApiKeyId', { sourceApiKeyId });
        if (sessionId) source.orWhere('submission.sessionId = :sessionId', { sessionId });
      }))
      .andWhere(new Brackets(status => {
        status.where('submission.status IN (:...activeStatuses)', { activeStatuses });
        status.orWhere('(submission.status IN (:...terminalStatuses) AND submission.updatedAt >= :endedSince)', {
          terminalStatuses,
          endedSince,
        });
      }))
      .orderBy('submission.updatedAt', 'DESC')
      .addOrderBy('submission.createdAt', 'DESC')
      .take(50);

    const rows = await query.getMany();
    const seen = new Set<string>();
    return rows.filter(item => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }

  async listStaffServiceInbox(hotelSlug: string, filter: StaffServiceInboxFilter = {}) {
    const hotel = await this.findBySlug(hotelSlug);
    const activeStatuses: ServiceSubmissionStatus[] = ['draft', 'submitted', 'acknowledged', 'processing', 'sent', 'failed'];
    const endedStatuses: ServiceSubmissionStatus[] = ['completed', 'cancelled'];
    const statusGroup = filter.statusGroup ?? 'active';
    const limit = Math.min(100, Math.max(1, Number(filter.limit ?? 50)));

    const query = this.serviceSubmissionRepo
      .createQueryBuilder('submission')
      .leftJoinAndSelect('submission.service', 'service')
      .where('submission.hotelId = :hotelId', { hotelId: hotel.slug })
      .orderBy('submission.updatedAt', 'DESC')
      .addOrderBy('submission.createdAt', 'DESC')
      .take(limit);

    if (statusGroup === 'active') {
      query.andWhere('submission.status IN (:...statuses)', { statuses: activeStatuses });
    } else if (statusGroup === 'ended') {
      query.andWhere('submission.status IN (:...statuses)', { statuses: endedStatuses });
    }

    const department = this._normalizeDepartment(filter.department);
    const rows = await query.getMany();
    return rows
      .map(submission => {
        const serviceDepartments = this._departmentsForService(submission.service);
        return {
          ...submission,
          staffDepartment: serviceDepartments[0] ?? 'all',
          staffDepartments: serviceDepartments,
          staffSla: this._staffSlaForSubmission(submission),
        };
      })
      .filter(item => department === 'all' || item.staffDepartments.includes(department));
  }

  async createServiceSubmission(data: Partial<ServiceSubmission>): Promise<ServiceSubmission> {
    const guestNote = this._extractGuestNote(data.payload ?? {}, data.service);
    const initialNote = this._appendInternalNote(data.internalNote, guestNote ? `Khách đặt: ${guestNote}` : undefined);
    const entity = this.serviceSubmissionRepo.create({
      hotelId: data.hotelId ?? '',
      serviceId: data.serviceId ?? '',
      conversationId: data.conversationId,
      lifecycleId: data.lifecycleId,
      sessionId: data.sessionId,
      sourceApiKeyId: data.sourceApiKeyId,
      sourceApiKeyLabel: data.sourceApiKeyLabel,
      sourceApiKeyType: data.sourceApiKeyType,
      status: data.status ?? 'submitted',
      payload: data.payload ?? {},
      response: data.response,
      internalNote: initialNote,
      error: data.error,
      submittedAt: data.submittedAt ?? new Date(),
    });
    return this.serviceSubmissionRepo.save(entity);
  }

  async updateServiceSubmissionStatus(
    hotelSlug: string,
    submissionId: string,
    status: ServiceSubmissionStatus,
    note?: string,
    actor?: Record<string, any>,
  ): Promise<ServiceSubmission> {
    const hotel = await this.findBySlug(hotelSlug);
    const submission = await this.serviceSubmissionRepo.findOne({
      where: { id: submissionId, hotelId: hotel.slug },
      relations: { service: true },
    });
    if (!submission) throw new NotFoundException(`Submission '${submissionId}' not found`);
    const previousStatus = submission.status;
    const previousNote = submission.internalNote;
    const previousAssignment = {
      assignedUserId: submission.assignedUserId ?? null,
      assignedUserName: submission.assignedUserName ?? null,
      assignedDepartmentKey: submission.assignedDepartmentKey ?? null,
    };
    const autoClaimed = this._autoClaimSubmission(submission, status, actor);
    submission.status = status;
    const cleanNote = note?.trim();
    if (cleanNote) {
      const actorLabel = this._actorLabel(actor);
      const statusLabel = this._statusLabel(status);
      submission.internalNote = this._appendInternalNote(
        submission.internalNote,
        `${actorLabel} chuyển sang ${statusLabel}: ${cleanNote}`,
      );
    }
    const saved = await this.serviceSubmissionRepo.save(submission);
    await this.addServiceSubmissionEvent(submission.id, `status.${status}`, {
      previousStatus,
      status,
      previousNote,
      note: cleanNote || null,
      actor,
      autoClaimed,
      previousAssignment: autoClaimed ? previousAssignment : undefined,
    });
    return saved;
  }

  async assignServiceSubmission(
    hotelSlug: string,
    submissionId: string,
    assignment: {
      assignedUserId?: string | null;
      assignedUserName?: string | null;
      assignedDepartmentKey?: string | null;
      note?: string;
    },
    actor?: Record<string, any>,
  ): Promise<ServiceSubmission> {
    const hotel = await this.findBySlug(hotelSlug);
    const submission = await this.serviceSubmissionRepo.findOne({
      where: { id: submissionId, hotelId: hotel.slug },
      relations: { service: true },
    });
    if (!submission) throw new NotFoundException(`Submission '${submissionId}' not found`);

    const previousAssignment = {
      assignedUserId: submission.assignedUserId ?? null,
      assignedUserName: submission.assignedUserName ?? null,
      assignedDepartmentKey: submission.assignedDepartmentKey ?? null,
    };
    const cleanUserId = assignment.assignedUserId?.trim() || null;
    const cleanUserName = assignment.assignedUserName?.trim() || null;
    const cleanDepartment = assignment.assignedDepartmentKey?.trim() || null;
    const cleanNote = assignment.note?.trim();
    const actorLabel = this._actorLabel(actor);

    (submission as any).assignedUserId = cleanUserId;
    (submission as any).assignedUserName = cleanUserName;
    (submission as any).assignedDepartmentKey = cleanDepartment;
    submission.assignedBy = actor;
    submission.assignedAt = new Date();
    submission.internalNote = this._appendInternalNote(
      submission.internalNote,
      cleanNote
        ? `${actorLabel} gán xử lý: ${cleanNote}`
        : `${actorLabel} gán xử lý`,
    );

    const saved = await this.serviceSubmissionRepo.save(submission);
    await this.addServiceSubmissionEvent(submission.id, 'assignment.updated', {
      previousAssignment,
      assignment: {
        assignedUserId: cleanUserId,
        assignedUserName: cleanUserName,
        assignedDepartmentKey: cleanDepartment,
      },
      note: cleanNote || null,
      actor,
    });
    return saved;
  }

  async handoverServiceSubmission(
    hotelSlug: string,
    submissionId: string,
    handover: {
      target?: ServiceHandoverTarget;
      assignedUserId?: string | null;
      assignedUserName?: string | null;
      assignedDepartmentKey?: string | null;
      note?: string;
    },
    actor?: Record<string, any>,
  ): Promise<ServiceSubmission> {
    const hotel = await this.findBySlug(hotelSlug);
    const submission = await this.serviceSubmissionRepo.findOne({
      where: { id: submissionId, hotelId: hotel.slug },
      relations: { service: true },
    });
    if (!submission) throw new NotFoundException(`Submission '${submissionId}' not found`);
    if (['completed', 'cancelled'].includes(submission.status)) {
      throw new BadRequestException('Cannot handover ended submission');
    }

    const target = handover.target ?? 'department_pool';
    const fallbackDepartment = submission.assignedDepartmentKey || this._departmentsForService(submission.service)[0] || null;
    const assignment = target === 'general_pool'
      ? { assignedUserId: null, assignedUserName: null, assignedDepartmentKey: null }
      : target === 'next_shift'
        ? { assignedUserId: null, assignedUserName: null, assignedDepartmentKey: fallbackDepartment }
        : {
          assignedUserId: handover.assignedUserId ?? null,
          assignedUserName: handover.assignedUserName ?? null,
          assignedDepartmentKey: handover.assignedDepartmentKey ?? fallbackDepartment,
        };
    const cleanNote = handover.note?.trim();
    const saved = await this.assignServiceSubmission(hotel.slug, submissionId, {
      ...assignment,
      note: cleanNote ? `Bàn giao ca: ${cleanNote}` : 'Bàn giao ca',
    }, actor);
    await this.addServiceSubmissionEvent(saved.id, 'handover.requested', {
      target,
      assignment,
      note: cleanNote || null,
      actor,
    });
    return saved;
  }

  async bulkAssignServiceSubmissions(
    hotelSlug: string,
    submissionIds: string[],
    assignment: {
      assignedUserId?: string | null;
      assignedUserName?: string | null;
      assignedDepartmentKey?: string | null;
      note?: string;
    },
    actor?: Record<string, any>,
  ): Promise<ServiceSubmission[]> {
    const ids = Array.from(new Set((submissionIds ?? []).map(id => id?.trim()).filter(Boolean)));
    if (!ids.length) return [];
    const updated: ServiceSubmission[] = [];
    for (const id of ids) {
      updated.push(await this.assignServiceSubmission(hotelSlug, id, assignment, actor));
    }
    return updated;
  }

  async cancelOwnServiceSubmission(
    hotelSlug: string,
    submissionId: string,
    sourceApiKeyId: string,
    reason?: string,
  ): Promise<ServiceSubmission> {
    const hotel = await this.findBySlug(hotelSlug);
    const submission = await this.serviceSubmissionRepo.findOne({
      where: { id: submissionId, hotelId: hotel.slug },
      relations: { service: true },
    });
    if (!submission) throw new NotFoundException(`Submission '${submissionId}' not found`);
    if (submission.sourceApiKeyId !== sourceApiKeyId) {
      throw new BadRequestException('Submission does not belong to this tablet');
    }
    if (submission.status !== 'submitted') {
      throw new BadRequestException('Only newly submitted requests can be cancelled');
    }
    const sla = submission.service?.metadata?.sla ?? {};
    if (sla.allowGuestCancelBeforeAck === false) {
      throw new BadRequestException('Guest cancellation is disabled for this service');
    }
    const previousStatus = submission.status;
    const previousNote = submission.internalNote;
    const cleanReason = reason?.trim();
    submission.status = 'cancelled';
    submission.internalNote = this._appendInternalNote(
      submission.internalNote,
      cleanReason ? `Khách hủy: ${cleanReason}` : 'Khách hủy từ tablet',
    );
    const saved = await this.serviceSubmissionRepo.save(submission);
    await this.addServiceSubmissionEvent(submission.id, 'status.cancelled', {
      previousStatus,
      status: 'cancelled',
      previousNote,
      note: cleanReason || null,
      reason: cleanReason || null,
      actor: { source: 'tablet', apiKeyId: sourceApiKeyId },
    });
    return saved;
  }

  async addServiceSubmissionEvent(submissionId: string, eventType: string, payload: Record<string, any> = {}): Promise<ServiceSubmissionEvent> {
    const entity = this.serviceSubmissionEventRepo.create({ submissionId, eventType, payload });
    return this.serviceSubmissionEventRepo.save(entity);
  }

  private _isSubmissionStillRelevant(submission: ServiceSubmission): boolean {
    const dueAt = this._parseSubmissionServiceTime(submission);
    if (!dueAt) return true;
    const graceMinutes = Number(submission.service?.metadata?.activeListGraceMin ?? 0);
    return dueAt.getTime() + graceMinutes * 60_000 >= Date.now();
  }

  private _parseSubmissionServiceTime(submission: ServiceSubmission): Date | null {
    const service = submission.service;
    const payload = submission.payload ?? {};
    const dateValue = this._getPayloadValueByRole(payload, service, 'service_date');
    const timeValue = this._getPayloadValueByRole(payload, service, 'service_time');
    if (!timeValue) return null;

    const timeText = String(timeValue);
    if (/^\d{4}-\d{2}-\d{2}T/.test(timeText)) {
      const parsed = new Date(timeText);
      return Number.isFinite(parsed.getTime()) ? parsed : null;
    }

    if (!/^\d{1,2}:\d{2}$/.test(timeText)) return null;
    const dateText = dateValue ? String(dateValue) : new Date(submission.submittedAt ?? submission.createdAt).toISOString().slice(0, 10);
    const parsed = new Date(`${dateText}T${timeText}:00`);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }

  private _getPayloadValueByRole(payload: Record<string, any>, service: ServiceRegistry | undefined, role: string): any {
    const field = service?.formSchema?.find(item => item?.role === role);
    if (field?.key && payload[field.key] !== undefined) return payload[field.key];
    const fallbackKeys: Record<string, string[]> = {
      service_date: ['serviceDate', 'date', 'bookingDate', 'pickupDate', 'tourDate'],
      service_time: ['serviceTime', 'time', 'bookingTime', 'pickupTime', 'tourTime'],
    };
    const fallbackKey = (fallbackKeys[role] ?? []).find(key => payload[key] !== undefined);
    return fallbackKey ? payload[fallbackKey] : undefined;
  }

  private _emptyReportMetric(label: string, key: string) {
    return {
      key,
      label,
      total: 0,
      submitted: 0,
      assigned: 0,
      unassigned: 0,
      open: 0,
      acknowledged: 0,
      processing: 0,
      completed: 0,
      cancelled: 0,
      failed: 0,
      slaBreached: 0,
      openSlaWarning: 0,
      openSlaOverdue: 0,
      responseTotalMs: 0,
      responseCount: 0,
      completionTotalMs: 0,
      completionCount: 0,
    };
  }

  private _ensureMetric(map: Map<string, any>, key: string, label: string) {
    const current = map.get(key);
    if (current) return current;
    const metric = this._emptyReportMetric(label, key);
    map.set(key, metric);
    return metric;
  }

  private _applyReportMetric(metric: any, submission: ServiceSubmission, hasSlaBreach: boolean, slaState?: string) {
    metric.total += 1;
    if (submission.status === 'submitted') metric.submitted += 1;
    if (submission.assignedUserId || submission.assignedDepartmentKey) metric.assigned += 1;
    else metric.unassigned += 1;
    if (!['completed', 'cancelled'].includes(submission.status)) metric.open += 1;
    if (submission.status === 'acknowledged') metric.acknowledged += 1;
    if (submission.status === 'processing' || submission.status === 'sent') metric.processing += 1;
    if (submission.status === 'completed') metric.completed += 1;
    if (submission.status === 'cancelled') metric.cancelled += 1;
    if (submission.status === 'failed') metric.failed += 1;
    if (hasSlaBreach) metric.slaBreached += 1;
    if (slaState === 'warning') metric.openSlaWarning += 1;
    if (slaState === 'overdue') metric.openSlaOverdue += 1;
  }

  private _applyReportTiming(metric: any, type: 'response' | 'completion', durationMs: number) {
    if (type === 'response') {
      metric.responseTotalMs += durationMs;
      metric.responseCount += 1;
      return;
    }
    metric.completionTotalMs += durationMs;
    metric.completionCount += 1;
  }

  private _departmentsForSubmission(submission: ServiceSubmission) {
    if (submission.assignedDepartmentKey) return [submission.assignedDepartmentKey];
    const serviceDepartments = this._departmentsForService(submission.service);
    return serviceDepartments.length ? serviceDepartments : ['all'];
  }

  private _autoClaimSubmission(submission: ServiceSubmission, status: ServiceSubmissionStatus, actor?: Record<string, any>) {
    const claimableStatuses: ServiceSubmissionStatus[] = ['acknowledged', 'processing', 'sent', 'completed', 'failed', 'cancelled'];
    const actorUserId = actor?.source === 'user' ? String(actor.userId ?? '').trim() : '';
    if (!actorUserId || submission.assignedUserId || !claimableStatuses.includes(status)) return false;
    submission.assignedUserId = actorUserId;
    submission.assignedUserName = this._actorLabel(actor);
    submission.assignedBy = actor;
    submission.assignedAt = new Date();
    return true;
  }

  private _firstHandledAt(submission: ServiceSubmission) {
    if (submission.assignedAt) return new Date(submission.assignedAt);
    if (submission.status !== 'submitted') return new Date(submission.updatedAt);
    return null;
  }

  private _reportPeriodKey(date: Date, groupBy: 'day' | 'month' | 'quarter') {
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    if (groupBy === 'month') return `${year}-${String(month).padStart(2, '0')}`;
    if (groupBy === 'quarter') return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
    return date.toISOString().slice(0, 10);
  }

  private _pickText(value: LocalizedText | undefined) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
  }

  private _extractGuestNote(payload: Record<string, any>, service?: ServiceRegistry): string {
    const value = this._getPayloadValueByRole(payload, service, 'guest_note');
    return value === undefined || value === null ? '' : String(value).trim();
  }

  private _appendInternalNote(current: string | undefined, line: string | undefined): string | undefined {
    const cleanLine = line?.trim();
    if (!cleanLine) return current;
    const timestamp = new Date().toISOString();
    return [current, `[${timestamp}] ${cleanLine}`].filter(Boolean).join('\n');
  }

  private _actorLabel(actor?: Record<string, any>): string {
    if (actor?.displayName) return String(actor.displayName);
    if (actor?.username) return String(actor.username);
    if (actor?.source === 'tablet') return 'Khách';
    if (actor?.source === 'admin') return 'Admin';
    if (actor?.source) return String(actor.source);
    return 'Hệ thống';
  }

  private _statusLabel(status: ServiceSubmissionStatus): string {
    const labels: Record<ServiceSubmissionStatus, string> = {
      draft: 'Nháp',
      submitted: 'Mới gửi',
      acknowledged: 'Đã nhận',
      processing: 'Đang xử lý',
      completed: 'Hoàn tất',
      sent: 'Đã gửi đi',
      failed: 'Lỗi',
      cancelled: 'Đã hủy',
    };
    return labels[status] ?? status;
  }

  private defaultServiceCatalogs(): Partial<ServiceCatalog>[] {
    const commonMetadata = {
      sla: {
        enabled: true,
        responseDueMin: 10,
        warningBeforeServiceMin: 30,
        urgentBeforeServiceMin: 10,
        overdueAfterServiceMin: 0,
        allowGuestCancelBeforeAck: true,
        showToGuest: true,
      },
    };
    return [
      {
        serviceKey: 'housekeeping',
        departmentKey: 'housekeeping',
        name: { vi: 'Dọn phòng / Housekeeping', en: 'Housekeeping' },
        description: { vi: 'Yêu cầu dọn phòng hoặc bổ sung vật dụng.', en: 'Room cleaning or amenity request.' },
        icon: '🧹',
        groupKey: 'room',
        priority: 100,
        defaultTriggers: ['dọn phòng', 'housekeeping', 'clean room'],
        defaultCta: { type: 'form', label: { vi: 'Gửi yêu cầu dọn phòng', en: 'Request housekeeping' }, icon: '🧹' },
        defaultFormSchema: [
          { key: 'guestName', role: 'guest_name', label: { vi: 'Tên khách', en: 'Guest name' }, type: 'text', required: true, order: 1 },
          { key: 'roomNumber', role: 'room_number', label: { vi: 'Số phòng', en: 'Room number' }, type: 'text', required: true, order: 2 },
          { key: 'serviceTime', role: 'service_time', label: { vi: 'Giờ mong muốn', en: 'Preferred time' }, type: 'time', required: false, order: 3 },
          { key: 'note', role: 'guest_note', label: { vi: 'Ghi chú', en: 'Note' }, type: 'textarea', required: false, order: 4 },
        ],
        defaultMetadata: commonMetadata,
        statusWorkflowKey: 'service_submission',
      },
      {
        serviceKey: 'maintenance_issue',
        departmentKey: 'maintenance',
        name: { vi: 'Báo lỗi / Bảo trì phòng', en: 'Maintenance issue' },
        description: { vi: 'Báo lỗi thiết bị hoặc sự cố trong phòng.', en: 'Report room equipment or maintenance issues.' },
        icon: '🛠️',
        groupKey: 'room',
        priority: 90,
        defaultTriggers: ['báo lỗi', 'bảo trì', 'hỏng', 'maintenance'],
        defaultCta: { type: 'form', label: { vi: 'Báo lỗi phòng', en: 'Report issue' }, icon: '🛠️' },
        defaultFormSchema: [
          { key: 'guestName', role: 'guest_name', label: { vi: 'Tên khách', en: 'Guest name' }, type: 'text', required: true, order: 1 },
          { key: 'roomNumber', role: 'room_number', label: { vi: 'Số phòng', en: 'Room number' }, type: 'text', required: true, order: 2 },
          { key: 'issueType', label: { vi: 'Loại sự cố', en: 'Issue type' }, type: 'select', required: true, order: 3, options: [
            { value: 'electricity', label: { vi: 'Điện', en: 'Electricity' } },
            { value: 'water', label: { vi: 'Nước', en: 'Water' } },
            { value: 'air_conditioner', label: { vi: 'Điều hòa', en: 'Air conditioner' } },
            { value: 'other', label: { vi: 'Khác', en: 'Other' } },
          ] },
          { key: 'note', role: 'guest_note', label: { vi: 'Mô tả lỗi', en: 'Issue description' }, type: 'textarea', required: true, order: 4 },
        ],
        defaultMetadata: { ...commonMetadata, sla: { ...commonMetadata.sla, responseDueMin: 5 } },
        statusWorkflowKey: 'service_submission',
      },
      {
        serviceKey: 'airport_transfer',
        departmentKey: 'bell',
        name: { vi: 'Đưa đón sân bay', en: 'Airport transfer' },
        description: { vi: 'Đăng ký xe đưa đón sân bay.', en: 'Airport transfer request.' },
        icon: '🚕',
        groupKey: 'transport',
        priority: 80,
        defaultTriggers: ['đưa đón sân bay', 'đặt xe sân bay', 'airport transfer', 'airport pickup'],
        defaultCta: { type: 'form', label: { vi: 'Đặt xe sân bay', en: 'Book airport transfer' }, icon: '🚕' },
        defaultFormSchema: [
          { key: 'guestName', role: 'guest_name', label: { vi: 'Tên khách', en: 'Guest name' }, type: 'text', required: true, order: 1 },
          { key: 'phone', role: 'guest_phone', label: { vi: 'Số điện thoại', en: 'Phone number' }, type: 'phone', required: true, order: 2 },
          { key: 'serviceDate', role: 'service_date', label: { vi: 'Ngày đón', en: 'Pickup date' }, type: 'date', required: true, order: 3 },
          { key: 'serviceTime', role: 'service_time', label: { vi: 'Giờ đón', en: 'Pickup time' }, type: 'time', required: true, order: 4 },
          { key: 'note', role: 'guest_note', label: { vi: 'Ghi chú', en: 'Note' }, type: 'textarea', required: false, order: 5 },
        ],
        defaultMetadata: commonMetadata,
        statusWorkflowKey: 'service_submission',
      },
      {
        serviceKey: 'spa_massage',
        departmentKey: 'frontdesk',
        name: { vi: 'Spa / Massage', en: 'Spa / Massage' },
        description: { vi: 'Đặt lịch spa hoặc massage.', en: 'Spa or massage booking.' },
        icon: '💆',
        groupKey: 'wellness',
        priority: 70,
        defaultTriggers: ['spa', 'massage', 'mát xa'],
        defaultCta: { type: 'form', label: { vi: 'Đặt lịch spa', en: 'Book spa' }, icon: '💆' },
        defaultFormSchema: [
          { key: 'guestName', role: 'guest_name', label: { vi: 'Tên khách', en: 'Guest name' }, type: 'text', required: true, order: 1 },
          { key: 'roomNumber', role: 'room_number', label: { vi: 'Số phòng', en: 'Room number' }, type: 'text', required: false, order: 2 },
          { key: 'serviceDate', role: 'service_date', label: { vi: 'Ngày', en: 'Date' }, type: 'date', required: true, order: 3 },
          { key: 'serviceTime', role: 'service_time', label: { vi: 'Giờ', en: 'Time' }, type: 'time', required: true, order: 4 },
          { key: 'note', role: 'guest_note', label: { vi: 'Ghi chú', en: 'Note' }, type: 'textarea', required: false, order: 5 },
        ],
        defaultMetadata: commonMetadata,
        statusWorkflowKey: 'service_submission',
      },
      {
        serviceKey: 'restaurant_reservation',
        departmentKey: 'restaurant',
        name: { vi: 'Đặt bàn nhà hàng', en: 'Restaurant reservation' },
        description: { vi: 'Đặt bàn tại nhà hàng.', en: 'Restaurant table reservation.' },
        icon: '🍽️',
        groupKey: 'restaurant',
        priority: 60,
        defaultTriggers: ['đặt bàn', 'reservation', 'restaurant reservation'],
        defaultCta: { type: 'form', label: { vi: 'Đặt bàn', en: 'Reserve table' }, icon: '🍽️' },
        defaultFormSchema: [
          { key: 'guestName', role: 'guest_name', label: { vi: 'Tên khách', en: 'Guest name' }, type: 'text', required: true, order: 1 },
          { key: 'quantity', role: 'quantity', label: { vi: 'Số khách', en: 'Guests' }, type: 'number', required: true, order: 2 },
          { key: 'serviceDate', role: 'service_date', label: { vi: 'Ngày', en: 'Date' }, type: 'date', required: true, order: 3 },
          { key: 'serviceTime', role: 'service_time', label: { vi: 'Giờ', en: 'Time' }, type: 'time', required: true, order: 4 },
          { key: 'note', role: 'guest_note', label: { vi: 'Ghi chú', en: 'Note' }, type: 'textarea', required: false, order: 5 },
        ],
        defaultMetadata: commonMetadata,
        statusWorkflowKey: 'service_submission',
      },
      {
        serviceKey: 'laundry_service',
        departmentKey: 'housekeeping',
        name: { vi: 'Giặt là', en: 'Laundry' },
        description: { vi: 'Yêu cầu giặt là.', en: 'Laundry request.' },
        icon: '🧺',
        groupKey: 'room',
        priority: 50,
        defaultTriggers: ['giặt là', 'laundry'],
        // Q37: một quy trình duy nhất là order giặt là; dịch vụ này mở thẳng mini-app, không dùng form.
        defaultCta: { type: 'mini_app', appKey: 'laundry', label: { vi: 'Gửi đồ giặt', en: 'Request laundry' }, icon: '🧺' },
        defaultFormSchema: [
          { key: 'guestName', role: 'guest_name', label: { vi: 'Tên khách', en: 'Guest name' }, type: 'text', required: true, order: 1 },
          { key: 'roomNumber', role: 'room_number', label: { vi: 'Số phòng', en: 'Room number' }, type: 'text', required: true, order: 2 },
          { key: 'serviceTime', role: 'service_time', label: { vi: 'Giờ nhận đồ', en: 'Pickup time' }, type: 'time', required: false, order: 3 },
          { key: 'note', role: 'guest_note', label: { vi: 'Ghi chú', en: 'Note' }, type: 'textarea', required: false, order: 4 },
        ],
        defaultMetadata: commonMetadata,
        statusWorkflowKey: 'service_submission',
      },
      {
        serviceKey: 'tour_booking',
        departmentKey: 'frontdesk',
        name: { vi: 'Đặt tour / Du lịch', en: 'Tour booking' },
        description: { vi: 'Đăng ký tư vấn tour du lịch.', en: 'Tour booking or travel consultation.' },
        icon: '🧭',
        groupKey: 'travel',
        priority: 40,
        defaultTriggers: ['du lịch', 'tour', 'travel', 'trip', 'tham quan'],
        defaultCta: { type: 'form', label: { vi: 'Tư vấn tour', en: 'Request tour' }, icon: '🧭' },
        defaultFormSchema: [
          { key: 'guestName', role: 'guest_name', label: { vi: 'Tên khách', en: 'Guest name' }, type: 'text', required: true, order: 1 },
          { key: 'quantity', role: 'quantity', label: { vi: 'Số người', en: 'Guests' }, type: 'number', required: false, order: 2 },
          { key: 'serviceDate', role: 'service_date', label: { vi: 'Ngày đi dự kiến', en: 'Expected date' }, type: 'date', required: false, order: 3 },
          { key: 'note', role: 'guest_note', label: { vi: 'Nhu cầu', en: 'Request' }, type: 'textarea', required: false, order: 4 },
        ],
        defaultMetadata: commonMetadata,
        statusWorkflowKey: 'service_submission',
      },
    ];
  }

  private defaultStatusCatalogs(): Partial<StatusCatalog>[] {
    return [
      { domain: 'service_submission', value: 'draft', label: { vi: 'Nháp', en: 'Draft' }, group: 'active', terminal: false, priority: 0 },
      { domain: 'service_submission', value: 'submitted', label: { vi: 'Mới gửi', en: 'Submitted' }, group: 'active', terminal: false, priority: 10 },
      { domain: 'service_submission', value: 'acknowledged', label: { vi: 'Đã nhận', en: 'Acknowledged' }, group: 'active', terminal: false, priority: 20 },
      { domain: 'service_submission', value: 'processing', label: { vi: 'Đang xử lý', en: 'Processing' }, group: 'active', terminal: false, priority: 30 },
      { domain: 'service_submission', value: 'sent', label: { vi: 'Đã gửi đi', en: 'Sent' }, group: 'active', terminal: false, priority: 40 },
      { domain: 'service_submission', value: 'completed', label: { vi: 'Hoàn tất', en: 'Completed' }, group: 'ended', terminal: true, priority: 90 },
      { domain: 'service_submission', value: 'cancelled', label: { vi: 'Đã hủy', en: 'Cancelled' }, group: 'ended', terminal: true, priority: 95 },
      { domain: 'service_submission', value: 'failed', label: { vi: 'Lỗi', en: 'Failed' }, group: 'error', terminal: false, priority: 99 },
      // `draft` của food_order = order đầu của bàn chưa mở, chờ staff xác nhận (T2).
      { domain: 'food_order', value: 'draft', label: { vi: 'Chờ xác nhận', en: 'Awaiting confirmation' }, group: 'active', terminal: false, priority: 0 },
      { domain: 'food_order', value: 'submitted', label: { vi: 'Mới gửi', en: 'Submitted' }, group: 'active', terminal: false, priority: 10 },
      { domain: 'food_order', value: 'accepted', label: { vi: 'Đã nhận', en: 'Accepted' }, group: 'active', terminal: false, priority: 20 },
      { domain: 'food_order', value: 'preparing', label: { vi: 'Đang chuẩn bị', en: 'Preparing' }, group: 'active', terminal: false, priority: 30 },
      { domain: 'food_order', value: 'ready', label: { vi: 'Sẵn sàng', en: 'Ready' }, group: 'active', terminal: false, priority: 40 },
      { domain: 'food_order', value: 'served', label: { vi: 'Đã phục vụ', en: 'Served' }, group: 'active', terminal: false, priority: 50 },
      { domain: 'food_order', value: 'completed', label: { vi: 'Hoàn thành', en: 'Completed' }, group: 'ended', terminal: true, priority: 90 },
      { domain: 'food_order', value: 'cancelled', label: { vi: 'Đã hủy', en: 'Cancelled' }, group: 'ended', terminal: true, priority: 95 },
      { domain: 'maintenance_ticket', value: 'submitted', label: { vi: 'Mới báo lỗi', en: 'Submitted' }, group: 'active', terminal: false, priority: 10, metadata: { stage: 'triage', allowedTo: ['triaged', 'accepted', 'cancelled', 'duplicate'] } },
      { domain: 'maintenance_ticket', value: 'triaged', label: { vi: 'Đã phân loại', en: 'Triaged' }, group: 'active', terminal: false, priority: 20, metadata: { stage: 'triage', allowedTo: ['accepted', 'inspection_started', 'inspecting', 'cancelled', 'duplicate'] } },
      { domain: 'maintenance_ticket', value: 'accepted', label: { vi: 'Đã nhận xử lý', en: 'Accepted' }, group: 'active', terminal: false, priority: 30, metadata: { stage: 'triage', allowedTo: ['inspection_started', 'inspecting', 'cannot_access_room', 'on_hold', 'cancelled'] } },
      { domain: 'maintenance_ticket', value: 'inspection_started', label: { vi: 'Bắt đầu kiểm tra', en: 'Inspection started' }, group: 'active', terminal: false, priority: 35, metadata: { stage: 'inspection', allowedTo: ['inspecting', 'inspected', 'cannot_access_room', 'on_hold'] } },
      { domain: 'maintenance_ticket', value: 'inspecting', label: { vi: 'Đang kiểm tra', en: 'Inspecting' }, group: 'active', terminal: false, priority: 40, metadata: { stage: 'inspection', allowedTo: ['inspected', 'approval_required', 'repair_started', 'waiting_parts', 'external_vendor_required', 'cannot_access_room', 'on_hold'] } },
      { domain: 'maintenance_ticket', value: 'inspected', label: { vi: 'Đã kiểm tra', en: 'Inspected' }, group: 'active', terminal: false, priority: 45, metadata: { stage: 'inspection', allowedTo: ['approval_required', 'approved', 'repair_started', 'waiting_parts', 'external_vendor_required', 'on_hold'] } },
      { domain: 'maintenance_ticket', value: 'approval_required', label: { vi: 'Cần duyệt chi phí', en: 'Approval required' }, group: 'active', terminal: false, priority: 50, metadata: { stage: 'approval', allowedTo: ['approved', 'rejected'] } },
      { domain: 'maintenance_ticket', value: 'approved', label: { vi: 'Đã duyệt', en: 'Approved' }, group: 'active', terminal: false, priority: 55, metadata: { stage: 'approval', allowedTo: ['repair_started', 'waiting_parts', 'external_vendor_required'] } },
      { domain: 'maintenance_ticket', value: 'rejected', label: { vi: 'Từ chối duyệt', en: 'Rejected' }, group: 'active', terminal: false, priority: 56, metadata: { stage: 'approval', allowedTo: ['inspecting', 'inspected', 'on_hold', 'cancelled'] } },
      { domain: 'maintenance_ticket', value: 'waiting_parts', label: { vi: 'Chờ vật tư/nhà cung cấp', en: 'Waiting parts/vendor' }, group: 'active', terminal: false, priority: 60, metadata: { stage: 'parts', allowedTo: ['repair_started', 'fixing', 'external_vendor_required', 'on_hold'] } },
      { domain: 'maintenance_ticket', value: 'external_vendor_required', label: { vi: 'Cần nhà cung cấp', en: 'External vendor required' }, group: 'active', terminal: false, priority: 62, metadata: { stage: 'parts', allowedTo: ['waiting_parts', 'repair_started', 'fixing', 'on_hold'] } },
      { domain: 'maintenance_ticket', value: 'repair_started', label: { vi: 'Bắt đầu sửa', en: 'Repair started' }, group: 'active', terminal: false, priority: 65, metadata: { stage: 'repair', allowedTo: ['fixing', 'waiting_parts', 'on_hold'] } },
      { domain: 'maintenance_ticket', value: 'fixing', label: { vi: 'Đang sửa', en: 'Fixing' }, group: 'active', terminal: false, priority: 70, metadata: { stage: 'repair', allowedTo: ['repaired', 'resolved', 'waiting_parts', 'on_hold'] } },
      { domain: 'maintenance_ticket', value: 'repaired', label: { vi: 'Đã sửa', en: 'Repaired' }, group: 'active', terminal: false, priority: 75, metadata: { stage: 'repair', allowedTo: ['verification_required', 'resolved', 'verified'] } },
      { domain: 'maintenance_ticket', value: 'resolved', label: { vi: 'Đã xử lý', en: 'Resolved' }, group: 'active', terminal: false, priority: 80, metadata: { stage: 'verification', allowedTo: ['verification_required', 'verified', 'completed'] } },
      { domain: 'maintenance_ticket', value: 'verification_required', label: { vi: 'Chờ nghiệm thu', en: 'Verification required' }, group: 'active', terminal: false, priority: 82, metadata: { stage: 'verification', allowedTo: ['verified', 'fixing', 'on_hold'] } },
      { domain: 'maintenance_ticket', value: 'verified', label: { vi: 'Đã nghiệm thu', en: 'Verified' }, group: 'active', terminal: false, priority: 85, metadata: { stage: 'verification', allowedTo: ['completed'] } },
      { domain: 'maintenance_ticket', value: 'cannot_access_room', label: { vi: 'Chưa vào được phòng', en: 'Cannot access room' }, group: 'active', terminal: false, priority: 88, metadata: { stage: 'inspection', allowedTo: ['inspection_started', 'inspecting', 'on_hold', 'cancelled'] } },
      { domain: 'maintenance_ticket', value: 'on_hold', label: { vi: 'Tạm dừng', en: 'On hold' }, group: 'active', terminal: false, priority: 89, metadata: { stage: 'general', allowedTo: ['triaged', 'accepted', 'inspecting', 'waiting_parts', 'repair_started', 'fixing', 'cancelled'] } },
      { domain: 'maintenance_ticket', value: 'completed', label: { vi: 'Hoàn tất', en: 'Completed' }, group: 'ended', terminal: true, priority: 90, metadata: { stage: 'completion', allowedTo: [] } },
      { domain: 'maintenance_ticket', value: 'cancelled', label: { vi: 'Đã hủy', en: 'Cancelled' }, group: 'ended', terminal: true, priority: 95, metadata: { stage: 'completion', allowedTo: [] } },
      { domain: 'maintenance_ticket', value: 'duplicate', label: { vi: 'Ticket trùng', en: 'Duplicate' }, group: 'ended', terminal: true, priority: 96, metadata: { stage: 'completion', allowedTo: [] } },
      { domain: 'transport_request', value: 'submitted', label: { vi: 'Mới gửi', en: 'Submitted' }, group: 'active', terminal: false, priority: 10, metadata: { stage: 'intake', allowedTo: ['checking', 'cancelled'] } },
      { domain: 'transport_request', value: 'checking', label: { vi: 'Đang kiểm tra', en: 'Checking' }, group: 'active', terminal: false, priority: 20, metadata: { stage: 'quote', allowedTo: ['quote_pending', 'quoted', 'cancelled'] } },
      { domain: 'transport_request', value: 'quote_pending', label: { vi: 'Chờ báo giá', en: 'Quote pending' }, group: 'active', terminal: false, priority: 30, metadata: { stage: 'quote', allowedTo: ['quoted', 'cancelled'] } },
      { domain: 'transport_request', value: 'quoted', label: { vi: 'Đã báo giá', en: 'Quoted' }, group: 'active', terminal: false, priority: 40, metadata: { stage: 'guest_decision', allowedTo: ['guest_confirmed', 'quote_rejected', 'quote_pending', 'cancelled'] } },
      { domain: 'transport_request', value: 'quote_rejected', label: { vi: 'Khách chưa đồng ý giá', en: 'Quote rejected' }, group: 'active', terminal: false, priority: 45, metadata: { stage: 'guest_decision', allowedTo: ['quote_pending', 'cancelled'] } },
      { domain: 'transport_request', value: 'guest_confirmed', label: { vi: 'Khách xác nhận', en: 'Guest confirmed' }, group: 'active', terminal: false, priority: 50, metadata: { stage: 'booking', allowedTo: ['partner_confirmed', 'cancelled'] } },
      { domain: 'transport_request', value: 'partner_confirmed', label: { vi: 'Nhà xe xác nhận', en: 'Partner confirmed' }, group: 'active', terminal: false, priority: 60, metadata: { stage: 'booking', allowedTo: ['scheduled', 'cancelled'] } },
      { domain: 'transport_request', value: 'scheduled', label: { vi: 'Đã lên lịch', en: 'Scheduled' }, group: 'active', terminal: false, priority: 70, metadata: { stage: 'service', allowedTo: ['in_progress', 'completed', 'cancelled', 'no_show'] } },
      { domain: 'transport_request', value: 'in_progress', label: { vi: 'Đang phục vụ', en: 'In progress' }, group: 'active', terminal: false, priority: 80, metadata: { stage: 'service', allowedTo: ['completed', 'cancelled', 'no_show'] } },
      { domain: 'transport_request', value: 'completed', label: { vi: 'Hoàn thành', en: 'Completed' }, group: 'ended', terminal: true, priority: 90, metadata: { stage: 'completion', allowedTo: [] } },
      { domain: 'transport_request', value: 'cancelled', label: { vi: 'Đã hủy', en: 'Cancelled' }, group: 'ended', terminal: true, priority: 95, metadata: { stage: 'completion', allowedTo: [] } },
      { domain: 'transport_request', value: 'no_show', label: { vi: 'Khách không xuất hiện', en: 'No-show' }, group: 'ended', terminal: true, priority: 96, metadata: { stage: 'completion', allowedTo: [] } },
      // laundry_order: chỉ đi tiến (đợt 2a laundry); `allowedTo` dùng cho staff/admin chọn bước tiếp.
      { domain: 'laundry_order', value: 'submitted', label: { vi: 'Mới gửi', en: 'Submitted' }, group: 'active', terminal: false, priority: 10, metadata: { stage: 'intake', allowedTo: ['accepted', 'inspected', 'processing', 'ready', 'delivered', 'completed', 'cancelled'] } },
      { domain: 'laundry_order', value: 'accepted', label: { vi: 'Đã nhận yêu cầu', en: 'Accepted' }, group: 'active', terminal: false, priority: 20, metadata: { stage: 'pickup', allowedTo: ['inspected', 'processing', 'ready', 'delivered', 'completed', 'cancelled'] } },
      // Đợt 2c: chờ khách xác nhận giá mới sau kiểm đồ (Q32). Chỉ vào qua bước kiểm đồ; staff chỉ huỷ được.
      { domain: 'laundry_order', value: 'awaiting_guest', label: { vi: 'Chờ khách xác nhận giá', en: 'Awaiting guest approval' }, group: 'active', terminal: false, priority: 25, metadata: { stage: 'inspection', allowedTo: ['cancelled'], systemOnly: true } },
      { domain: 'laundry_order', value: 'inspected', label: { vi: 'Đã lấy & kiểm đồ', en: 'Picked up & checked' }, group: 'active', terminal: false, priority: 30, metadata: { stage: 'inspection', allowedTo: ['processing', 'ready', 'delivered', 'completed', 'cancelled'] } },
      { domain: 'laundry_order', value: 'processing', label: { vi: 'Đang giặt', en: 'Processing' }, group: 'active', terminal: false, priority: 40, metadata: { stage: 'processing', allowedTo: ['ready', 'delivered', 'completed', 'cancelled'] } },
      { domain: 'laundry_order', value: 'ready', label: { vi: 'Giặt xong', en: 'Ready' }, group: 'active', terminal: false, priority: 50, metadata: { stage: 'processing', allowedTo: ['delivered', 'completed', 'cancelled'] } },
      { domain: 'laundry_order', value: 'delivered', label: { vi: 'Đã trả đồ', en: 'Delivered' }, group: 'active', terminal: false, priority: 60, metadata: { stage: 'delivery', allowedTo: ['completed', 'cancelled'] } },
      { domain: 'laundry_order', value: 'completed', label: { vi: 'Hoàn tất', en: 'Completed' }, group: 'ended', terminal: true, priority: 90, metadata: { stage: 'completion', allowedTo: [] } },
      { domain: 'laundry_order', value: 'cancelled', label: { vi: 'Đã hủy', en: 'Cancelled' }, group: 'ended', terminal: true, priority: 95, metadata: { stage: 'completion', allowedTo: [] } },
      { domain: 'lost_found_case', value: 'reported', label: { vi: 'Mới báo', en: 'Reported' }, group: 'active', terminal: false, priority: 10, metadata: { stage: 'intake', allowedTo: ['searching', 'pending_guest_info', 'cancelled'] } },
      { domain: 'lost_found_case', value: 'searching', label: { vi: 'Đang tìm kiếm', en: 'Searching' }, group: 'active', terminal: false, priority: 20, metadata: { stage: 'search', allowedTo: ['found', 'matched', 'not_found', 'pending_guest_info', 'dormant', 'cancelled'] } },
      { domain: 'lost_found_case', value: 'pending_guest_info', label: { vi: 'Chờ thêm thông tin khách', en: 'Pending guest info' }, group: 'active', terminal: false, priority: 25, metadata: { stage: 'intake', allowedTo: ['searching', 'cancelled'] } },
      { domain: 'lost_found_case', value: 'not_found', label: { vi: 'Chưa tìm thấy', en: 'Not found' }, group: 'active', terminal: false, priority: 35, metadata: { stage: 'follow_up', allowedTo: ['reopened', 'dormant', 'found', 'archived'] } },
      { domain: 'lost_found_case', value: 'dormant', label: { vi: 'Theo dõi dài hạn', en: 'Dormant' }, group: 'active', terminal: false, priority: 45, metadata: { stage: 'follow_up', allowedTo: ['reopened', 'found', 'archived'] } },
      { domain: 'lost_found_case', value: 'reopened', label: { vi: 'Mở lại', en: 'Reopened' }, group: 'active', terminal: false, priority: 50, metadata: { stage: 'search', allowedTo: ['searching', 'found', 'not_found', 'dormant'] } },
      { domain: 'lost_found_case', value: 'found', label: { vi: 'Đã tìm thấy', en: 'Found' }, group: 'active', terminal: false, priority: 60, metadata: { stage: 'match', allowedTo: ['matched', 'return_scheduled', 'archived'] } },
      { domain: 'lost_found_case', value: 'matched', label: { vi: 'Đã khớp với khách', en: 'Matched' }, group: 'active', terminal: false, priority: 70, metadata: { stage: 'return', allowedTo: ['return_scheduled', 'returned', 'archived'] } },
      { domain: 'lost_found_case', value: 'return_scheduled', label: { vi: 'Đã hẹn trả', en: 'Return scheduled' }, group: 'active', terminal: false, priority: 80, metadata: { stage: 'return', allowedTo: ['returned', 'archived'] } },
      { domain: 'lost_found_case', value: 'returned', label: { vi: 'Đã trả khách', en: 'Returned' }, group: 'ended', terminal: true, priority: 90, metadata: { stage: 'completion', allowedTo: [] } },
      { domain: 'lost_found_case', value: 'archived', label: { vi: 'Lưu hồ sơ', en: 'Archived' }, group: 'ended', terminal: true, priority: 95, metadata: { stage: 'completion', allowedTo: [] } },
      { domain: 'lost_found_case', value: 'cancelled', label: { vi: 'Đã hủy', en: 'Cancelled' }, group: 'ended', terminal: true, priority: 96, metadata: { stage: 'completion', allowedTo: [] } },
    ];
  }

  private defaultMiniAppCatalogs(): Partial<MiniAppCatalog>[] {
    return [
      {
        appKey: 'food_order',
        name: { vi: 'Đặt món', en: 'Food order' },
        description: { vi: 'Mini app đặt món theo bàn, phòng hoặc khách online.', en: 'Food ordering mini app for table, room or online guests.' },
        icon: '🍽️',
        route: '',
        url: 'http://localhost:5175',
        launchMode: 'iframe',
        openMode: 'modal',
        supportsIframe: true,
        allowedOrigins: ['http://localhost:5175'],
        groupKey: 'restaurant',
        enabled: true,
        priority: 100,
        triggerKeywords: ['đặt món', 'gọi món', 'đặt đồ ăn', 'order food', 'food order'],
        intentKeys: ['food_order', 'restaurant_order'],
        fallbackText: { vi: 'Hiện chưa mở được app đặt món. Quý khách vui lòng thử lại sau.', en: 'Food ordering is not available right now. Please try again later.' },
        routingPriority: 1,
        statusDomain: 'food_order',
        statusWorkflowKey: 'food_order',
        departmentKey: 'restaurant',
        departmentKeys: ['restaurant'],
        assignmentMode: 'pool',
        defaultAssigneePolicy: { mode: 'department_pool', departmentKeys: ['restaurant'] },
        terminalStatuses: ['completed', 'cancelled'],
        cancelableStatuses: ['draft', 'submitted'],
        paymentStatuses: ['unpaid', 'partially_paid', 'paid', 'refunded', 'voided'],
        sla: {
          draft: { responseDueMin: 3 },
          submitted: { responseDueMin: 3 },
          accepted: { nextStepDueMin: 5 },
          preparing: { nextStepDueMin: 20 },
          ready: { nextStepDueMin: 5 },
          served: { paymentReminderMin: 30 },
        },
        notificationRules: {
          events: ['order.created', 'order.status_changed', 'payment.created'],
          channels: ['telegram'],
          escalation: { overdueMin: 5 },
        },
        escalationRules: {
          unassigned: { afterMin: 3, notifyDepartments: ['restaurant'] },
          overdue: { afterMin: 5, notifyDepartments: ['restaurant', 'frontdesk'] },
        },
        permissions: {
          guestScopes: ['miniapp:food_order:create', 'miniapp:food_order:read'],
          staffScopes: ['miniapp:food_order:read', 'miniapp:food_order:status:update'],
          adminScopes: ['miniapp:food_order:manage', 'miniapp:food_order:payment:update'],
        },
        requiredScopes: {
          guest: ['miniapp:food_order:create', 'miniapp:food_order:read'],
          staff: ['miniapp:food_order:read', 'miniapp:food_order:status:update'],
          admin: ['miniapp:food_order:manage', 'miniapp:food_order:payment:update'],
        },
        contextSchema: {
          required: ['hotelId', 'apiKeyId', 'sessionId', 'preferredLang'],
          optional: ['roomNumber', 'tableCode', 'displayLabel'],
        },
        eventSchema: {
          events: ['miniapp.ready', 'miniapp.error', 'food_order.submitted', 'food_order.cancelled', 'food_order.status.updated', 'food_order.payment.updated', 'food_order.completed'],
        },
        inboxMapping: {
          source: 'food_orders',
          sourceApiKeyPath: 'metadata.sourceApiKeyId',
          sessionPath: 'metadata.sessionId',
          statusPath: 'status',
          paymentStatusPath: 'paymentStatus',
        },
        payment: {
          enabled: true,
          targetType: 'dining_session',
          supportsVietQR: true,
          manualFallback: true,
          currency: 'VND',
        },
        ui: {
          quickActionLabel: { vi: 'Đặt món', en: 'Order food' },
          ctaLabel: { vi: 'Mở đặt món', en: 'Open food order' },
          emptyText: { vi: 'Chưa có order nào.', en: 'No orders yet.' },
          visibility: ['tablet', 'staff', 'admin'],
          displayOrder: 10,
        },
        metadata: { appType: 'restaurant', supportsGuestCancel: true, supportsBill: true },
      },
      {
        appKey: 'laundry',
        name: { vi: 'Giặt là', en: 'Laundry' },
        description: { vi: 'Mini app đặt dịch vụ giặt là theo phòng.', en: 'Laundry ordering mini app for room guests.' },
        icon: '🧺',
        route: '',
        url: 'http://localhost:5176',
        launchMode: 'iframe',
        openMode: 'modal',
        supportsIframe: true,
        allowedOrigins: ['http://localhost:5176'],
        groupKey: 'guest_service',
        enabled: true,
        priority: 90,
        triggerKeywords: ['giặt là', 'giặt đồ', 'giặt quần áo', 'laundry', 'wash clothes'],
        intentKeys: ['laundry_order', 'guest_laundry'],
        fallbackText: { vi: 'Hiện chưa mở được app giặt là. Quý khách vui lòng thử lại sau.', en: 'Laundry ordering is not available right now. Please try again later.' },
        routingPriority: 1,
        statusDomain: 'laundry_order',
        statusWorkflowKey: 'laundry_order',
        departmentKey: 'housekeeping',
        departmentKeys: ['housekeeping'],
        assignmentMode: 'pool',
        defaultAssigneePolicy: { mode: 'department_pool', departmentKeys: ['housekeeping'] },
        terminalStatuses: ['completed', 'cancelled'],
        cancelableStatuses: ['submitted'],
        // Đợt 2b: tính từ sổ giao dịch (`summarizeLedger`).
        paymentStatuses: ['unpaid', 'partial', 'paid', 'room_charged', 'refund_due', 'refunded', 'voided'],
        sla: {
          submitted: { responseDueMin: 5 },
          accepted: { nextStepDueMin: 30 },
          awaiting_guest: { responseDueMin: 30 },
          inspected: { nextStepDueMin: 60 },
          processing: { nextStepDueMin: 240 },
          ready: { nextStepDueMin: 30 },
        },
        notificationRules: {
          events: ['laundry_order.submitted', 'laundry_order.cancelled', 'laundry_order.status_changed', 'laundry_order.payment.paid', 'laundry_order.payment.partial', 'laundry_order.payment.needs_review', 'laundry_order.payment.refund_due', 'laundry_order.revision_pending', 'laundry_order.revision_rejected', 'laundry_order.guest_confirm_overdue', 'laundry_order.incident_reported', 'laundry_order.pickup_overdue', 'laundry_order.overdue'],
          channels: ['telegram'],
          escalation: { overdueMin: 10 },
        },
        escalationRules: {
          unassigned: { afterMin: 5, notifyDepartments: ['housekeeping'] },
          overdue: { afterMin: 10, notifyDepartments: ['housekeeping', 'frontdesk'] },
        },
        permissions: {
          guestScopes: ['miniapp:laundry:create', 'miniapp:laundry:read'],
          staffScopes: ['miniapp:laundry:read', 'miniapp:laundry:status:update'],
          adminScopes: ['miniapp:laundry:manage', 'miniapp:laundry:payment:update'],
        },
        requiredScopes: {
          guest: ['miniapp:laundry:create', 'miniapp:laundry:read'],
          staff: ['miniapp:laundry:read', 'miniapp:laundry:status:update'],
          admin: ['miniapp:laundry:manage', 'miniapp:laundry:payment:update'],
        },
        contextSchema: {
          required: ['hotelId', 'apiKeyId', 'sessionId', 'preferredLang'],
          optional: ['roomNumber', 'displayLabel'],
        },
        eventSchema: {
          events: ['miniapp.ready', 'miniapp.error', 'laundry_order.submitted', 'laundry_order.cancelled', 'laundry_order.status.updated', 'laundry_order.payment.paid', 'laundry_order.payment.partial', 'laundry_order.payment.room_charged', 'laundry_order.payment.refund_due', 'laundry_order.payment.refunded', 'laundry_order.payment.needs_review', 'laundry_order.revised', 'laundry_order.revision_pending', 'laundry_order.revision_accepted', 'laundry_order.revision_rejected', 'laundry_order.guest_confirm_overdue', 'laundry_order.incident_reported', 'laundry_order.incident_resolved', 'laundry_order.completed', 'laundry_order.pickup_overdue', 'laundry_order.overdue'],
        },
        inboxMapping: {
          source: 'laundry_orders',
          sourceApiKeyPath: 'metadata.sourceApiKeyId',
          sessionPath: 'metadata.sessionId',
          statusPath: 'status',
        },
        payment: {
          enabled: true,
          targetType: 'laundry_order',
          supportsVietQR: true,
          manualFallback: true,
          currency: 'VND',
        },
        ui: {
          quickActionLabel: { vi: 'Giặt là', en: 'Laundry' },
          ctaLabel: { vi: 'Mở giặt là', en: 'Open laundry' },
          emptyText: { vi: 'Chưa có đơn giặt là nào.', en: 'No laundry orders yet.' },
          visibility: ['tablet', 'staff', 'admin'],
          displayOrder: 20,
        },
        metadata: { appType: 'laundry', supportsGuestCancel: false, supportsPriceList: true },
      },
      {
        appKey: 'maintenance',
        name: { vi: 'Báo lỗi / Bảo trì', en: 'Maintenance' },
        description: { vi: 'Mini app báo lỗi phòng, thiết bị hoặc khu vực công cộng.', en: 'Report room, equipment or public area issues.' },
        icon: '🛠️',
        route: '',
        url: 'http://localhost:5177',
        launchMode: 'iframe',
        openMode: 'modal',
        supportsIframe: true,
        allowedOrigins: ['http://localhost:5177'],
        groupKey: 'guest_service',
        enabled: true,
        priority: 80,
        triggerKeywords: ['báo lỗi', 'sửa phòng', 'bảo trì', 'hỏng', 'maintenance', 'fix room', 'room issue'],
        intentKeys: ['maintenance_ticket', 'report_issue'],
        fallbackText: { vi: 'Hiện chưa mở được app báo lỗi. Quý khách vui lòng liên hệ lễ tân.', en: 'Issue reporting is not available right now. Please contact front desk.' },
        routingPriority: 1,
        statusDomain: 'maintenance_ticket',
        statusWorkflowKey: 'maintenance_ticket',
        departmentKey: 'maintenance',
        departmentKeys: ['maintenance', 'frontdesk'],
        assignmentMode: 'pool',
        defaultAssigneePolicy: { mode: 'department_pool', departmentKeys: ['maintenance'] },
        terminalStatuses: ['completed', 'cancelled', 'duplicate'],
        cancelableStatuses: ['submitted'],
        paymentStatuses: [],
        sla: {
          submitted: { responseDueMin: 5 },
          accepted: { nextStepDueMin: 15 },
          inspecting: { nextStepDueMin: 30 },
          fixing: { nextStepDueMin: 60 },
          resolved: { verifyDueMin: 15 },
        },
        notificationRules: {
          events: ['maintenance_ticket.submitted', 'maintenance_ticket.status_changed', 'maintenance_ticket.urgent'],
          channels: ['telegram'],
          escalation: { overdueMin: 10 },
        },
        escalationRules: {
          unassigned: { afterMin: 5, notifyDepartments: ['maintenance', 'frontdesk'] },
          overdue: { afterMin: 10, notifyDepartments: ['maintenance', 'frontdesk'] },
          urgent: { notifyDepartments: ['maintenance', 'frontdesk'] },
        },
        permissions: {
          guestScopes: ['miniapp:maintenance:create', 'miniapp:maintenance:read'],
          staffScopes: ['miniapp:maintenance:read', 'miniapp:maintenance:status:update'],
          adminScopes: ['miniapp:maintenance:manage'],
        },
        requiredScopes: {
          guest: ['miniapp:maintenance:create', 'miniapp:maintenance:read'],
          staff: ['miniapp:maintenance:read', 'miniapp:maintenance:status:update'],
          admin: ['miniapp:maintenance:manage'],
        },
        contextSchema: {
          required: ['hotelId', 'apiKeyId', 'sessionId', 'preferredLang'],
          optional: ['roomNumber', 'displayLabel'],
        },
        eventSchema: {
          events: ['miniapp.ready', 'miniapp.error', 'maintenance_ticket.submitted', 'maintenance_ticket.cancelled', 'maintenance_ticket.status.updated', 'maintenance_ticket.completed'],
        },
        inboxMapping: {
          source: 'maintenance_tickets',
          sourceApiKeyPath: 'metadata.sourceApiKeyId',
          sessionPath: 'metadata.sessionId',
          statusPath: 'status',
        },
        payment: {
          enabled: false,
          targetType: 'maintenance_ticket',
          supportsVietQR: false,
          manualFallback: false,
          currency: 'VND',
        },
        ui: {
          quickActionLabel: { vi: 'Báo lỗi', en: 'Report issue' },
          ctaLabel: { vi: 'Mở báo lỗi', en: 'Open issue report' },
          emptyText: { vi: 'Chưa có phiếu báo lỗi nào.', en: 'No issue reports yet.' },
          visibility: ['tablet', 'staff', 'admin'],
          displayOrder: 30,
        },
        metadata: { appType: 'maintenance', supportsGuestCancel: true, requiresVerification: true },
      },
      {
        appKey: 'transport',
        name: { vi: 'Đặt xe / Đưa đón', en: 'Transport / Transfer' },
        description: { vi: 'Mini app gửi yêu cầu đặt xe, đưa đón sân bay hoặc thuê xe qua lễ tân.', en: 'Transport concierge request app for airport transfer and car hire.' },
        icon: '🚕',
        route: '',
        url: 'http://localhost:5178',
        launchMode: 'iframe',
        openMode: 'modal',
        supportsIframe: true,
        allowedOrigins: ['http://localhost:5178'],
        groupKey: 'guest_service',
        enabled: true,
        priority: 75,
        triggerKeywords: ['đặt xe', 'đưa đón sân bay', 'taxi', 'airport transfer', 'transfer', 'book car', 'car rental', 'thuê xe'],
        intentKeys: ['transport_request', 'airport_transfer', 'car_booking'],
        fallbackText: { vi: 'Hiện chưa mở được app đặt xe. Quý khách vui lòng liên hệ lễ tân.', en: 'Transport booking is not available right now. Please contact front desk.' },
        routingPriority: 1,
        statusDomain: 'transport_request',
        statusWorkflowKey: 'transport_request',
        departmentKey: 'frontdesk',
        departmentKeys: ['frontdesk', 'bell'],
        assignmentMode: 'pool',
        defaultAssigneePolicy: { mode: 'department_pool', departmentKeys: ['frontdesk', 'bell'] },
        terminalStatuses: ['completed', 'cancelled', 'no_show'],
        cancelableStatuses: ['submitted', 'checking', 'quote_pending', 'quoted', 'quote_rejected'],
        paymentStatuses: ['unpaid', 'deposit_paid', 'paid', 'refunded', 'voided'],
        sla: {
          submitted: { responseDueMin: 10 },
          quote_pending: { nextStepDueMin: 30 },
          guest_confirmed: { nextStepDueMin: 30 },
          scheduled: { pickupReminderMin: 30 },
        },
        notificationRules: {
          events: ['transport_request.submitted', 'transport_request.status_changed', 'transport_request.pickup_due'],
          channels: ['telegram'],
          escalation: { overdueMin: 10 },
        },
        escalationRules: {
          unassigned: { afterMin: 10, notifyDepartments: ['frontdesk'] },
          quotePending: { afterMin: 30, notifyDepartments: ['frontdesk', 'bell'] },
          pickupDue: { beforeMin: 30, notifyDepartments: ['frontdesk', 'bell'] },
        },
        permissions: {
          guestScopes: ['miniapp:transport:create', 'miniapp:transport:read'],
          staffScopes: ['miniapp:transport:read', 'miniapp:transport:status:update'],
          adminScopes: ['miniapp:transport:manage', 'miniapp:transport:payment:update'],
        },
        requiredScopes: {
          guest: ['miniapp:transport:create', 'miniapp:transport:read'],
          staff: ['miniapp:transport:read', 'miniapp:transport:status:update'],
          admin: ['miniapp:transport:manage', 'miniapp:transport:payment:update'],
        },
        contextSchema: {
          required: ['hotelId', 'apiKeyId', 'sessionId', 'preferredLang'],
          optional: ['roomNumber', 'displayLabel'],
        },
        eventSchema: {
          events: ['miniapp.ready', 'miniapp.error', 'transport_request.submitted', 'transport_request.cancelled', 'transport_request.status.updated', 'transport_request.payment.updated', 'transport_request.completed'],
        },
        inboxMapping: {
          source: 'transport_requests',
          sourceApiKeyPath: 'metadata.sourceApiKeyId',
          sessionPath: 'metadata.sessionId',
          statusPath: 'status',
          paymentStatusPath: 'paymentStatus',
        },
        payment: {
          enabled: true,
          targetType: 'transport_request',
          supportsVietQR: false,
          manualFallback: true,
          currency: 'VND',
        },
        ui: {
          quickActionLabel: { vi: 'Đặt xe', en: 'Book transport' },
          ctaLabel: { vi: 'Mở đặt xe', en: 'Open transport' },
          emptyText: { vi: 'Chưa có yêu cầu đặt xe nào.', en: 'No transport requests yet.' },
          visibility: ['tablet', 'staff', 'admin'],
          displayOrder: 40,
        },
        metadata: { appType: 'transport', supportsGuestCancel: true, conciergeMode: true },
      },
      {
        appKey: 'lost_found',
        name: { vi: 'Thất lạc / Tìm thấy', en: 'Lost & Found' },
        description: { vi: 'Mini app báo mất đồ, ghi nhận đồ tìm thấy và theo dõi trả lại.', en: 'Lost item reporting, found item logging and return tracking.' },
        icon: '🧳',
        route: '',
        url: 'http://localhost:5179',
        launchMode: 'iframe',
        openMode: 'modal',
        supportsIframe: true,
        allowedOrigins: ['http://localhost:5179'],
        groupKey: 'guest_service',
        enabled: true,
        priority: 70,
        triggerKeywords: ['mất đồ', 'thất lạc', 'nhặt được', 'lost item', 'lost and found', 'found item'],
        intentKeys: ['lost_found', 'lost_item_report', 'found_item_report'],
        fallbackText: { vi: 'Hiện chưa mở được app thất lạc. Quý khách vui lòng liên hệ lễ tân.', en: 'Lost & Found is not available right now. Please contact front desk.' },
        routingPriority: 1,
        statusDomain: 'lost_found_case',
        statusWorkflowKey: 'lost_found_case',
        departmentKey: 'frontdesk',
        departmentKeys: ['frontdesk', 'housekeeping'],
        assignmentMode: 'pool',
        defaultAssigneePolicy: { mode: 'department_pool', departmentKeys: ['frontdesk', 'housekeeping'] },
        terminalStatuses: ['returned', 'archived', 'cancelled'],
        cancelableStatuses: ['reported', 'pending_guest_info'],
        paymentStatuses: [],
        sla: {
          reported: { responseDueMin: 30, initialSearchDueMin: 240 },
          not_found: { followUpDueHours: 24 },
          found: { nextStepDueMin: 60 },
          return_scheduled: { returnDueHours: 24 },
        },
        notificationRules: {
          events: ['lost_found_case.reported', 'lost_found_case.status_changed', 'lost_found_case.matched'],
          channels: ['telegram'],
          escalation: { overdueMin: 30 },
        },
        escalationRules: {
          unassigned: { afterMin: 30, notifyDepartments: ['frontdesk'] },
          searchOverdue: { afterMin: 240, notifyDepartments: ['frontdesk', 'housekeeping'] },
          returnDue: { beforeMin: 60, notifyDepartments: ['frontdesk'] },
        },
        permissions: {
          guestScopes: ['miniapp:lost_found:create', 'miniapp:lost_found:read'],
          staffScopes: ['miniapp:lost_found:read', 'miniapp:lost_found:status:update'],
          adminScopes: ['miniapp:lost_found:manage'],
        },
        requiredScopes: {
          guest: ['miniapp:lost_found:create', 'miniapp:lost_found:read'],
          staff: ['miniapp:lost_found:read', 'miniapp:lost_found:status:update'],
          admin: ['miniapp:lost_found:manage'],
        },
        contextSchema: {
          required: ['hotelId', 'apiKeyId', 'sessionId', 'preferredLang'],
          optional: ['roomNumber', 'displayLabel'],
        },
        eventSchema: {
          events: ['miniapp.ready', 'miniapp.error', 'lost_found_case.reported', 'lost_found_case.cancelled', 'lost_found_case.status.updated', 'lost_found_case.returned'],
        },
        inboxMapping: {
          source: 'lost_found_cases',
          sourceApiKeyPath: 'metadata.sourceApiKeyId',
          sessionPath: 'metadata.sessionId',
          statusPath: 'status',
        },
        payment: {
          enabled: false,
          targetType: 'lost_found_case',
          supportsVietQR: false,
          manualFallback: false,
          currency: 'VND',
        },
        ui: {
          quickActionLabel: { vi: 'Báo mất đồ', en: 'Lost item' },
          ctaLabel: { vi: 'Mở thất lạc', en: 'Open Lost & Found' },
          emptyText: { vi: 'Chưa có hồ sơ thất lạc nào.', en: 'No Lost & Found cases yet.' },
          visibility: ['tablet', 'staff', 'admin'],
          displayOrder: 50,
        },
        metadata: { appType: 'lost_found', supportsGuestCancel: true, longLivedCase: true, workloadByTask: true },
      },
    ];
  }

  private defaultDepartmentCatalogs(): Partial<DepartmentCatalog>[] {
    return [
      { departmentKey: 'frontdesk', name: { vi: 'Lễ tân', en: 'Front desk' }, description: { vi: 'Tiếp nhận và điều phối yêu cầu chung.', en: 'Receives and coordinates general requests.' }, icon: '🛎️', color: '#4f46e5', priority: 10 },
      { departmentKey: 'housekeeping', name: { vi: 'Buồng phòng', en: 'Housekeeping' }, description: { vi: 'Dọn phòng, giặt là, vật dụng phòng.', en: 'Room cleaning, laundry and amenities.' }, icon: '🧹', color: '#059669', priority: 20 },
      { departmentKey: 'restaurant', name: { vi: 'Nhà hàng', en: 'Restaurant' }, description: { vi: 'Đặt món, đặt bàn, phục vụ ăn uống.', en: 'Food order, table booking and dining service.' }, icon: '🍽️', color: '#ea580c', priority: 30 },
      { departmentKey: 'maintenance', name: { vi: 'Kỹ thuật', en: 'Maintenance' }, description: { vi: 'Xử lý lỗi phòng và thiết bị.', en: 'Handles room and equipment issues.' }, icon: '🛠️', color: '#dc2626', priority: 40 },
      { departmentKey: 'bell', name: { vi: 'Bell/Door', en: 'Bell/Door' }, description: { vi: 'Hành lý, đưa đón, hỗ trợ cửa/sảnh.', en: 'Luggage, transfer and lobby support.' }, icon: '🧳', color: '#0ea5e9', priority: 50 },
      { departmentKey: 'spa', name: { vi: 'Spa/Đối tác', en: 'Spa/Vendor' }, description: { vi: 'Spa nội bộ hoặc dịch vụ đối tác.', en: 'Internal spa or external vendor service.' }, icon: '💆', color: '#be185d', priority: 60 },
      { departmentKey: 'all', name: { vi: 'Tất cả bộ phận', en: 'All departments' }, description: { vi: 'Dùng cho quản lý hoặc thiết bị xem toàn bộ.', en: 'For manager devices that can see all work.' }, icon: '👥', color: '#64748b', priority: 99 },
    ];
  }

  async deactivate(slug: string): Promise<void> {
    await this.hotelRepo.update({ slug }, { isActive: false });
  }  // API Keys

  async createApiKey(hotelSlug: string, label: string, type: ApiKeyType = 'tablet', scopes?: string[], department?: string, context?: ApiKeyContext): Promise<ApiKey> {
    const hotel = await this.findBySlug(hotelSlug);
    const key   = this._generateKey();
    const entity = this.apiKeyRepo.create({
      key,
      label,
      hotelId: hotel.slug,
      type,
      scopes: scopes?.length ? scopes : this._defaultScopesForApiKeyType(type),
      department: this._normalizeDepartment(department, type),
      context: this._normalizeApiKeyContext(context),
    });
    const saved = await this.apiKeyRepo.save(entity);
    this.logger.log(`Created API key for hotel=${hotelSlug} label="${label}"`);
    return saved;
  }

  async listApiKeys(hotelSlug: string): Promise<ApiKey[]> {
    return this.apiKeyRepo.find({
      where:  { hotelId: hotelSlug },
      order:  { createdAt: 'DESC' },
      select: { id: true, key: true, label: true, type: true, scopes: true, department: true, context: true, isActive: true, lastUsedAt: true, requestCount: true, createdAt: true },
    });
  }

  async updateApiKey(keyId: string, data: { label?: string; type?: ApiKeyType; scopes?: string[]; department?: string; context?: ApiKeyContext }): Promise<ApiKey> {
    const entity = await this.apiKeyRepo.findOne({ where: { id: keyId } });
    if (!entity) throw new NotFoundException(`API key '${keyId}' not found`);
    if (data.label !== undefined) entity.label = data.label.trim();
    if (data.type !== undefined) entity.type = data.type;
    if (data.scopes !== undefined) entity.scopes = data.scopes;
    if (data.department !== undefined) entity.department = this._normalizeDepartment(data.department, data.type ?? entity.type);
    if (data.context !== undefined) entity.context = this._normalizeApiKeyContext(data.context);
    if (data.type !== undefined && data.scopes === undefined) {
      entity.scopes = this._defaultScopesForApiKeyType(data.type);
    }
    return this.apiKeyRepo.save(entity);
  }

  async revokeApiKey(keyId: string): Promise<void> {
    await this.apiKeyRepo.update(keyId, { isActive: false });
  }

  async validateApiKey(key: string): Promise<{ hotelId: string; keyId: string; label: string; type: ApiKeyType; scopes: string[]; department?: string; context?: ApiKeyContext } | null> {
    const entity = await this.apiKeyRepo.findOne({
      where: { key, isActive: true },
    });
    if (!entity) return null;

    // Update usage stats (fire and forget)
    this.apiKeyRepo.update(entity.id, {
      lastUsedAt:   new Date(),
      requestCount: () => '"requestCount" + 1',
    }).catch(() => {});

    return {
      hotelId: entity.hotelId,
      keyId: entity.id,
      label: entity.label,
      type: entity.type ?? 'tablet',
      scopes: entity.scopes ?? this._defaultScopesForApiKeyType(entity.type ?? 'tablet'),
      department: entity.department,
      context: this._normalizeApiKeyContext(entity.context),
    };
  }  // Private

  private mergeSettings(current: Record<string, any>, patch: Record<string, any>): Record<string, any> {
    const next = { ...current };
    Object.entries(patch).forEach(([key, value]) => {
      const currentValue = next[key];
      if (this.isPlainObject(currentValue) && this.isPlainObject(value)) {
        next[key] = this.mergeSettings(currentValue, value);
      } else {
        next[key] = value;
      }
    });
    return next;
  }

  private isPlainObject(value: any): value is Record<string, any> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  private _normalizeApiKeyContext(context?: ApiKeyContext | null): ApiKeyContext {
    const locationType = ['room', 'table', 'lobby', 'public'].includes(String(context?.locationType ?? ''))
      ? context?.locationType
      : undefined;
    return {
      ...(locationType ? { locationType } : {}),
      roomNumber: context?.roomNumber?.trim() || undefined,
      tableCode: context?.tableCode?.trim() || undefined,
      displayLabel: context?.displayLabel?.trim() || undefined,
    };
  }

  private _mergeMiniAppPermissions(current: Record<string, any> | undefined, defaults: Record<string, string[]>): Record<string, any> {
    const merged = { ...(current ?? {}) };
    for (const [key, values] of Object.entries(defaults)) {
      const existing = Array.isArray(merged[key]) ? merged[key] : [];
      merged[key] = Array.from(new Set([...existing, ...values]));
    }
    return merged;
  }

  private _mergeMiniAppCatalogV2Defaults(entity: MiniAppCatalog, defaults: Partial<MiniAppCatalog>): MiniAppCatalog {
    entity.openMode = entity.openMode ?? defaults.openMode ?? 'modal';
    entity.supportsIframe = entity.supportsIframe ?? defaults.supportsIframe ?? true;
    entity.intentKeys = this._normalizeStringList(entity.intentKeys?.length ? entity.intentKeys : defaults.intentKeys);
    entity.fallbackText = entity.fallbackText ?? defaults.fallbackText;
    entity.assignmentMode = entity.assignmentMode ?? defaults.assignmentMode ?? 'pool';
    entity.defaultAssigneePolicy = this._mergeDefaultObject(entity.defaultAssigneePolicy, defaults.defaultAssigneePolicy);
    entity.terminalStatuses = this._normalizeStringList(entity.terminalStatuses?.length ? entity.terminalStatuses : defaults.terminalStatuses);
    entity.cancelableStatuses = this._normalizeStringList(entity.cancelableStatuses?.length ? entity.cancelableStatuses : defaults.cancelableStatuses);
    entity.paymentStatuses = this._normalizeStringList(entity.paymentStatuses?.length ? entity.paymentStatuses : defaults.paymentStatuses);
    entity.escalationRules = this._mergeDefaultObject(entity.escalationRules, defaults.escalationRules);
    entity.payment = this._mergeDefaultObject(entity.payment, defaults.payment);
    entity.ui = this._mergeDefaultObject(entity.ui, defaults.ui);
    return entity;
  }

  private _mergeDefaultObject(current?: Record<string, any>, defaults?: Record<string, any>): Record<string, any> {
    return Object.keys(current ?? {}).length ? current ?? {} : defaults ?? {};
  }

  private _normalizeMiniAppLaunchMode(value?: string): 'iframe' | 'micro_frontend' | 'external' {
    if (value === 'micro_frontend' || value === 'external') return value;
    return 'iframe';
  }

  private _normalizeMiniAppOpenMode(value?: string): 'modal' | 'full_screen' | 'new_tab' | 'inline' {
    if (value === 'full_screen' || value === 'new_tab' || value === 'inline') return value;
    return 'modal';
  }

  private _normalizeMiniAppAssignmentMode(value?: string): 'pool' | 'manual' | 'auto_suggest' | 'auto_assign' {
    if (value === 'manual' || value === 'auto_suggest' || value === 'auto_assign') return value;
    return 'pool';
  }

  private _normalizeStringList(value?: string[] | string | null): string[] {
    const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,\n]/) : [];
    return Array.from(new Set(raw.map(item => String(item ?? '').trim()).filter(Boolean)));
  }

  private _generateKey(): string {
    return 'vbot_' + crypto.randomBytes(24).toString('base64url');
  }

  private _defaultScopesForApiKeyType(type: ApiKeyType): string[] {
    const scopesByType: Record<ApiKeyType, string[]> = {
      tablet: ['chat:write', 'service:submit', 'miniapp:food_order:create', 'miniapp:food_order:read', 'miniapp:laundry:create', 'miniapp:laundry:read', 'miniapp:transport:create', 'miniapp:transport:read', 'miniapp:maintenance:create', 'miniapp:maintenance:read', 'miniapp:lost_found:create', 'miniapp:lost_found:read'],
      staff_device: ['service:read', 'service:status:update', 'miniapp:food_order:read', 'miniapp:food_order:status:update', 'miniapp:laundry:read', 'miniapp:laundry:status:update', 'miniapp:laundry:payment:update', 'miniapp:transport:read', 'miniapp:transport:status:update', 'miniapp:transport:payment:update', 'miniapp:maintenance:read', 'miniapp:maintenance:status:update', 'miniapp:lost_found:read', 'miniapp:lost_found:status:update'],
      integration: ['service:read', 'service:submit', 'service:status:update', 'miniapp:food_order:read', 'miniapp:food_order:status:update', 'miniapp:food_order:payment:update', 'miniapp:laundry:read', 'miniapp:laundry:status:update', 'miniapp:laundry:payment:update', 'miniapp:transport:read', 'miniapp:transport:status:update', 'miniapp:transport:payment:update', 'miniapp:maintenance:read', 'miniapp:maintenance:status:update', 'miniapp:lost_found:read', 'miniapp:lost_found:status:update'],
      readonly: ['service:read'],
    };
    return scopesByType[type] ?? scopesByType.tablet;
  }

  private _normalizeDepartment(department?: string, type?: ApiKeyType): string {
    if (department?.trim()) return department.trim();
    if (type === 'staff_device') return 'frontdesk';
    return 'all';
  }

  private _departmentsForService(service?: ServiceRegistry): string[] {
    const direct = this._normalizeDepartmentKeys(service?.departmentKeys, service?.departmentKey);
    if (direct.length) return direct;
    return this._normalizeDepartmentKeys(
      service?.metadata?.departments ?? service?.metadata?.departmentKeys,
      service?.metadata?.department ?? service?.metadata?.staffDepartment,
    );
  }

  private _normalizeDepartmentKeys(value?: string[] | string | null, legacy?: string | null): string[] {
    const raw = [
      ...(Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,\n]/) : []),
      ...(legacy ? [legacy] : []),
    ];
    const keys = raw
      .map(item => String(item ?? '').trim())
      .filter(item => item && item !== 'all');
    return Array.from(new Set(keys));
  }

  private _staffSlaForSubmission(submission: ServiceSubmission) {
    const dueAt = this._parseSubmissionServiceTime(submission);
    const responseDueMin = Number(submission.service?.metadata?.sla?.responseDueMin ?? 0);
    const responseDueAt = responseDueMin > 0
      ? new Date(new Date(submission.submittedAt ?? submission.createdAt).getTime() + responseDueMin * 60_000)
      : null;
    const target = dueAt ?? responseDueAt;
    if (!target) return { state: 'none', dueAt: null, minutesLeft: null };
    const minutesLeft = Math.round((target.getTime() - Date.now()) / 60_000);
    const warningBefore = Number(submission.service?.metadata?.sla?.warningBeforeServiceMin ?? 30);
    const state = minutesLeft < 0 ? 'overdue' : minutesLeft <= warningBefore ? 'warning' : 'ok';
    return { state, dueAt: target.toISOString(), minutesLeft };
  }

  private _normalizeLocalizedText(value: LocalizedText | undefined, fallback: string): LocalizedText {
    if (!value) return { vi: fallback, en: fallback };
    if (typeof value === 'string') return { vi: value, en: value };
    return value;
  }

  private _assertLocalizedText(value: LocalizedText | undefined, fieldName: string, required = false): void {
    const hasAnyContent = this._localizedValues(value).some(item => item.length > 0);
    if (!hasAnyContent) {
      if (required) throw new BadRequestException(`${fieldName} must have Vietnamese or English text`);
      return;
    }

    const hasPrimaryLanguage = this._localizedValues(value, ['vi', 'en']).some(item => item.length > 0);
    if (!hasPrimaryLanguage) {
      throw new BadRequestException(`${fieldName} must include Vietnamese or English`);
    }
  }

  private _localizedValues(value: LocalizedText | undefined, keys?: string[]): string[] {
    if (!value) return [];
    if (typeof value === 'string') return [value.trim()];
    const entries = keys?.length ? keys : Object.keys(value);
    return entries.map(key => String(value[key] ?? '').trim());
  }
}


