import { ChevronDown, Clock, Handshake, UserCheck, ImagePlus, X, Camera, Phone, Calendar, MapPin, User, DollarSign, ListTodo, Wrench, ShieldAlert } from 'lucide-react';
import { Card, Badge, Button, Select, Input, Textarea, cn } from '@hospitality/ui';
import {
  type Actor,
  type InboxItem,
  type LostFoundStorageLocation,
  type MiniAppCatalog,
  type StatusCatalogItem,
  type TransportPartner,
  type StatusCatalogResponse
} from '../api/client';
import {
  TEXT,
  SERVICE_STATUSES,
  ORDER_STATUSES,
  LAUNDRY_STATUSES,
  LAUNDRY_STATUS_LABEL,
  PAYMENT_STATUS_LABEL,
  TRANSPORT_STATUSES,
  MAINTENANCE_STATUSES,
  MAINTENANCE_STAGES,
  MAINTENANCE_QUICK_STATUSES,
  MAINTENANCE_ALLOWED_NEXT,
  MAINTENANCE_STATUS_LABEL,
  MAINTENANCE_SEVERITY_LABEL
} from '../lib/constants';
import { formatDateTime, formatMoney, slaTone, slaLabel, availabilityLabel } from '../lib/utils';

// Types & interfaces
export type StatusCatalogMap = Record<string, StatusCatalogItem>;

export interface TransportDispatchDraft {
  partnerId: string;
  driverName: string;
  driverPhone: string;
  vehiclePlate: string;
  partnerPrice: string;
  guestPrice: string;
  internalNote: string;
}

interface InboxCardProps {
  item: InboxItem;
  actor: Actor | null;
  miniApps: MiniAppCatalog[];
  maintenanceStatusCatalog: StatusCatalogMap;
  transportStatusCatalog: StatusCatalogMap;
  lostFoundStatusCatalog: StatusCatalogMap;
  transportPartners: TransportPartner[];
  lostFoundStorageLocations: LostFoundStorageLocation[];
  transportDispatchDraft: TransportDispatchDraft;
  lostFoundStorageDraft: { storageLocationId: string; storageSlot: string };
  statusDraft: string;
  noteDraft: string;
  maintenanceStageDraft: string;
  maintenanceMaterialDraft: { name: string; quantity: string; cost: string; laborCost: string; approvalStatus: string };
  maintenanceAttachments: Array<Record<string, any>>;
  lostFoundAttachments: Array<Record<string, any>>;
  maintenanceDetail?: Record<string, any>;
  maintenanceTimelineExpanded: boolean;
  maintenanceUploading: boolean;
  lostFoundUploading: boolean;
  updating: boolean;
  assigning: boolean;
  focused: boolean;
  isExpanded: boolean;
  onStatusChange: (status: string) => void;
  onNoteChange: (note: string) => void;
  onTransportDispatchChange: (draft: TransportDispatchDraft) => void;
  onLostFoundStorageChange: (draft: { storageLocationId: string; storageSlot: string }) => void;
  onMaintenanceStageChange: (stage: string) => void;
  onMaintenanceMaterialChange: (draft: { name: string; quantity: string; cost: string; laborCost: string; approvalStatus: string }) => void;
  onUploadMaintenanceAttachments: (files: FileList | null) => void;
  onRemoveMaintenanceAttachment: (index: number) => void;
  onUploadLostFoundAttachments: (files: FileList | null) => void;
  onRemoveLostFoundAttachment: (index: number) => void;
  onToggleMaintenanceTimeline: () => void;
  onOpenMedia: (items: Array<Record<string, any>>, index: number) => void;
  onUpdate: () => void;
  onSaveTransportDispatch: () => void;
  onStoreLostFound: () => void;
  onReleaseLostFound: () => void;
  onAddMaintenanceWorkLog: () => void;
  onTakeWork: () => void;
  /** Xác nhận order `draft` (bàn chưa mở) để chuyển vào bếp. */
  onConfirmFoodOrder?: () => void;
  onHandover: (target: 'next_shift' | 'general_pool') => void;
  onToggleExpanded: () => void;
}

/** Giống backend: order chỉ đi tiến, huỷ được từ mọi trạng thái chưa kết thúc; `draft` là order đầu của bàn chưa mở. */
/** Giặt là: chỉ đi tiến (được nhảy bước), huỷ khi chưa kết thúc. Khớp luật backend. */
function laundryStatusOptions(current: string): string[] {
  const sequence = LAUNDRY_STATUSES.filter(status => status !== 'cancelled');
  if (['completed', 'cancelled'].includes(current)) return [current];
  // Chờ khách xác nhận giá: chỉ thoát bằng khách đồng ý, kiểm lại hoặc huỷ.
  if (current === 'awaiting_guest') return [current, 'cancelled'];
  const index = sequence.indexOf(current);
  if (index < 0) return LAUNDRY_STATUSES;
  return [...sequence.slice(index), 'cancelled'];
}

function foodOrderStatusOptions(current: string): string[] {
  const sequence = ['draft', ...ORDER_STATUSES.filter(status => status !== 'cancelled')];
  if (['completed', 'cancelled'].includes(current)) return [current];
  const index = sequence.indexOf(current);
  if (index < 0) return ORDER_STATUSES;
  return [current, ...sequence.slice(index + 1), 'cancelled'];
}

