import { MiniAppCatalog } from '@app/hotel';

export type MiniAppActivity = {
  id: string;
  sourceId: string;
  type: string;
  category: string;
  hotelId: string;
  title: string;
  status: string;
  paymentStatus?: string;
  paymentMethod?: string;
  paymentReference?: string;
  statusGroup: 'active' | 'ended';
  summary: string;
  note?: string;
  items?: any[];
  totalAmount?: number;
  currency?: string;
  sourceApiKeyId?: string;
  sourceApiKeyLabel?: string;
  sessionId?: string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
  submittedAt?: Date | string;
  canCancel: boolean;
  deepLink: Record<string, any>;
  raw: any;
};

export type MiniAppStaffInboxItem = {
  id: string;
  type: string;
  sourceId: string;
  hotelId: string;
  title: string;
  summary: string;
  status: string;
  statusGroup?: string;
  paymentStatus?: string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
  sessionId?: string;
  sourceApiKeyId?: string;
  sourceApiKeyLabel?: string;
  department: string;
  departments: string[];
  sla?: Record<string, any>;
  raw: any;
};

export type MiniAppOperationRow = {
  id: string;
  appKey: string;
  serviceKey: string;
  serviceLabel: string;
  status: string;
  statusGroup: 'active' | 'ended';
  submittedAt: Date;
  updatedAt: Date;
  assignedAt?: Date;
  responseDueAt?: Date;
  completionDueAt?: Date;
  assignedUserId?: string;
  assignedUserName?: string;
  assignedDepartmentKey?: string;
  departments: string[];
};

export type MiniAppAdapter = {
  appKey: string;
  activityType: string;
  sourcePrefix: string;
  defaultName: string;
  defaultDepartment: string;
  fallbackDepartments?: string[];
  terminalStatuses: string[];
  cancelableStatuses: string[];
  codeOf: (source: any) => string;
  titleOf?: (source: any, ctx: MiniAppAdapterContext) => string;
  summaryOf: (source: any) => string;
  noteOf?: (source: any) => string | undefined;
  amountOf?: (source: any) => number | undefined;
  itemsOf?: (source: any) => any[] | undefined;
  deepLinkOf: (source: any) => Record<string, any>;
  assignedUserIdOf?: (source: any) => string | undefined;
  assignedUserNameOf?: (source: any) => string | undefined;
  assignedDepartmentOf?: (source: any) => string | undefined;
  assignedAtOf?: (source: any) => Date | string | undefined;
  responseDueAtOf?: (source: any) => Date | string | undefined;
  completionDueAtOf?: (source: any) => Date | string | undefined;
  sourceApiKeyIdOf?: (source: any) => string | undefined;
  sourceApiKeyLabelOf?: (source: any) => string | undefined;
  sessionIdOf?: (source: any) => string | undefined;
};

export type MiniAppAdapterContext = {
  catalog?: MiniAppCatalog | null;
  sla?: Record<string, any>;
};

const separator = ' · ';