export function InboxCard({
  item,
  actor,
  miniApps,
  maintenanceStatusCatalog,
  transportStatusCatalog,
  lostFoundStatusCatalog,
  transportPartners,
  lostFoundStorageLocations,
  transportDispatchDraft,
  lostFoundStorageDraft,
  statusDraft,
  noteDraft,
  maintenanceStageDraft,
  maintenanceMaterialDraft,
  maintenanceAttachments,
  lostFoundAttachments,
  maintenanceDetail,
  maintenanceTimelineExpanded,
  maintenanceUploading,
  lostFoundUploading,
  updating,
  assigning,
  focused,
  isExpanded,
  onStatusChange,
  onNoteChange,
  onTransportDispatchChange,
  onLostFoundStorageChange,
  onMaintenanceStageChange,
  onMaintenanceMaterialChange,
  onUploadMaintenanceAttachments,
  onRemoveMaintenanceAttachment,
  onUploadLostFoundAttachments,
  onRemoveLostFoundAttachment,
  onToggleMaintenanceTimeline,
  onOpenMedia,
  onUpdate,
  onSaveTransportDispatch,
  onStoreLostFound,
  onReleaseLostFound,
  onAddMaintenanceWorkLog,
  onTakeWork,
  onConfirmFoodOrder,
  onHandover,
  onToggleExpanded,
}: InboxCardProps) {
  const miniApp = miniAppForType(item.type, miniApps);
  const statuses =
    item.type === 'food_order'
      ? foodOrderStatusOptions(item.status)
      : item.type === 'laundry_order'
        ? laundryStatusOptions(item.status)
        : item.type === 'transport_request'
          ? transportStatusOptions(item.status, transportStatusCatalog)
          : item.type === 'maintenance_ticket'
            ? maintenanceStatusOptions(item.status, maintenanceStatusCatalog)
            : item.type === 'lost_found_case'
              ? lostFoundStatusOptions(item.status, lostFoundStatusCatalog)
              : SERVICE_STATUSES;

  const maintenanceQuickStatuses =
    item.type === 'maintenance_ticket'
      ? maintenanceNextStatuses(item.status, maintenanceStatusCatalog).filter(status =>
          MAINTENANCE_QUICK_STATUSES.includes(status)
        )
      : [];

  const terminal = ['completed', 'cancelled', 'failed', 'duplicate', 'no_show', 'returned', 'archived'].includes(item.status);
  const transportPriceLocked =
    item.type === 'transport_request' &&
    [
      'guest_confirmed',
      'partner_confirmed',
      'scheduled',
      'in_progress',
      'completed',
      'cancelled',
      'no_show',
    ].includes(item.status);

  const raw = item.raw ?? {};
  const lines = Array.isArray(raw.items) ? raw.items : Array.isArray(raw.lines) ? raw.lines : [];
  const selectedTransportPartner = transportPartners.find(
    partner => partner.id === transportDispatchDraft.partnerId
  );
  const guestNote = raw.note || raw.guestNote || raw.metadata?.note || raw.metadata?.guestNote;
  const playbook = servicePlaybook(item);
  const assignedUserName =
    raw.assignedUserName ||
    raw.metadata?.assignedUserName ||
    raw.assignedUserId ||
    raw.metadata?.assignedUserId;

  const mine = isAssignedToMe(item, actor);
  const canTakeWork =
    item.type === 'service_submission'
      ? !raw.assignedUserId && !terminal
      : item.type === 'lost_found_case'
        ? item.status === 'reported' && !terminal
        : item.status === 'submitted' && !terminal;
  const canHandover = item.type === 'service_submission' && mine && !terminal;

  return (
    <Card
      className={cn(
        'premium-card p-6 border-slate-100 transition-all duration-350',
        focused
          ? 'border-indigo-500 bg-indigo-50/30 ring-2 ring-indigo-500/10 shadow-lg'
          : item.sla?.state === 'overdue'
            ? 'border-rose-200 bg-rose-50/20'
            : 'bg-white shadow-md'
      )}
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1 space-y-4">
          {/* Header row */}
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900 tracking-tight leading-snug">
              {item.title}
            </h2>
            <Badge tone={miniAppTone(miniApp, item.type)} className="scale-95 font-bold tracking-wide">
              {miniApp
                ? miniAppLabel(miniApp)
                : item.type === 'maintenance_ticket'
                  ? 'Bảo trì'
                  : TEXT.service}
            </Badge>
            <Badge tone={slaTone(item.sla?.state)} className="scale-95 font-bold">
              {slaLabel(item.sla?.state, item.status)}
            </Badge>
            {mine && (
              <Badge tone="violet" className="scale-95 font-black uppercase tracking-wider">
                {TEXT.assignedToMe}
              </Badge>
            )}
            {!mine && assignedUserName && (
              <Badge tone="slate" className="scale-95 font-bold">
                {TEXT.assigned}: {assignedUserName}
              </Badge>
            )}
            {canTakeWork && (
              <Badge tone="amber" className="scale-95 font-black uppercase tracking-wider">
                {TEXT.unassigned}
              </Badge>
            )}
            {item.handoverAlert && (
              <Badge tone="red" className="scale-95 font-black uppercase tracking-wider">
                {TEXT.handoverAlert}
              </Badge>
            )}
          </div>

          <p className="text-sm leading-relaxed text-slate-650 font-medium">
            {item.summary || TEXT.dash}
          </p>

          {/* Time & metadata line */}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-slate-400">
            <span>{formatDateTime(item.createdAt)}</span>
            <span>·</span>
            <span>
              {TEXT.source}: {item.sourceApiKeyLabel ?? TEXT.dash}
            </span>
            <span>·</span>
            <span>Session: {item.sessionId ?? TEXT.dash}</span>
          </div>

          <button
            type="button"
            onClick={onToggleExpanded}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-[11px] font-extrabold text-slate-600 transition hover:bg-slate-200"
          >
            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', isExpanded && 'rotate-180')} />
            {isExpanded ? 'Thu gọn' : 'Mở chi tiết'}
          </button>

          {isExpanded && (
            <>
          {/* SLA deadline timer */}
          {item.sla?.dueAt && (
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50/50 px-2.5 py-1 text-xs font-bold text-amber-700 border border-amber-100/40">
              <Clock className="h-3.5 w-3.5" />
              <span>
                {TEXT.due}: {formatDateTime(item.sla.dueAt)} · {item.sla.minutesLeft} {TEXT.minutesLeft}
              </span>
            </div>
          )}

          {/* Type 1: Transport Details */}
          {item.type === 'transport_request' && (
            <div className="grid gap-3.5 rounded-2xl border border-sky-100 bg-sky-50/40 p-4 text-xs text-slate-700 shadow-sm">
              <div className="flex flex-wrap gap-2.5">
                <Badge tone="blue" className="font-extrabold uppercase scale-90">
                  {raw.requestType || 'transport'}
                </Badge>
                {raw.paymentStatus && (
                  <Badge tone={raw.paymentStatus === 'paid' ? 'green' : 'slate'} className="font-extrabold scale-90">
                    {PAYMENT_STATUS_LABEL[raw.paymentStatus] ?? raw.paymentStatus}
                  </Badge>
                )}
                {raw.partnerName && (
                  <Badge tone="slate" className="scale-90 font-bold">
                    Nhà xe: {raw.partnerName}
                  </Badge>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex items-center gap-2">
                  <User className="h-4 w-4 shrink-0 text-sky-600" />
                  <p>
                    <span className="font-bold text-slate-500">Khách:</span>{' '}
                    <span className="font-semibold">
                      {[raw.guestName, raw.guestPhone, raw.contactMethod].filter(Boolean).join(' · ') || TEXT.dash}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 shrink-0 text-sky-600" />
                  <p>
                    <span className="font-bold text-slate-500">Phòng:</span>{' '}
                    <span className="font-semibold">{raw.roomNumber || TEXT.dash}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 shrink-0 text-sky-600" />
                  <p>
                    <span className="font-bold text-slate-500">Đón:</span>{' '}
                    <span className="font-semibold text-slate-800">{raw.pickupLocation || TEXT.dash}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 shrink-0 text-sky-600" />
                  <p>
                    <span className="font-bold text-slate-500">Trả:</span>{' '}
                    <span className="font-semibold text-slate-800">{raw.dropoffLocation || TEXT.dash}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 shrink-0 text-sky-600" />
                  <p>
                    <span className="font-bold text-slate-500">Giờ đón:</span>{' '}
                    <span className="font-semibold text-slate-800">
                      {raw.pickupTime ? formatDateTime(raw.pickupTime) : TEXT.dash}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 shrink-0 text-sky-600" />
                  <p>
                    <span className="font-bold text-slate-500">Chuyến bay:</span>{' '}
                    <span className="font-semibold text-slate-800">
                      {[raw.flightNumber, raw.flightTime ? formatDateTime(raw.flightTime) : '']
                        .filter(Boolean)
                        .join(' · ') || TEXT.dash}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <User className="h-4 w-4 shrink-0 text-sky-600" />
                  <p>
                    <span className="font-bold text-slate-500">Khách/hành lý:</span>{' '}
                    <span className="font-semibold text-slate-850">
                      {raw.passengerCount ?? 1} / {raw.luggageCount ?? 0}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Wrench className="h-4 w-4 shrink-0 text-sky-600" />
                  <p>
                    <span className="font-bold text-slate-500">Xe:</span>{' '}
                    <span className="font-semibold text-slate-800">
                      {[raw.vehiclePreference, raw.vehiclePlate].filter(Boolean).join(' · ') || TEXT.dash}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <DollarSign className="h-4 w-4 shrink-0 text-sky-600" />
                  <p>
                    <span className="font-bold text-slate-500">Báo giá khách:</span>{' '}
                    <span className="font-bold text-slate-900">
                      {raw.guestPrice ? formatMoney(raw.guestPrice, raw.currency) : TEXT.dash}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 shrink-0 text-sky-600" />
                  <p>
                    <span className="font-bold text-slate-500">Tài xế:</span>{' '}
                    <span className="font-semibold">
                      {[raw.driverName, raw.driverPhone].filter(Boolean).join(' · ') || TEXT.dash}
                    </span>
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Type 2: Maintenance ticket details */}
          {item.type === 'maintenance_ticket' && (
            <div className="grid gap-3.5 rounded-2xl border border-amber-100 bg-amber-50/40 p-4 text-xs text-slate-700 shadow-sm">
              <div className="flex flex-wrap gap-2.5">
                <Badge tone="amber" className="font-extrabold uppercase scale-90">Work order</Badge>
                {raw.severity && (
                  <Badge
                    tone={raw.severity === 'urgent' ? 'red' : raw.severity === 'high' ? 'amber' : 'slate'}
                    className="font-extrabold scale-90"
                  >
                    {MAINTENANCE_SEVERITY_LABEL[raw.severity] ?? raw.severity}
                  </Badge>
                )}
                {raw.approvalStatus && (
                  <Badge
                    tone={
                      raw.approvalStatus === 'approved'
                        ? 'green'
                        : raw.approvalStatus === 'rejected'
                          ? 'red'
                          : 'amber'
                    }
                    className="font-extrabold scale-90"
                  >
                    Duyệt: {raw.approvalStatus}
                  </Badge>
                )}
                {raw.materials?.length > 0 && (
                  <Badge tone="slate" className="scale-90 font-bold">Vật tư: {raw.materials.length}</Badge>
                )}
              </div>

              <MaintenanceDuePanel raw={raw} />

              <p className="font-semibold text-slate-600">
                Giai đoạn gần nhất:{' '}
                <span className="font-bold text-slate-900">
                  {maintenanceStageLabel(raw.metadata?.lastWorkStage ?? 'general')}
                </span>
              </p>
              {raw.metadata?.lastWorkNote && (
                <p className="font-semibold text-slate-650 bg-white/70 rounded-xl p-2.5 border border-amber-100/30">
                  Ghi chú gần nhất: <span className="font-medium text-slate-800">{raw.metadata.lastWorkNote}</span>
                </p>
              )}

              <MaintenanceMediaStrip items={raw.attachments ?? []} label="Ảnh lỗi" onOpen={onOpenMedia} />

              <button
                type="button"
                onClick={onToggleMaintenanceTimeline}
                className="w-fit cursor-pointer rounded-full bg-white px-4 py-1.5 text-[10px] font-bold text-amber-800 shadow-sm ring-1 ring-amber-250 transition hover:bg-amber-50 active:scale-95"
              >
                {maintenanceTimelineExpanded ? 'Thu gọn timeline' : 'Xem timeline đầy đủ'}
              </button>

              {maintenanceTimelineExpanded && (
                <MaintenanceTimeline
                  ticket={maintenanceDetail}
                  fallbackTicket={raw}
                  statusCatalog={maintenanceStatusCatalog}
                  onOpenMedia={onOpenMedia}
                />
              )}
            </div>
          )}

          {item.type === 'lost_found_case' && (
            <div className="grid gap-3.5 rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 text-xs text-slate-700 shadow-sm">
              <div className="flex flex-wrap gap-2.5">
                <Badge tone="violet" className="font-extrabold uppercase scale-90">
                  {raw.type === 'found_item' ? 'Đồ tìm thấy' : 'Khách báo mất'}
                </Badge>
                {raw.itemCategory && (
                  <Badge tone="slate" className="font-extrabold scale-90">
                    {raw.itemCategory}
                  </Badge>
                )}
                {Array.isArray(raw.tasks) && raw.tasks.length > 0 && (
                  <Badge tone="amber" className="font-extrabold scale-90">
                    Task: {raw.tasks.filter((task: any) => !['done', 'cancelled'].includes(task.status)).length}/{raw.tasks.length}
                  </Badge>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <InfoLine label="Đồ vật" value={raw.itemName || TEXT.dash} />
                <InfoLine label="Khách" value={[raw.guestName, raw.guestPhone, raw.guestEmail].filter(Boolean).join(' · ') || TEXT.dash} />
                <InfoLine label="Vị trí" value={raw.locationType === 'room' && raw.roomNumber ? `Phòng ${raw.roomNumber}` : raw.locationText || raw.locationType || TEXT.dash} />
                <InfoLine label="Bộ phận" value={raw.assignedDepartmentKey || item.department || TEXT.dash} />
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-wider text-amber-700">Kho lưu trữ</p>
                    <p className="mt-1 text-sm font-extrabold text-amber-950">
                      {lostFoundStorageStatusLabel(raw.storageStatus)} · {raw.storageCode || raw.storageLocation?.code || 'Chưa có kho'}
                      {raw.storageSlot ? ` · ${raw.storageSlot}` : ''}
                    </p>
                    {raw.storageNote && <p className="mt-1 text-xs font-semibold text-amber-800">{raw.storageNote}</p>}
                  </div>
                  <Badge tone={raw.storageStatus === 'stored' ? 'amber' : raw.storageStatus === 'released' ? 'green' : 'slate'} className="font-extrabold scale-90">
                    {lostFoundStorageStatusLabel(raw.storageStatus)}
                  </Badge>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_120px]">
                  <Select
                    value={lostFoundStorageDraft.storageLocationId}
                    onChange={event => onLostFoundStorageChange({ ...lostFoundStorageDraft, storageLocationId: event.target.value })}
                    disabled={terminal || updating}
                  >
                    <option value="">Chọn kho lưu</option>
                    {lostFoundStorageLocations.map(storage => (
                      <option key={storage.id} value={storage.id}>{localizedValue(storage.name) || storage.code}</option>
                    ))}
                  </Select>
                  <Input
                    placeholder="Ngăn/kệ"
                    value={lostFoundStorageDraft.storageSlot}
                    onChange={event => onLostFoundStorageChange({ ...lostFoundStorageDraft, storageSlot: event.target.value })}
                    disabled={terminal || updating}
                  />
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" onClick={onStoreLostFound} disabled={terminal || updating || !lostFoundStorageDraft.storageLocationId}>
                    Lưu kho
                  </Button>
                  <Button size="sm" variant="outline" onClick={onReleaseLostFound} disabled={terminal || updating || raw.storageStatus !== 'stored'}>
                    Xuất kho
                  </Button>
                </div>
              </div>
              {raw.description && (
                <p className="rounded-xl border border-indigo-100/50 bg-white/80 p-3 font-semibold leading-relaxed text-slate-700">
                  {raw.description}
                </p>
              )}
              <MaintenanceMediaStrip items={raw.attachments ?? []} label="Ảnh hồ sơ" onOpen={onOpenMedia} />
              <div className="rounded-xl border border-dashed border-indigo-200 bg-white/70 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-[10px] font-black uppercase text-indigo-800">
                    <ImagePlus className="h-3.5 w-3.5" /> Ảnh bổ sung
                  </p>
                  <label
                    className={cn(
                      'cursor-pointer rounded-lg bg-indigo-600 px-3 py-1.5 text-[10px] font-bold text-white transition hover:bg-indigo-700',
                      terminal && 'cursor-not-allowed bg-slate-100 text-slate-400 hover:bg-slate-100'
                    )}
                  >
                    {lostFoundUploading ? 'Đang tải...' : 'Tải ảnh'}
                    <input
                      type="file"
                      accept="image/*,video/*"
                      multiple
                      disabled={terminal || lostFoundUploading}
                      className="hidden"
                      onChange={event => {
                        onUploadLostFoundAttachments(event.target.files);
                        event.target.value = '';
                      }}
                    />
                  </label>
                </div>
                <MaintenanceMediaStrip
                  items={lostFoundAttachments}
                  label="Chờ lưu"
                  onOpen={onOpenMedia}
                  onRemove={onRemoveLostFoundAttachment}
                />
                {lostFoundAttachments.length > 0 && (
                  <p className="mt-2 text-[10px] font-semibold text-indigo-700">
                    Bấm Cập nhật để lưu ảnh vào timeline.
                  </p>
                )}
              </div>
              {Array.isArray(raw.tasks) && raw.tasks.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[10px] font-black uppercase tracking-wider text-indigo-700">
                    Task cần theo dõi
                  </p>
                  {raw.tasks.slice(0, 4).map((task: any) => (
                    <div key={task.id ?? task.taskCode} className="rounded-xl border border-white bg-white/80 px-3 py-2 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-800">{task.title}</span>
                        <Badge tone={task.status === 'done' ? 'green' : task.status === 'cancelled' ? 'red' : 'amber'} className="scale-90 font-bold">
                          {task.status}
                        </Badge>
                      </div>
                      <p className="mt-1 text-[10px] font-semibold text-slate-400">
                        {task.assignedDepartmentKey || 'frontdesk'} · {task.dueAt ? formatDateTime(task.dueAt) : TEXT.dash}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Alert: Handover warning */}
          {item.handoverAlert && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200/50 bg-amber-50/50 p-3.5 text-xs text-amber-850">
              <Handshake className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-extrabold">
                  {TEXT.handoverAlert}:{' '}
                  <span className="font-black">
                    {availabilityLabel(item.handoverAlert.status ?? 'off_soon', {
                      upcoming_on: TEXT.upcomingOn,
                      idle: TEXT.idle,
                      available: TEXT.available,
                      busy: TEXT.busy,
                      off_soon: TEXT.offSoon,
                      offwork: TEXT.offwork,
                    })}
                  </span>
                </p>
                <p className="mt-1 font-medium">{item.handoverAlert.message}</p>
              </div>
            </div>
          )}

          {/* Action guidance: playbook */}
          {playbook && (
            <div className="rounded-2xl border border-sky-100 bg-sky-50/50 p-4 space-y-2">
              <p className="text-[10px] font-black uppercase tracking-wider text-sky-700 flex items-center gap-1">
                <ListTodo className="h-3.5 w-3.5" /> Playbook xử lý
              </p>
              {playbook.summary && (
                <p className="text-xs font-semibold text-slate-700">{playbook.summary}</p>
              )}
              {Boolean(playbook.checklist?.length) && (
                <ul className="grid gap-1.5 pl-1 text-xs text-slate-700">
                  {playbook.checklist?.map((step, index) => (
                    <li key={`${item.id}-playbook-${step.key || index}`} className="flex gap-2">
                      <span className="font-bold text-sky-500">•</span>
                      <span className="font-medium">{step.label || step.key}</span>
                    </li>
                  ))}
                </ul>
              )}
              {Boolean(playbook.warnings?.length) && (
                <div className="rounded-xl bg-amber-50 px-3 py-2 text-[10px] font-bold text-amber-800">
                  {playbook.warnings?.join(' · ')}
                </div>
              )}
              {playbook.completionNoteTemplate && (
                <p className="text-[10px] font-medium text-slate-405 italic pt-1 border-t border-sky-100/50">
                  Mẫu note: {playbook.completionNoteTemplate}
                </p>
              )}
            </div>
          )}

          {/* Ordered items details */}
          {lines.length > 0 && (
            <div className="rounded-2xl bg-slate-50/70 p-4 border border-slate-100/30">
              <p className="mb-3 text-[10px] font-black uppercase tracking-wider text-slate-400">
                {TEXT.orderedItems}
              </p>
              <div className="grid gap-2.5">
                {lines.map((line: any, index: number) => (
                  <div
                    key={line.id ?? `${item.id}-line-${index}`}
                    className="rounded-xl border border-slate-100 bg-white p-3.5 text-xs shadow-sm hover:shadow transition duration-200"
                  >
                    <div className="flex justify-between gap-3">
                      <span className="font-bold text-slate-800">
                        {lineName(line)} x{line.quantity ?? 1}
                      </span>
                      <span className="shrink-0 font-extrabold text-slate-900">
                        {formatMoney(line.lineTotal ?? line.total ?? line.price)}
                      </span>
                    </div>
                    {lineOptionsText(line) && (
                      <p className="mt-1.5 text-[10px] font-bold text-emerald-600">
                        {lineOptionsText(line)}
                      </p>
                    )}
                    {line.note && (
                      <p className="mt-1 rounded bg-amber-50/65 px-2 py-1 text-[10px] font-bold text-amber-700">
                        Ghi chú món: {line.note}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Giặt là: giặt nhanh, khung lấy đồ, hạn trả */}
          {item.type === 'laundry_order' && (raw.express || raw.pickupTime || raw.promisedAt || raw.metadata?.externalGuest || raw.metadata?.weightKg) && (
            <div className="flex flex-wrap gap-2 rounded-2xl border border-violet-100 bg-violet-50/60 p-3 text-xs font-semibold text-violet-900">
              {raw.express ? <span className="rounded-full bg-amber-500 px-2 py-0.5 text-white">Giặt nhanh</span> : null}
              {raw.metadata?.externalGuest ? <span className="rounded-full bg-sky-600 px-2 py-0.5 text-white">Khách ngoài · {raw.guestPhone ?? ''}</span> : null}
              {raw.metadata?.weightKg ? <span>{raw.metadata.weightKg} kg</span> : null}
              {raw.pickupTime ? <span>Lấy đồ: {raw.pickupTime}</span> : null}
              {raw.promisedAt ? (
                <span className={new Date(raw.promisedAt).getTime() < Date.now() && !terminal && item.status !== 'delivered' ? 'text-red-600' : ''}>
                  Hạn trả: {new Date(raw.promisedAt).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}
                </span>
              ) : null}
            </div>
          )}

          {/* Guest note */}
          {guestNote && (
            <div className="rounded-2xl border border-amber-100 bg-amber-50/50 p-4 text-xs font-semibold text-amber-900 leading-relaxed shadow-sm">
              <span className="font-black uppercase text-[10px] text-amber-800 block mb-1">
                Ghi chú khách hàng
              </span>{' '}
              {guestNote}
            </div>
          )}
            </>
          )}
        </div>

        {/* Right action control panel */}
        {isExpanded && (
        <div className="w-full shrink-0 space-y-4 lg:w-96">
          {item.type === 'food_order' && item.status === 'draft' && (
            <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
              <p className="text-xs font-bold text-amber-900">
                Bàn chưa được mở: khách vừa quét QR và gọi món. Kiểm tra khách đang ngồi tại bàn rồi xác nhận để order vào bếp; nếu không đúng thì chọn huỷ.
              </p>
              {onConfirmFoodOrder && (
                <Button
                  onClick={onConfirmFoodOrder}
                  loading={updating}
                  className="w-full cursor-pointer rounded-xl bg-amber-600 text-xs font-extrabold text-white hover:bg-amber-700"
                >
                  Xác nhận order
                </Button>
              )}
            </div>
          )}

          {/* Status mapping and update trigger */}
          <div className="rounded-2xl bg-slate-50/50 p-4 border border-slate-100">
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-2">
              Trạng thái & Tiến độ
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Select
                value={statusDraft}
                onChange={event => onStatusChange(event.target.value)}
                disabled={terminal}
                className="rounded-xl border-slate-200 bg-white text-xs font-bold focus:ring-indigo-500/20"
              >
                {statuses.map(status => (
                  <option key={status} value={status}>
                    {item.type === 'maintenance_ticket'
                      ? maintenanceStatusLabel(status, maintenanceStatusCatalog)
                      : item.type === 'transport_request'
                        ? transportStatusLabel(status, transportStatusCatalog)
                        : item.type === 'lost_found_case'
                          ? lostFoundStatusLabel(status, lostFoundStatusCatalog)
                          : item.type === 'laundry_order'
                            ? LAUNDRY_STATUS_LABEL[status] ?? status
                            : status}
                  </option>
                ))}
              </Select>
              <Button
                onClick={onUpdate}
                loading={updating}
                disabled={terminal}
                className="cursor-pointer rounded-xl bg-indigo-600 text-xs font-bold text-white hover:bg-indigo-700 shadow-md shadow-indigo-600/10"
              >
                {TEXT.update}
              </Button>
            </div>
          </div>

          {/* Job assignment takeover */}
          {canTakeWork && (
            <Button
              onClick={onTakeWork}
              loading={assigning}
              className="w-full cursor-pointer rounded-xl bg-emerald-600 py-5 text-xs font-extrabold text-white hover:bg-emerald-700 shadow-md shadow-emerald-600/10"
            >
              <UserCheck className="mr-1.5 h-4 w-4" /> {TEXT.takeWork}
            </Button>
          )}

          {/* Type-specific subform 1: Transport Dispatch details builder */}
          {item.type === 'transport_request' && (
            <div className="space-y-3.5 rounded-2xl border border-sky-100 bg-sky-50/40 p-4 shadow-sm">
              <p className="text-[10px] font-black uppercase tracking-wider text-sky-700">
                {TEXT.transportDispatch}
              </p>
              <Select
                value={transportDispatchDraft.partnerId}
                onChange={event =>
                  onTransportDispatchChange({ ...transportDispatchDraft, partnerId: event.target.value })
                }
                disabled={terminal}
                className="rounded-xl border-slate-200 bg-white text-xs font-bold focus:ring-sky-500/20"
              >
                <option value="">Chọn nhà xe</option>
                {transportPartners.map(partner => (
                  <option key={partner.id} value={partner.id}>
                    {partner.name}
                  </option>
                ))}
              </Select>
              {selectedTransportPartner && (
                <div className="rounded-xl border border-sky-100 bg-white p-3 text-xs text-slate-600">
                  <p className="font-bold text-slate-800 leading-tight">
                    {selectedTransportPartner.name}
                  </p>
                  <p className="mt-1 font-semibold text-slate-450">
                    {[selectedTransportPartner.contactName, selectedTransportPartner.phone]
                      .filter(Boolean)
                      .join(' · ') || TEXT.dash}
                  </p>
                  <div className="mt-3.5 flex flex-wrap gap-2">
                    {selectedTransportPartner.phone && (
                      <a
                        className="rounded-lg bg-sky-50 px-2.5 py-1 text-[10px] font-bold text-sky-700 transition hover:bg-sky-100"
                        href={`tel:${selectedTransportPartner.phone}`}
                      >
                        Gọi
                      </a>
                    )}
                    {selectedTransportPartner.zalo && (
                      <button
                        type="button"
                        className="cursor-pointer rounded-lg bg-sky-50 px-2.5 py-1 text-[10px] font-bold text-sky-700 transition hover:bg-sky-100"
                        onClick={() => navigator.clipboard?.writeText(selectedTransportPartner.zalo || '')}
                      >
                        Copy Zalo
                      </button>
                    )}
                    {selectedTransportPartner.whatsapp && (
                      <button
                        type="button"
                        className="cursor-pointer rounded-lg bg-sky-50 px-2.5 py-1 text-[10px] font-bold text-sky-700 transition hover:bg-sky-100"
                        onClick={() =>
                          navigator.clipboard?.writeText(selectedTransportPartner.whatsapp || '')
                        }
                      >
                        WhatsApp
                      </button>
                    )}
                  </div>
                  {selectedTransportPartner.note && (
                    <p className="mt-3.5 rounded bg-amber-50/50 p-2 text-[10px] font-semibold text-amber-800">
                      Chú ý: {selectedTransportPartner.note}
                    </p>
                  )}
                  {Boolean(selectedTransportPartner.vehicleTags?.length) && (
                    <p className="mt-2 text-[10px] font-bold text-slate-400">
                      Loại xe: {selectedTransportPartner.vehicleTags?.join(', ')}
                    </p>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <Input
                  placeholder="Tên tài xế"
                  value={transportDispatchDraft.driverName}
                  onChange={event =>
                    onTransportDispatchChange({ ...transportDispatchDraft, driverName: event.target.value })
                  }
                  disabled={terminal}
                  className="rounded-xl border-slate-200 bg-white text-xs"
                />
                <Input
                  placeholder="SĐT tài xế"
                  value={transportDispatchDraft.driverPhone}
                  onChange={event =>
                    onTransportDispatchChange({ ...transportDispatchDraft, driverPhone: event.target.value })
                  }
                  disabled={terminal}
                  className="rounded-xl border-slate-200 bg-white text-xs"
                />
                <Input
                  placeholder="Biển số xe"
                  value={transportDispatchDraft.vehiclePlate}
                  onChange={event =>
                    onTransportDispatchChange({ ...transportDispatchDraft, vehiclePlate: event.target.value })
                  }
                  disabled={terminal}
                  className="rounded-xl border-slate-200 bg-white text-xs"
                />
                <Input
                  placeholder="Giá nhà xe"
                  value={transportDispatchDraft.partnerPrice}
                  onChange={event =>
                    onTransportDispatchChange({ ...transportDispatchDraft, partnerPrice: event.target.value })
                  }
                  disabled={terminal || transportPriceLocked}
                  className="rounded-xl border-slate-200 bg-white text-xs font-semibold"
                />
                <Input
                  placeholder="Giá báo khách"
                  value={transportDispatchDraft.guestPrice}
                  onChange={event =>
                    onTransportDispatchChange({ ...transportDispatchDraft, guestPrice: event.target.value })
                  }
                  disabled={terminal || transportPriceLocked}
                  className="rounded-xl border-slate-200 bg-white text-xs font-semibold"
                />
              </div>
              {transportPriceLocked && (
                <div className="rounded-xl bg-amber-50 p-3 text-[10px] font-bold text-amber-800 leading-normal border border-amber-100/50">
                  Giá đã khóa sau khi khách xác nhận để tránh lệch thỏa thuận.
                </div>
              )}
              <Textarea
                placeholder="Ghi chú nội bộ điều phối..."
                value={transportDispatchDraft.internalNote}
                onChange={event =>
                  onTransportDispatchChange({ ...transportDispatchDraft, internalNote: event.target.value })
                }
                disabled={terminal}
                className="rounded-xl border-slate-200 bg-white text-xs"
              />
              <Button
                onClick={onSaveTransportDispatch}
                loading={updating}
                disabled={terminal}
                className="w-full cursor-pointer rounded-xl bg-sky-650 text-xs font-bold text-white hover:bg-sky-750 shadow-md shadow-sky-600/10"
              >
                {TEXT.transportSaveDispatch}
              </Button>
            </div>
          )}

          {/* Note drafting area */}
          <Textarea
            placeholder={TEXT.notePlaceholder}
            value={noteDraft}
            onChange={event => onNoteChange(event.target.value)}
            disabled={terminal}
            className="rounded-xl border-slate-200 bg-slate-50/50 hover:bg-slate-50 focus:bg-white text-xs font-medium min-h-[75px]"
          />

          {/* Type-specific subform 2: Maintenance tickets worklog planner */}
          {item.type === 'maintenance_ticket' && (
            <div className="space-y-3.5 rounded-2xl border border-amber-100 bg-amber-50/40 p-4 shadow-sm">
              <div className="flex flex-wrap gap-1.5">
                {maintenanceQuickStatuses.map(status => (
                  <button
                    key={status}
                    type="button"
                    disabled={terminal}
                    onClick={() => onStatusChange(status)}
                    className={cn(
                      'cursor-pointer rounded-full px-3 py-1.5 text-[10px] font-bold ring-1 transition duration-205',
                      statusDraft === status
                        ? 'bg-amber-600 text-white ring-amber-600 shadow'
                        : 'bg-white text-amber-800 ring-amber-200 hover:bg-amber-100/80',
                      terminal && 'cursor-not-allowed opacity-50'
                    )}
                  >
                    {maintenanceStatusLabel(status, maintenanceStatusCatalog)}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Select
                  value={maintenanceStageDraft}
                  onChange={event => onMaintenanceStageChange(event.target.value)}
                  disabled={terminal}
                  className="rounded-xl border-slate-200 bg-white text-xs font-bold focus:ring-amber-500/20"
                >
                  {MAINTENANCE_STAGES.map(stage => (
                    <option key={stage} value={stage}>
                      {maintenanceStageLabel(stage)}
                    </option>
                  ))}
                </Select>
                <Button
                  onClick={onAddMaintenanceWorkLog}
                  loading={updating}
                  disabled={terminal}
                  className="cursor-pointer rounded-xl bg-amber-600 text-xs font-bold text-white hover:bg-amber-700 shadow-md shadow-amber-600/10"
                >
                  Lưu worklog
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <Input
                  placeholder="Tên vật tư"
                  value={maintenanceMaterialDraft.name}
                  onChange={event =>
                    onMaintenanceMaterialChange({ ...maintenanceMaterialDraft, name: event.target.value })
                  }
                  disabled={terminal}
                  className="rounded-xl border-slate-200 bg-white text-xs"
                />
                <Input
                  placeholder="Số lượng"
                  value={maintenanceMaterialDraft.quantity}
                  onChange={event =>
                    onMaintenanceMaterialChange({ ...maintenanceMaterialDraft, quantity: event.target.value })
                  }
                  disabled={terminal}
                  className="rounded-xl border-slate-200 bg-white text-xs"
                />
                <Input
                  placeholder="Đơn giá vật tư"
                  value={maintenanceMaterialDraft.cost}
                  onChange={event =>
                    onMaintenanceMaterialChange({ ...maintenanceMaterialDraft, cost: event.target.value })
                  }
                  disabled={terminal}
                  className="rounded-xl border-slate-200 bg-white text-xs"
                />
                <Input
                  placeholder="Công sửa chữa"
                  value={maintenanceMaterialDraft.laborCost}
                  onChange={event =>
                    onMaintenanceMaterialChange({
                      ...maintenanceMaterialDraft,
                      laborCost: event.target.value,
                    })
                  }
                  disabled={terminal}
                  className="rounded-xl border-slate-200 bg-white text-xs"
                />
              </div>
              <Select
                value={maintenanceMaterialDraft.approvalStatus}
                onChange={event =>
                  onMaintenanceMaterialChange({
                    ...maintenanceMaterialDraft,
                    approvalStatus: event.target.value,
                  })
                }
                disabled={terminal}
                className="rounded-xl border-slate-200 bg-white text-xs font-bold focus:ring-amber-500/20"
              >
                <option value="">Không yêu cầu duyệt chi phí</option>
                <option value="required">Báo cần duyệt chi phí</option>
              </Select>
              <div className="rounded-xl border border-dashed border-amber-250 bg-white/80 p-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-[10px] font-black uppercase text-amber-900">
                    <ImagePlus className="h-3.5 w-3.5" /> Ảnh/chứng từ worklog
                  </p>
                  <label
                    className={cn(
                      'cursor-pointer rounded-lg bg-amber-600 px-3 py-1.5 text-[10px] font-bold text-white transition hover:bg-amber-700',
                      terminal && 'cursor-not-allowed bg-slate-100 text-slate-400 hover:bg-slate-100'
                    )}
                  >
                    {maintenanceUploading ? 'Đang tải...' : 'Tải ảnh'}
                    <input
                      type="file"
                      accept="image/*,video/*"
                      multiple
                      disabled={terminal || maintenanceUploading}
                      className="hidden"
                      onChange={event => {
                        onUploadMaintenanceAttachments(event.target.files);
                        event.target.value = '';
                      }}
                    />
                  </label>
                </div>
                <MaintenanceMediaStrip
                  items={maintenanceAttachments}
                  label="Chứng từ"
                  onOpen={onOpenMedia}
                  onRemove={onRemoveMaintenanceAttachment}
                />
              </div>
            </div>
          )}

          {/* Job handover actions */}
          {canHandover && (
            <div className="grid grid-cols-2 gap-2">
              <Button
                className="cursor-pointer rounded-xl bg-orange-600 text-xs font-bold text-white hover:bg-orange-700 shadow-md shadow-orange-650/10"
                onClick={() => onHandover('next_shift')}
                loading={assigning}
              >
                <Handshake className="mr-1 h-3.5 w-3.5" /> {TEXT.handoverNextShift}
              </Button>
              <Button
                className="cursor-pointer rounded-xl bg-white text-xs font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                onClick={() => onHandover('general_pool')}
                loading={assigning}
              >
                {TEXT.handoverPool}
              </Button>
            </div>
          )}

          {terminal && (
            <p className="text-[10px] font-bold text-slate-400 italic text-center">
              {TEXT.terminalNote}
            </p>
          )}
        </div>
        )}
      </div>
    </Card>
  );
}

// ==========================================
// Embedded Sub-components & Helpers
// ==========================================

function isAssignedToMe(item: InboxItem, actor: Actor | null) {
  const assignedUserId = item.raw?.assignedUserId || item.raw?.metadata?.assignedUserId;
  return Boolean(actor?.userId && assignedUserId && assignedUserId === actor.userId);
}

function lineName(line: any) {
  return (
    line.itemSnapshot?.name?.vi ??
    line.itemSnapshot?.name?.en ??
    line.itemSnapshot?.name ??
    line.itemName ??
    line.name ??
    line.itemId ??
    TEXT.dash
  );
}

function lineOptionsText(line: any) {
  const options = line.options ?? {};
  const parts: string[] = [];
  if (options.size?.label) parts.push(optionLabel(options.size));
  if (Array.isArray(options.toppings)) parts.push(...options.toppings.map(optionLabel));
  if (options.groups && typeof options.groups === 'object') {
    Object.values(options.groups).forEach((value: any) => {
      if (Array.isArray(value)) parts.push(...value.map(optionLabel));
      else if (value) parts.push(optionLabel(value));
    });
  }
  if (line.serviceType) parts.push(String(line.serviceType));
  if (line.itemSnapshot?.serviceType) parts.push(String(line.itemSnapshot.serviceType));
  return parts.filter(Boolean).join(', ');
}

function optionLabel(option: any) {
  if (!option) return '';
  if (typeof option === 'string') return option;
  return option.label?.vi ?? option.label?.en ?? option.label ?? option.value ?? '';
}

function miniAppStatusKey(app: MiniAppCatalog) {
  return app.statusDomain || app.appKey;
}

function fallbackMiniApps(): MiniAppCatalog[] {
  return [
    {
      id: 'fallback-food-order',
      appKey: 'food_order',
      statusDomain: 'food_order',
      name: { vi: 'Đặt món', en: 'Food order' },
      icon: '🍲',
    },
    {
      id: 'fallback-laundry',
      appKey: 'laundry',
      statusDomain: 'laundry_order',
      name: { vi: 'Giặt là', en: 'Laundry' },
      icon: '🧺',
    },
    {
      id: 'fallback-transport',
      appKey: 'transport',
      statusDomain: 'transport_request',
      name: { vi: 'Đặt xe', en: 'Transport' },
      icon: '🚗',
    },
    {
      id: 'fallback-maintenance',
      appKey: 'maintenance',
      statusDomain: 'maintenance_ticket',
      name: { vi: 'Bảo trì', en: 'Maintenance' },
      icon: '🛠️',
    },
    {
      id: 'fallback-lost-found',
      appKey: 'lost_found',
      statusDomain: 'lost_found_case',
      name: { vi: 'Lost & Found', en: 'Lost & Found' },
      icon: '🔎',
    },
  ];
}

function miniAppForType(type: string, catalogs: MiniAppCatalog[]) {
  const rows = catalogs.length ? catalogs : fallbackMiniApps();
  return rows.find(app => miniAppStatusKey(app) === type || app.appKey === type);
}

function miniAppLabel(app: MiniAppCatalog) {
  if (typeof app.name === 'string') return app.name;
  return app.name.vi ?? app.name.en ?? Object.values(app.name).find(Boolean) ?? app.appKey;
}

function miniAppTone(
  app: MiniAppCatalog | undefined,
  type: string
): 'slate' | 'blue' | 'green' | 'amber' | 'red' | 'violet' {
  const color = app?.ui?.tone || app?.ui?.color;
  if (['green', 'violet', 'blue', 'amber', 'red', 'slate'].includes(color)) return color as any;
  if (type === 'food_order') return 'green';
  if (type === 'laundry_order') return 'violet';
  if (type === 'transport_request') return 'blue';
  if (type === 'maintenance_ticket') return 'amber';
  if (type === 'lost_found_case') return 'violet';
  return 'blue';
}

type ServicePlaybook = {
  summary?: string;
  completionNoteTemplate?: string;
  checklist?: Array<{ key?: string; label?: string }>;
  warnings?: string[];
};

function servicePlaybook(item: InboxItem): ServicePlaybook | null {
  if (item.type !== 'service_submission') return null;
  const playbook = item.raw?.service?.metadata?.playbook as ServicePlaybook | undefined;
  if (!playbook || typeof playbook !== 'object') return null;
  if (
    !playbook.summary &&
    !playbook.completionNoteTemplate &&
    !playbook.checklist?.length &&
    !playbook.warnings?.length
  )
    return null;
  return playbook;
}

function maintenanceStageLabel(stage: string) {
  const labels: Record<string, string> = {
    triage: 'Phân loại',
    inspection: 'Kiểm tra lỗi',
    approval: 'Duyệt chi phí',
    repair: 'Sửa chữa',
    parts: 'Vật tư/Nhà cung cấp',
    verification: 'Nghiệm thu',
    completion: 'Hoàn tất',
    general: 'Ghi chú chung',
  };
  return labels[stage] ?? stage;
}

function localizedStatusLabel(item?: StatusCatalogItem) {
  if (!item?.label) return '';
  if (typeof item.label === 'string') return item.label;
  return item.label.vi ?? item.label.en ?? Object.values(item.label).find(Boolean) ?? '';
}

function localizedValue(value?: string | Record<string, string>) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function lostFoundStorageStatusLabel(value?: string) {
  if (value === 'stored') return 'Đang lưu kho';
  if (value === 'released') return 'Đã xuất kho';
  if (value === 'disposed') return 'Đã xử lý bỏ';
  return 'Chưa lưu kho';
}

function maintenanceStatusLabel(status: string, catalog?: StatusCatalogMap) {
  return localizedStatusLabel(catalog?.[status]) || MAINTENANCE_STATUS_LABEL[status] || status;
}

function maintenanceNextStatuses(status: string, catalog?: StatusCatalogMap) {
  const allowedTo = catalog?.[status]?.metadata?.allowedTo;
  return Array.isArray(allowedTo)
    ? allowedTo.filter(Boolean).map(String)
    : MAINTENANCE_ALLOWED_NEXT[status] ?? [];
}

function maintenanceStatusOptions(status: string, catalog?: StatusCatalogMap) {
  return [status, ...maintenanceNextStatuses(status, catalog)].filter(
    (item, index, rows) => rows.indexOf(item) === index
  );
}

function transportStatusLabel(status: string, catalog?: StatusCatalogMap) {
  return localizedStatusLabel(catalog?.[status]) || status;
}

function transportNextStatuses(status: string, catalog?: StatusCatalogMap) {
  const allowedTo = catalog?.[status]?.metadata?.allowedTo;
  return Array.isArray(allowedTo)
    ? allowedTo.filter(Boolean).map(String)
    : TRANSPORT_STATUSES.filter(item => item !== status);
}

function transportStatusOptions(status: string, catalog?: StatusCatalogMap) {
  return [status, ...transportNextStatuses(status, catalog)].filter(
    (item, index, rows) => rows.indexOf(item) === index
  );
}

function lostFoundStatusLabel(status: string, catalog?: StatusCatalogMap) {
  return localizedStatusLabel(catalog?.[status]) || status;
}

function lostFoundNextStatuses(status: string, catalog?: StatusCatalogMap) {
  const allowedTo = catalog?.[status]?.metadata?.allowedTo;
  return Array.isArray(allowedTo)
    ? allowedTo.filter(Boolean).map(String)
    : ['searching', 'found', 'matched', 'returned', 'archived', 'cancelled'].filter(item => item !== status);
}

function lostFoundStatusOptions(status: string, catalog?: StatusCatalogMap) {
  return [status, ...lostFoundNextStatuses(status, catalog)].filter(
    (item, index, rows) => rows.indexOf(item) === index
  );
}

function InfoLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white bg-white/75 px-3 py-2 shadow-sm">
      <p className="text-[10px] font-black uppercase tracking-wider text-indigo-500">{label}</p>
      <p className="mt-1 font-bold leading-relaxed text-slate-800">{value || TEXT.dash}</p>
    </div>
  );
}

function dueText(value?: string) {
  if (!value) return TEXT.dash;
  const diff = new Date(value).getTime() - Date.now();
  const absMinutes = Math.max(1, Math.round(Math.abs(diff) / 60_000));
  if (absMinutes < 60) return diff >= 0 ? `Còn ${absMinutes} phút` : `Quá ${absMinutes} phút`;
  const hours = Math.round(absMinutes / 60);
  if (hours < 48) return diff >= 0 ? `Còn ${hours} giờ` : `Quá ${hours} giờ`;
  const days = Math.round(hours / 24);
  return diff >= 0 ? `Còn ${days} ngày` : `Quá ${days} ngày`;
}

function dueClass(value?: string) {
  if (!value) return 'text-slate-650';
  const diff = new Date(value).getTime() - Date.now();
  if (diff < 0) return 'text-rose-600 font-bold';
  if (diff <= 30 * 60_000) return 'text-amber-600 font-bold';
  return 'text-slate-700';
}

function MaintenanceDuePanel({ raw }: { raw: Record<string, any> }) {
  const responded = Boolean(raw.respondedAt || raw.status !== 'submitted');
  const completed = ['completed', 'cancelled', 'duplicate'].includes(raw.status);
  if (!raw.responseDueAt && !raw.completionDueAt) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {raw.responseDueAt && (
        <div className="rounded-xl border border-slate-100 bg-white/70 p-3 shadow-sm">
          <p className="flex items-center gap-1.5 text-[10px] font-black uppercase text-slate-400">
            <Clock className="h-3.5 w-3.5" /> Hạn phản hồi
          </p>
          <p className={cn('mt-1.5 text-xs font-bold leading-none', responded ? 'text-emerald-600' : dueClass(raw.responseDueAt))}>
            {responded ? 'Đã phản hồi' : dueText(raw.responseDueAt)}
          </p>
          <p className="mt-1 text-[9px] font-bold text-slate-400">
            {formatDateTime(raw.responseDueAt)}
          </p>
        </div>
      )}
      {raw.completionDueAt && (
        <div className="rounded-xl border border-slate-100 bg-white/70 p-3 shadow-sm">
          <p className="flex items-center gap-1.5 text-[10px] font-black uppercase text-slate-400">
            <Clock className="h-3.5 w-3.5" /> Hạn hoàn thành
          </p>
          <p className={cn('mt-1.5 text-xs font-bold leading-none', completed ? 'text-emerald-600' : dueClass(raw.completionDueAt))}>
            {completed ? 'Đã kết thúc' : dueText(raw.completionDueAt)}
          </p>
          <p className="mt-1 text-[9px] font-bold text-slate-400">
            {formatDateTime(raw.completionDueAt)}
          </p>
        </div>
      )}
    </div>
  );
}

function MaintenanceMediaStrip({
  items,
  label,
  onOpen,
  onRemove,
}: {
  items: Array<Record<string, any>>;
  label: string;
  onOpen?: (items: Array<Record<string, any>>, index: number) => void;
  onRemove?: (index: number) => void;
}) {
  const rows = items.filter(item => item?.url);
  if (!rows.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <span className="flex shrink-0 items-center gap-1 text-[10px] font-black uppercase text-slate-400">
        <Camera className="h-3.5 w-3.5 animate-pulse" /> {label}
      </span>
      <div className="flex flex-wrap gap-2">
        {rows.map((item, index) => (
          <div
            key={item.publicId ?? item.url ?? index}
            className="group relative h-14 w-16 shrink-0 overflow-hidden rounded-xl border border-white bg-slate-900 shadow-sm ring-1 ring-slate-100"
          >
            <button type="button" onClick={() => onOpen?.(rows, index)} className="h-full w-full cursor-pointer focus:outline-none">
              {item.type === 'video' || item.resourceType === 'video' ? (
                <video src={item.url} className="h-full w-full object-cover" />
              ) : (
                <img
                  src={item.url}
                  alt={item.originalName ?? 'Ảnh lỗi'}
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-110"
                />
              )}
            </button>
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(index)}
                className="absolute right-1 top-1 cursor-pointer rounded-full bg-white/90 p-1 text-rose-600 opacity-0 shadow hover:bg-white hover:text-rose-700 group-hover:opacity-100 transition-all"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function MaintenanceTimeline({
  ticket,
  fallbackTicket,
  statusCatalog,
  onOpenMedia,
}: {
  ticket?: Record<string, any>;
  fallbackTicket: Record<string, any>;
  statusCatalog: StatusCatalogMap;
  onOpenMedia: (items: Array<Record<string, any>>, index: number) => void;
}) {
  const detail = ticket ?? fallbackTicket;
  const events = Array.isArray(detail.events) ? detail.events : [];

  if (!ticket) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl bg-white/50 p-4 text-xs font-semibold text-slate-450 italic border border-slate-100">
        <Clock className="h-4 w-4 animate-spin text-amber-500" />
        Đang tải timeline...
      </div>
    );
  }

  if (!events.length) {
    return (
      <div className="rounded-xl bg-white/50 p-4 text-center text-xs font-semibold text-slate-400 border border-slate-100">
        Chưa có timeline worklog.
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-2xl bg-white/60 p-4 border border-slate-100/50 shadow-inner max-h-[300px] overflow-y-auto">
      <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
        Timeline lịch sử
      </p>
      <div className="relative border-l border-slate-150 pl-4 space-y-4 ml-1.5 py-1">
        {events.map((event: Record<string, any>, idx: number) => {
          const attachments = Array.isArray(event.attachments) ? event.attachments : [];
          return (
            <div key={event.id ?? `${event.eventType}-${event.createdAt}-${idx}`} className="relative text-xs">
              {/* Timeline dot */}
              <span className="absolute -left-[21px] top-1.5 flex h-2.5 w-2.5 items-center justify-center rounded-full bg-amber-500 ring-4 ring-white" />

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="amber" className="text-[9px] font-black uppercase scale-90">
                      {event.eventType ?? 'worklog'}
                    </Badge>
                    {(event.fromStatus || event.toStatus) && (
                      <span className="text-[10px] font-bold text-slate-500 flex items-center gap-1">
                        {event.fromStatus ? maintenanceStatusLabel(event.fromStatus, statusCatalog) : '—'}
                        <span className="text-[9px] text-slate-350">→</span>
                        {event.toStatus ? maintenanceStatusLabel(event.toStatus, statusCatalog) : '—'}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-bold text-slate-400">
                    {formatDateTime(event.createdAt)}
                  </span>
                </div>

                {event.actor && (
                  <p className="text-[10px] font-bold text-slate-450">
                    Người thực hiện:{' '}
                    <span className="text-slate-700 font-semibold">{event.actor}</span>
                  </p>
                )}
                {event.stage && (
                  <p className="text-[10px] font-bold text-slate-450">
                    Giai đoạn:{' '}
                    <span className="text-slate-700 font-semibold">{maintenanceStageLabel(event.stage)}</span>
                  </p>
                )}
                {event.note && (
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 leading-relaxed text-slate-750 font-medium">
                    {event.note}
                  </div>
                )}

                <MaintenanceMediaStrip items={attachments} label="Ảnh chứng từ" onOpen={onOpenMedia} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