export const miniAppAdapters: MiniAppAdapter[] = [
  {
    appKey: 'food_order',
    activityType: 'food_order',
    sourcePrefix: 'food',
    defaultName: '\u0110\u1eb7t m\u00f3n',
    defaultDepartment: 'restaurant',
    terminalStatuses: ['completed', 'cancelled'],
    cancelableStatuses: ['draft', 'submitted'],
    codeOf: order => order.orderCode,
    summaryOf: order => compactJoin([
      order.tableCode ? `B\u00e0n ${order.tableCode}` : null,
      order.roomNumber ? `Ph\u00f2ng ${order.roomNumber}` : null,
      order.guestName,
    ]),
    noteOf: order => order.note,
    amountOf: order => Number(order.total ?? 0),
    itemsOf: order => order.items ?? [],
    deepLinkOf: order => ({ kind: 'food_order', id: order.id, orderCode: order.orderCode }),
    assignedUserIdOf: order => order.metadata?.assignedUserId,
    assignedUserNameOf: order => order.metadata?.assignedUserName,
    assignedDepartmentOf: order => order.metadata?.assignedDepartmentKey,
    assignedAtOf: order => order.metadata?.assignedAt,
    sourceApiKeyIdOf: order => order.metadata?.sourceApiKeyId ?? order.sourceApiKeyId,
    sourceApiKeyLabelOf: order => order.metadata?.sourceApiKeyLabel ?? order.sourceApiKey?.label,
    sessionIdOf: order => order.metadata?.sessionId ?? order.sessionId,
  },
  {
    appKey: 'laundry',
    activityType: 'laundry_order',
    sourcePrefix: 'laundry',
    defaultName: 'Gi\u1eb7t l\u00e0',
    defaultDepartment: 'housekeeping',
    terminalStatuses: ['completed', 'cancelled'],
    cancelableStatuses: ['submitted'],
    codeOf: order => order.orderCode,
    summaryOf: order => compactJoin([
      order.roomNumber ? `Ph\u00f2ng ${order.roomNumber}` : null,
      order.guestName,
      order.total !== undefined ? `${Number(order.total ?? 0).toLocaleString('vi-VN')} ${order.currency ?? 'VND'}` : null,
    ]),
    noteOf: order => order.note,
    amountOf: order => Number(order.total ?? 0),
    itemsOf: order => order.lines ?? [],
    deepLinkOf: order => ({ kind: 'laundry_order', id: order.id, orderCode: order.orderCode }),
    assignedUserIdOf: order => order.metadata?.assignedUserId,
    assignedUserNameOf: order => order.metadata?.assignedUserName,
    assignedDepartmentOf: order => order.metadata?.assignedDepartmentKey,
    assignedAtOf: order => order.metadata?.assignedAt,
    sourceApiKeyIdOf: order => order.metadata?.sourceApiKeyId,
    sourceApiKeyLabelOf: order => order.metadata?.sourceApiKeyLabel,
    sessionIdOf: order => order.metadata?.sessionId,
  },
  {
    appKey: 'transport',
    activityType: 'transport_request',
    sourcePrefix: 'transport',
    defaultName: '\u0110\u1eb7t xe',
    defaultDepartment: 'frontdesk',
    fallbackDepartments: ['frontdesk', 'bell'],
    terminalStatuses: ['completed', 'cancelled', 'no_show'],
    cancelableStatuses: ['submitted', 'checking', 'quote_pending', 'quoted', 'quote_rejected'],
    codeOf: request => request.requestCode,
    summaryOf: request => compactJoin([
      request.requestType,
      request.pickupLocation,
      request.dropoffLocation ? `-> ${request.dropoffLocation}` : null,
      request.pickupTime,
      request.flightNumber ? `Flight ${request.flightNumber}` : null,
    ]),
    noteOf: request => request.note,
    amountOf: request => Number(request.guestPrice ?? 0),
    deepLinkOf: request => ({ kind: 'transport_request', id: request.id, requestCode: request.requestCode }),
    assignedUserIdOf: request => request.metadata?.assignedUserId,
    assignedUserNameOf: request => request.metadata?.assignedUserName,
    assignedDepartmentOf: request => request.metadata?.assignedDepartmentKey,
    assignedAtOf: request => request.metadata?.assignedAt,
    sourceApiKeyIdOf: request => request.metadata?.sourceApiKeyId,
    sourceApiKeyLabelOf: request => request.metadata?.sourceApiKeyLabel,
    sessionIdOf: request => request.metadata?.sessionId,
  },
  {
    appKey: 'maintenance',
    activityType: 'maintenance_ticket',
    sourcePrefix: 'maintenance',
    defaultName: 'B\u1ea3o tr\u00ec',
    defaultDepartment: 'maintenance',
    terminalStatuses: ['completed', 'cancelled', 'duplicate'],
    cancelableStatuses: ['submitted'],
    codeOf: ticket => ticket.ticketCode,
    summaryOf: ticket => compactJoin([
      ticket.locationType === 'room' && ticket.roomNumber ? `Ph\u00f2ng ${ticket.roomNumber}` : null,
      ticket.locationType !== 'room' ? ticket.area : null,
      ticket.severity ? `M\u1ee9c \u0111\u1ed9 ${ticket.severity}` : null,
      ticket.description,
    ]),
    noteOf: ticket => ticket.description,
    deepLinkOf: ticket => ({ kind: 'maintenance_ticket', id: ticket.id, ticketCode: ticket.ticketCode }),
    assignedUserIdOf: ticket => ticket.assignedUserId,
    assignedUserNameOf: ticket => ticket.assignedUserName,
    assignedDepartmentOf: ticket => ticket.assignedDepartmentKey,
    assignedAtOf: ticket => ticket.assignedAt,
    responseDueAtOf: ticket => ticket.responseDueAt,
    completionDueAtOf: ticket => ticket.completionDueAt,
    sourceApiKeyIdOf: ticket => ticket.metadata?.sourceApiKeyId,
    sourceApiKeyLabelOf: ticket => ticket.metadata?.sourceApiKeyLabel,
    sessionIdOf: ticket => ticket.metadata?.sessionId,
  },
  {
    appKey: 'lost_found',
    activityType: 'lost_found_case',
    sourcePrefix: 'lost-found',
    defaultName: 'Lost & Found',
    defaultDepartment: 'frontdesk',
    fallbackDepartments: ['frontdesk', 'housekeeping'],
    terminalStatuses: ['returned', 'archived', 'cancelled'],
    cancelableStatuses: ['reported', 'pending_guest_info'],
    codeOf: item => item.caseCode,
    summaryOf: item => compactJoin([
      item.type,
      item.itemName,
      item.locationType === 'room' && item.roomNumber ? `Ph\u00f2ng ${item.roomNumber}` : null,
      item.locationType !== 'room' ? item.locationText : null,
      item.guestName,
    ]),
    noteOf: item => item.description,
    itemsOf: item => item.attachments ?? [],
    deepLinkOf: item => ({ kind: 'lost_found_case', id: item.id, caseCode: item.caseCode }),
    assignedUserIdOf: item => item.assignedUserId,
    assignedUserNameOf: item => item.assignedUserName,
    assignedDepartmentOf: item => item.assignedDepartmentKey,
    assignedAtOf: item => item.assignedAt,
    responseDueAtOf: item => item.firstResponseDueAt,
    completionDueAtOf: item => item.initialSearchDueAt,
    sourceApiKeyIdOf: item => item.metadata?.sourceApiKeyId,
    sourceApiKeyLabelOf: item => item.metadata?.sourceApiKeyLabel,
    sessionIdOf: item => item.metadata?.sessionId,
  },
];

export function miniAppAdapterByAppKey(appKey: string) {
  return miniAppAdapters.find(adapter => adapter.appKey === appKey);
}

export function miniAppAdapterByActivityType(type: string) {
  return miniAppAdapters.find(adapter => adapter.activityType === type);
}

export function miniAppCatalogByAppKey(catalogs: MiniAppCatalog[] | undefined, appKey: string) {
  return catalogs?.find(catalog => catalog.appKey === appKey) ?? null;
}

export function miniAppToGuestActivity(source: any, adapter: MiniAppAdapter, ctx: MiniAppAdapterContext = {}): MiniAppActivity {
  const code = adapter.codeOf(source);
  return {
    id: `${adapter.activityType}:${source.id}`,
    sourceId: source.id,
    type: adapter.activityType,
    category: adapter.activityType,
    hotelId: source.hotelId,
    title: adapter.titleOf?.(source, ctx) ?? `${miniAppDisplayName(adapter, ctx.catalog)} ${code ?? ''}`.trim(),
    status: source.status,
    paymentStatus: source.paymentStatus,
    paymentMethod: source.paymentMethod,
    paymentReference: source.paymentReference,
    statusGroup: miniAppStatusGroup(source.status, adapter, ctx.catalog),
    summary: adapter.summaryOf(source),
    note: adapter.noteOf?.(source),
    items: adapter.itemsOf?.(source),
    totalAmount: adapter.amountOf?.(source),
    currency: source.currency,
    sourceApiKeyId: adapter.sourceApiKeyIdOf?.(source),
    sourceApiKeyLabel: adapter.sourceApiKeyLabelOf?.(source),
    sessionId: adapter.sessionIdOf?.(source),
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
    submittedAt: source.submittedAt ?? source.createdAt,
    canCancel: miniAppCancelable(source.status, adapter, ctx.catalog),
    deepLink: adapter.deepLinkOf(source),
    raw: source,
  };
}

export function miniAppToStaffInboxItem(source: any, adapter: MiniAppAdapter, ctx: MiniAppAdapterContext = {}): MiniAppStaffInboxItem {
  return {
    id: `${adapter.sourcePrefix}:${source.id}`,
    type: adapter.activityType,
    sourceId: source.id,
    hotelId: source.hotelId,
    title: `${miniAppDisplayName(adapter, ctx.catalog)} ${adapter.codeOf(source) ?? ''}`.trim(),
    summary: adapter.summaryOf(source),
    status: source.status,
    statusGroup: source.statusGroup ?? miniAppStatusGroup(source.status, adapter, ctx.catalog),
    paymentStatus: source.paymentStatus,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
    sessionId: adapter.sessionIdOf?.(source),
    sourceApiKeyId: adapter.sourceApiKeyIdOf?.(source),
    sourceApiKeyLabel: adapter.sourceApiKeyLabelOf?.(source),
    department: adapter.assignedDepartmentOf?.(source) || miniAppDepartments(adapter, ctx.catalog)[0],
    departments: miniAppDepartments(adapter, ctx.catalog),
    sla: ctx.sla,
    raw: source,
  };
}

export function miniAppToOperationRow(source: any, adapter: MiniAppAdapter, ctx: MiniAppAdapterContext = {}): MiniAppOperationRow {
  return {
    id: source.id,
    appKey: adapter.appKey,
    serviceKey: `miniapp:${adapter.appKey}`,
    serviceLabel: `${miniAppDisplayName(adapter, ctx.catalog)} · Mini-app`,
    status: source.status,
    statusGroup: miniAppStatusGroup(source.status, adapter, ctx.catalog),
    submittedAt: new Date(source.submittedAt ?? source.createdAt),
    updatedAt: new Date(source.updatedAt ?? source.createdAt),
    assignedAt: toDate(adapter.assignedAtOf?.(source)),
    responseDueAt: toDate(adapter.responseDueAtOf?.(source)),
    completionDueAt: toDate(adapter.completionDueAtOf?.(source)),
    assignedUserId: adapter.assignedUserIdOf?.(source),
    assignedUserName: adapter.assignedUserNameOf?.(source),
    assignedDepartmentKey: adapter.assignedDepartmentOf?.(source),
    departments: miniAppDepartments(adapter, ctx.catalog),
  };
}

export function miniAppDisplayName(adapter: MiniAppAdapter, catalog?: MiniAppCatalog | null) {
  return pickLocalizedText(catalog?.name, adapter.defaultName);
}

export function miniAppDepartments(adapter: MiniAppAdapter, catalog?: MiniAppCatalog | null) {
  const departments = [catalog?.departmentKey, ...(catalog?.departmentKeys ?? [])].filter(Boolean).map(String);
  return departments.length ? departments : (adapter.fallbackDepartments ?? [adapter.defaultDepartment]);
}

export function miniAppStatusGroup(status: string, adapter: MiniAppAdapter, catalog?: MiniAppCatalog | null): 'active' | 'ended' {
  const terminal = Array.isArray(catalog?.terminalStatuses) && catalog.terminalStatuses.length
    ? catalog.terminalStatuses
    : adapter.terminalStatuses;
  return terminal.includes(status) ? 'ended' : 'active';
}

export function miniAppCancelable(status: string, adapter: MiniAppAdapter, catalog?: MiniAppCatalog | null) {
  const cancelable = Array.isArray(catalog?.cancelableStatuses) && catalog.cancelableStatuses.length
    ? catalog.cancelableStatuses
    : adapter.cancelableStatuses;
  return cancelable.includes(status);
}

function compactJoin(values: any[]) {
  return values.filter(value => value !== undefined && value !== null && String(value).trim()).map(String).join(separator);
}

function toDate(value: Date | string | undefined): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : undefined;
}

function pickLocalizedText(value: string | Record<string, string> | undefined, fallback: string) {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? fallback;
}
