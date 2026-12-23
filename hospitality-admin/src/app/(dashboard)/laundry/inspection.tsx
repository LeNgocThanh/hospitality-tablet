'use client';
/**
 * Kiểm đồ (sửa dòng, tình trạng + ảnh) và biên bản sự cố / bồi thường, đợt 2c.
 * Giá trong phạm vi khách đồng ý thì áp dụng ngay; vượt phạm vi thì order sang "Chờ khách xác nhận".
 */
import { useEffect, useMemo, useState } from 'react';
import { laundryApi } from '@/api/client';
import type { LocalizedText } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Select } from '@/components/ui';
import { Camera, Plus, RefreshCw, X } from 'lucide-react';

export type Media = { url: string; publicId?: string; type?: 'image' | 'video'; originalName?: string };
type Condition = { tags?: string[]; note?: string; photos?: Media[] };
type OrderLine = { id: string; itemId: string; priceId: string; serviceType: string; quantity: number; weightKg?: string | null; unitPrice: string; lineTotal: string; itemSnapshot?: { name?: LocalizedText; unit?: string; minWeightKg?: number }; condition?: Condition | null; metadata?: Record<string, any> };
type PriceRow = { id: string; itemId: string; serviceType: string; unit?: string; minWeightKg?: string | null; price: string; currency: string; enabled?: boolean };
type ItemRow = { id: string; name: LocalizedText; enabled?: boolean };
export type Incident = {
  id: string; orderId: string; lineId?: string; type: string; status: string; affectedQuantity: number; description?: string;
  photos?: Media[]; compensationMode?: string; compensationAmount?: string; resolutionNote?: string; reportedBy?: string; resolvedBy?: string;
  createdAt: string; resolvedAt?: string; metadata?: Record<string, any>;
};

export const CONDITION_TAGS = [
  { value: 'stain', label: 'Vết bẩn/ố' },
  { value: 'torn', label: 'Rách' },
  { value: 'faded', label: 'Phai màu' },
  { value: 'missing_button', label: 'Mất cúc' },
  { value: 'shrunk', label: 'Co rút' },
  { value: 'other', label: 'Khác' },
];

export const INCIDENT_TYPES = [
  { value: 'damaged', label: 'Hư hỏng' },
  { value: 'lost', label: 'Thất lạc' },
  { value: 'stain_remaining', label: 'Còn vết bẩn' },
  { value: 'shrunk', label: 'Co rút' },
  { value: 'faded', label: 'Phai màu' },
  { value: 'other', label: 'Khác' },
];

export const INCIDENT_STATUS_LABEL: Record<string, string> = { open: 'Mới báo', investigating: 'Đang xử lý', resolved: 'Đã giải quyết', dismissed: 'Bỏ qua' };

export const INSPECTABLE_STATUSES = ['submitted', 'accepted', 'awaiting_guest', 'inspected'];

const SERVICE_LABEL: Record<string, string> = { wash: 'Giặt', dry_clean: 'Giặt khô', iron: 'Là/Ủi', wash_iron: 'Giặt + là' };

const ERROR: Record<string, string> = {
  LAUNDRY_INSPECTION_CLOSED: 'Order đã qua bước kiểm đồ.',
  LAUNDRY_WEIGHT_REQUIRED: 'Dòng tính theo kg cần nhập số kg.',
  LAUNDRY_ORDER_EMPTY: 'Phải còn ít nhất một món.',
  LAUNDRY_PRICE_NOT_FOUND: 'Giá không còn dùng được.',
  LAUNDRY_INCIDENT_RESOLVED: 'Sự cố đã đóng.',
  COMPENSATION_EXCEEDS_CAP: 'Vượt trần bồi thường: cần quản lý thực hiện.',
  REFUND_NEEDS_MANAGER_APPROVAL: 'Vượt ngưỡng hoàn tiền: cần quản lý thực hiện.',
  REFUND_REASON_REQUIRED: 'Cần nhập lý do.',
  PAYMENT_METHOD_INVALID: 'Chọn phương thức trả tiền bồi thường.',
  MEDIA_TOO_LARGE: 'Ảnh quá lớn (tối đa 10 MB).',
  MEDIA_TYPE_UNSUPPORTED: 'Chỉ nhận ảnh hoặc video.',
};

export function laundryErrorMessage(err: any, fallback: string) {
  const code = err?.response?.data?.message;
  return ERROR[code] ?? (typeof code === 'string' ? code : fallback);
}

function pickText(value: LocalizedText | undefined) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function money(value: string | number, currency = 'VND') {
  return `${Number(value ?? 0).toLocaleString('vi-VN')} ${currency}`;
}

/** Chỉ gửi các trường backend nhận (ValidationPipe whitelist). */
function toMedia(data: any): Media {
  return { url: data.url, publicId: data.publicId, type: data.type === 'video' ? 'video' : 'image', originalName: data.originalName };
}

export function PhotoPicker({ hotelSlug, photos, onChange, onError }: { hotelSlug: string; photos: Media[]; onChange: (photos: Media[]) => void; onError: (msg: string) => void }) {
  const [uploading, setUploading] = useState(false);
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    try {
      const added: Media[] = [];
      for (const file of Array.from(files).slice(0, Math.max(0, 10 - photos.length))) {
        const res = await laundryApi.uploadMedia(hotelSlug, file);
        added.push(toMedia(res.data));
      }
      onChange([...photos, ...added]);
    } catch (err) {
      onError(laundryErrorMessage(err, 'Không tải được ảnh'));
    } finally {
      setUploading(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {photos.map((photo, index) => (
        <div key={photo.url} className="relative">
          {photo.type === 'video'
            ? <video src={photo.url} className="h-14 w-14 rounded-lg object-cover" />
            : <a href={photo.url} target="_blank" rel="noreferrer"><img src={photo.url} alt="" className="h-14 w-14 rounded-lg object-cover" /></a>}
          <button type="button" className="absolute -right-1 -top-1 rounded-full bg-white p-0.5 shadow" onClick={() => onChange(photos.filter((_, i) => i !== index))}><X className="h-3 w-3" /></button>
        </div>
      ))}
      {photos.length < 10 ? (
        <label className="flex h-14 w-14 cursor-pointer items-center justify-center rounded-lg border border-dashed text-gray-400 hover:bg-gray-50">
          {uploading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          <input type="file" accept="image/*,video/*" multiple className="hidden" disabled={uploading} onChange={e => { upload(e.target.files); e.target.value = ''; }} />
        </label>
      ) : null}
    </div>
  );
}

type Draft = { lineId?: string; itemId: string; priceId: string; quantity: number; weightKg: string; declared: number; declaredWeight?: number; name: string; tags: string[]; note: string; photos: Media[]; touchedCondition: boolean };

/** Form kiểm đồ cho một order. */
export function InspectionPanel({ hotelSlug, orderId, items, prices, onDone, onClose, onError }: {
  hotelSlug: string;
  orderId: string;
  items: ItemRow[];
  prices: PriceRow[];
  onDone: (msg: string) => void;
  onClose: () => void;
  onError: (msg: string) => void;
}) {
  const [order, setOrder] = useState<any>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState({ itemId: '', priceId: '' });
  const pricesByItem = useMemo(() => {
    const map = new Map<string, PriceRow[]>();
    for (const price of prices) if (price.enabled !== false && SERVICE_LABEL[price.serviceType]) map.set(price.itemId, [...(map.get(price.itemId) ?? []), price]);
    return map;
  }, [prices]);
  const priceById = useMemo(() => new Map(prices.map(price => [price.id, price])), [prices]);

  useEffect(() => {
    laundryApi.getOrder(hotelSlug, orderId).then(res => {
      setOrder(res.data);
      setDrafts((res.data?.lines ?? []).map((line: OrderLine) => ({
        lineId: line.id,
        itemId: line.itemId,
        priceId: line.priceId,
        quantity: line.quantity,
        weightKg: line.weightKg ? String(Number(line.weightKg)) : '',
        declared: line.metadata?.declared?.quantity ?? line.quantity,
        declaredWeight: line.metadata?.declared?.weightKg ?? (line.weightKg ? Number(line.weightKg) : undefined),
        name: pickText(line.itemSnapshot?.name),
        tags: line.condition?.tags ?? [],
        note: line.condition?.note ?? '',
        photos: line.condition?.photos ?? [],
        touchedCondition: false,
      })));
    }).catch(err => onError(laundryErrorMessage(err, 'Không tải được order')));
  }, [hotelSlug, orderId]);

  const lineById = useMemo(() => new Map<string, OrderLine>((order?.lines ?? []).map((line: OrderLine) => [line.id, line])), [order]);

  function unitPrice(draft: Draft) {
    const line = draft.lineId ? lineById.get(draft.lineId) : undefined;
    if (line && line.priceId === draft.priceId) return Number(line.unitPrice);
    return Number(priceById.get(draft.priceId)?.price ?? 0);
  }
  /** Đơn vị và kg tối thiểu: giữ theo ảnh chụp của dòng nếu không đổi giá, đổi giá thì theo bảng giá. */
  function unitOf(draft: Draft) {
    const line = draft.lineId ? lineById.get(draft.lineId) : undefined;
    if (line && line.priceId === draft.priceId) return { perKg: line.itemSnapshot?.unit === 'per_kg', min: Number(line.itemSnapshot?.minWeightKg ?? 0) };
    const price = priceById.get(draft.priceId);
    return { perKg: price?.unit === 'per_kg', min: Number(price?.minWeightKg ?? 0) };
  }
  function lineAmount(draft: Draft) {
    if (draft.quantity === 0) return 0;
    const { perKg, min } = unitOf(draft);
    return perKg ? Math.max(Number(draft.weightKg) || 0, min) * unitPrice(draft) : draft.quantity * unitPrice(draft);
  }
  const subtotal = drafts.reduce((sum, draft) => sum + lineAmount(draft), 0);
  const declaredTotal = Number(order?.metadata?.declaredTotal ?? order?.total ?? 0);
  const consent = order?.metadata?.priceAdjustConsent;

  function patch(index: number, value: Partial<Draft>) {
    setDrafts(current => current.map((draft, i) => (i === index ? { ...draft, ...value } : draft)));
  }

  function addLine() {
    const item = items.find(row => row.id === adding.itemId);
    if (!item || !adding.priceId) return;
    setDrafts(current => [...current, { itemId: item.id, priceId: adding.priceId, quantity: 1, weightKg: '', declared: 0, name: pickText(item.name), tags: [], note: '', photos: [], touchedCondition: false }]);
    setAdding({ itemId: '', priceId: '' });
  }

  async function submit() {
    setSaving(true);
    try {
      const lines = drafts.map(draft => {
        const line = draft.lineId ? lineById.get(draft.lineId) : undefined;
        return {
          lineId: draft.lineId,
          itemId: draft.lineId ? undefined : draft.itemId,
          priceId: !line || line.priceId !== draft.priceId ? draft.priceId : undefined,
          quantity: draft.quantity,
          weightKg: unitOf(draft).perKg && draft.weightKg ? Number(draft.weightKg) : undefined,
          condition: draft.touchedCondition || !draft.lineId ? { tags: draft.tags, note: draft.note || undefined, photos: draft.photos } : undefined,
        };
      });
      const res = await laundryApi.inspectOrder(hotelSlug, orderId, { lines, note: note || undefined });
      onDone(res.data?.outcome === 'pending_guest'
        ? `Vượt phạm vi khách đồng ý: đã gửi giá mới ${money(res.data.total, order.currency)} để khách xác nhận`
        : `Đã kiểm đồ, tổng ${money(res.data?.total ?? 0, order.currency)}`);
    } catch (err) {
      onError(laundryErrorMessage(err, 'Không lưu được kiểm đồ'));
    } finally {
      setSaving(false);
    }
  }

  if (!order) return <Card><CardContent className="p-6 text-sm text-gray-500">Đang tải order…</CardContent></Card>;
  const pending = order.pendingRevision;

  return (
    <Card className="border-indigo-200">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>Kiểm đồ {order.orderCode}</CardTitle>
          <p className="mt-1 text-xs text-gray-500">
            Khách khai {money(declaredTotal, order.currency)}.
            {consent?.accepted
              ? ` Khách đồng ý điều chỉnh${consent.percent ? ` tới ${consent.percent}%` : ''}${consent.amount ? `${consent.percent ? ', tối đa' : ' tới'} ${money(consent.amount, order.currency)}` : ''}; vượt mức này phải chờ khách xác nhận.`
              : ' Khách không đồng ý tự điều chỉnh: tăng giá thì phải chờ khách xác nhận.'}
          </p>
          {pending ? <p className="mt-1 text-xs text-amber-700">Đang chờ khách xác nhận giá {money(pending.totals?.total ?? 0, order.currency)}{pending.rejectedAt ? ` · khách không đồng ý${pending.rejectReason ? `: ${pending.rejectReason}` : ''}` : ''}. Kiểm lại sẽ thay đề xuất này.</p> : null}
        </div>
        <Button variant="ghost" size="icon" onClick={onClose}><X className="h-4 w-4" /></Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {drafts.map((draft, index) => (
          <div key={draft.lineId ?? `new-${index}`} className="space-y-2 rounded-xl border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-40 font-medium">{draft.name}{!draft.lineId ? <Badge variant="info" className="ml-2">Thêm lúc kiểm</Badge> : null}</p>
              <Select value={draft.priceId} onChange={e => patch(index, { priceId: e.target.value })} className="w-40">
                {(pricesByItem.get(draft.itemId) ?? []).map(price => <option key={price.id} value={price.id}>{SERVICE_LABEL[price.serviceType]} · {money(price.price, price.currency)}{price.unit === 'per_kg' ? '/kg' : ''}</option>)}
                {!(pricesByItem.get(draft.itemId) ?? []).some(price => price.id === draft.priceId) ? <option value={draft.priceId}>Giá đã chụp</option> : null}
              </Select>
              <Input type="number" min={0} max={99} value={draft.quantity} onChange={e => patch(index, { quantity: Math.max(0, Math.min(99, Number(e.target.value) || 0)) })} className="w-20" />
              {unitOf(draft).perKg ? (
                <>
                  <Input type="number" min={0.1} max={100} step={0.1} placeholder="kg" value={draft.weightKg} onChange={e => patch(index, { weightKg: e.target.value })} className="w-24" />
                  <span className="text-xs text-gray-500">kg{unitOf(draft).min ? ` (tối thiểu ${unitOf(draft).min})` : ''}</span>
                </>
              ) : null}
              <span className="text-xs text-gray-500">khách khai {draft.declared}{draft.declaredWeight ? ` · ${draft.declaredWeight} kg` : ''}{draft.quantity === 0 ? ' · không gửi' : ''}</span>
              <span className="ml-auto text-sm font-medium">{money(lineAmount(draft), order.currency)}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {CONDITION_TAGS.map(tag => {
                const active = draft.tags.includes(tag.value);
                return (
                  <button key={tag.value} type="button"
                    className={active ? 'rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800' : 'rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600'}
                    onClick={() => patch(index, { tags: active ? draft.tags.filter(t => t !== tag.value) : [...draft.tags, tag.value], touchedCondition: true })}>
                    {tag.label}
                  </button>
                );
              })}
            </div>
            <Input placeholder="Ghi chú tình trạng (vd: ố cổ áo trước khi giặt)" value={draft.note} onChange={e => patch(index, { note: e.target.value, touchedCondition: true })} />
            <PhotoPicker hotelSlug={hotelSlug} photos={draft.photos} onChange={photos => patch(index, { photos, touchedCondition: true })} onError={onError} />
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-gray-50 p-3">
          <Select value={adding.itemId} onChange={e => setAdding({ itemId: e.target.value, priceId: pricesByItem.get(e.target.value)?.[0]?.id ?? '' })} className="w-56">
            <option value="">Thêm món khách quên khai…</option>
            {items.filter(item => item.enabled !== false && pricesByItem.has(item.id)).map(item => <option key={item.id} value={item.id}>{pickText(item.name)}</option>)}
          </Select>
          {adding.itemId ? (
            <Select value={adding.priceId} onChange={e => setAdding({ ...adding, priceId: e.target.value })} className="w-44">
              {(pricesByItem.get(adding.itemId) ?? []).map(price => <option key={price.id} value={price.id}>{SERVICE_LABEL[price.serviceType]} · {money(price.price, price.currency)}{price.unit === 'per_kg' ? '/kg' : ''}</option>)}
            </Select>
          ) : null}
          <Button size="sm" variant="outline" onClick={addLine} disabled={!adding.itemId}><Plus className="h-4 w-4" /> Thêm</Button>
        </div>
        <Input placeholder="Ghi chú kiểm đồ (gửi kèm khi cần khách xác nhận)" value={note} onChange={e => setNote(e.target.value)} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-gray-600">Tiền món sau kiểm: <b>{money(subtotal, order.currency)}</b> <span className="text-xs text-gray-400">(chưa gồm phụ phí nhanh/thuế, tổng cuối do hệ thống tính)</span></p>
          <Button onClick={submit} loading={saving}>Lưu kiểm đồ</Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** Tab sự cố: danh sách, giải quyết/bồi thường. */
export function IncidentsTab({ hotelSlug, onToast }: { hotelSlug: string; onToast: (msg: string, type?: 'success' | 'error') => void }) {
  const [rows, setRows] = useState<Incident[]>([]);
  const [status, setStatus] = useState('');
  const [resolving, setResolving] = useState<Incident | null>(null);
  const [form, setForm] = useState({ note: '', mode: '', amount: '', method: 'cash' });

  async function load() {
    try {
      const res = await laundryApi.listIncidents(hotelSlug, { status: status || undefined });
      setRows(res.data ?? []);
    } catch (err) {
      onToast(laundryErrorMessage(err, 'Không tải được sự cố'), 'error');
    }
  }
  useEffect(() => { if (hotelSlug) load(); }, [hotelSlug, status]);

  async function setIncidentStatus(incident: Incident, next: 'investigating' | 'dismissed') {
    const note = next === 'dismissed' ? prompt('Lý do bỏ qua sự cố') : undefined;
    if (next === 'dismissed' && !note?.trim()) return;
    try {
      await laundryApi.updateIncident(hotelSlug, incident.id, { status: next, note: note ?? undefined });
      await load();
    } catch (err) {
      onToast(laundryErrorMessage(err, 'Không cập nhật được'), 'error');
    }
  }

  async function resolve() {
    if (!resolving || !form.note.trim()) return;
    try {
      await laundryApi.resolveIncident(hotelSlug, resolving.id, {
        note: form.note.trim(),
        compensationMode: form.mode ? (form.mode as 'waive' | 'payout') : undefined,
        compensationAmount: form.mode ? Number(form.amount) : undefined,
        method: form.mode === 'payout' ? form.method : undefined,
      });
      onToast('Đã giải quyết sự cố', 'success');
      setResolving(null);
      setForm({ note: '', mode: '', amount: '', method: 'cash' });
      await load();
    } catch (err) {
      onToast(laundryErrorMessage(err, 'Không giải quyết được'), 'error');
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sự cố đồ giặt</CardTitle>
        <p className="text-xs text-gray-500">Bồi thường bằng giảm tiền (ghi điều chỉnh) hoặc trả tiền cho khách (ghi vào sổ). Vượt trần bồi thường hoặc ngưỡng hoàn tiền thì cần quản lý.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Select value={status} onChange={e => setStatus(e.target.value)} className="w-56">
            <option value="">Tất cả</option>
            {Object.entries(INCIDENT_STATUS_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
          <Button variant="outline" onClick={load}><RefreshCw className="h-4 w-4" /> Tải lại</Button>
        </div>
        {rows.length === 0 ? <Empty message="Chưa có sự cố" /> : (
          <div className="divide-y rounded-xl border">
            {rows.map(incident => (
              <div key={incident.id} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <b>{incident.metadata?.orderCode ?? incident.orderId.slice(0, 8)}</b>
                  {incident.metadata?.roomNumber ? <span className="text-xs text-gray-500">Phòng {incident.metadata.roomNumber}</span> : null}
                  <Badge variant="warning">{INCIDENT_TYPES.find(type => type.value === incident.type)?.label ?? incident.type}</Badge>
                  <Badge variant={incident.status === 'resolved' ? 'success' : incident.status === 'dismissed' ? 'gray' : 'danger'}>{INCIDENT_STATUS_LABEL[incident.status] ?? incident.status}</Badge>
                  {incident.metadata?.itemName ? <span className="text-sm">{pickText(incident.metadata.itemName)} × {incident.affectedQuantity}</span> : null}
                  <span className="ml-auto text-xs text-gray-400">{new Date(incident.createdAt).toLocaleString('vi-VN')} · {incident.reportedBy ?? '—'}</span>
                </div>
                {incident.description ? <p className="text-sm text-gray-700">{incident.description}</p> : null}
                {incident.photos?.length ? (
                  <div className="flex flex-wrap gap-2">
                    {incident.photos.map(photo => <a key={photo.url} href={photo.url} target="_blank" rel="noreferrer"><img src={photo.url} alt="" className="h-14 w-14 rounded-lg object-cover" /></a>)}
                  </div>
                ) : null}
                {incident.status === 'resolved' || incident.status === 'dismissed' ? (
                  <p className="text-xs text-gray-500">
                    {incident.resolutionNote}
                    {incident.compensationAmount ? ` · ${incident.compensationMode === 'payout' ? 'Trả khách' : 'Giảm tiền'} ${money(incident.compensationAmount)}` : ''}
                    {incident.resolvedBy ? ` · ${incident.resolvedBy}` : ''}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {incident.status === 'open' ? <Button size="sm" variant="outline" onClick={() => setIncidentStatus(incident, 'investigating')}>Nhận xử lý</Button> : null}
                    <Button size="sm" onClick={() => { setResolving(incident); setForm({ note: '', mode: '', amount: '', method: 'cash' }); }}>Giải quyết</Button>
                    <Button size="sm" variant="ghost" onClick={() => setIncidentStatus(incident, 'dismissed')}>Bỏ qua</Button>
                  </div>
                )}
                {resolving?.id === incident.id ? (
                  <div className="grid gap-2 rounded-xl bg-gray-50 p-3 md:grid-cols-4">
                    <Input className="md:col-span-4" placeholder="Kết luận / lý do (bắt buộc)" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} />
                    <Select value={form.mode} onChange={e => setForm({ ...form, mode: e.target.value })}>
                      <option value="">Không bồi thường</option>
                      <option value="waive">Giảm tiền phải trả</option>
                      <option value="payout">Trả tiền cho khách</option>
                    </Select>
                    {form.mode ? <Input type="number" min={0} placeholder="Số tiền" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /> : null}
                    {form.mode === 'payout' ? (
                      <Select value={form.method} onChange={e => setForm({ ...form, method: e.target.value })}>
                        <option value="cash">Tiền mặt</option>
                        <option value="bank_transfer">Chuyển khoản</option>
                        <option value="card">Thẻ</option>
                        <option value="other">Khác</option>
                      </Select>
                    ) : null}
                    <div className="flex gap-2">
                      <Button size="sm" onClick={resolve} disabled={!form.note.trim() || (!!form.mode && !(Number(form.amount) > 0))}>Xác nhận</Button>
                      <Button size="sm" variant="ghost" onClick={() => setResolving(null)}>Huỷ</Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Báo sự cố từ một order (chọn món, loại, mô tả, ảnh). */
export function ReportIncidentForm({ hotelSlug, order, onDone, onClose, onError }: {
  hotelSlug: string;
  order: { id: string; orderCode: string; lines?: OrderLine[] };
  onDone: (msg: string) => void;
  onClose: () => void;
  onError: (msg: string) => void;
}) {
  const [lines, setLines] = useState<OrderLine[]>(order.lines ?? []);
  const [form, setForm] = useState({ lineId: '', type: 'damaged', affectedQuantity: 1, description: '' });
  const [photos, setPhotos] = useState<Media[]>([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!order.lines) laundryApi.getOrder(hotelSlug, order.id).then(res => setLines(res.data?.lines ?? [])).catch(() => setLines([]));
  }, [hotelSlug, order.id]);

  async function submit() {
    setSaving(true);
    try {
      await laundryApi.createIncident(hotelSlug, order.id, {
        lineId: form.lineId || undefined,
        type: form.type,
        affectedQuantity: form.lineId ? form.affectedQuantity : undefined,
        description: form.description.trim() || undefined,
        photos,
      });
      onDone('Đã ghi biên bản sự cố');
    } catch (err) {
      onError(laundryErrorMessage(err, 'Không ghi được sự cố'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="border-red-200">
      <CardHeader className="flex flex-row items-start justify-between">
        <CardTitle>Báo sự cố {order.orderCode}</CardTitle>
        <Button variant="ghost" size="icon" onClick={onClose}><X className="h-4 w-4" /></Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2 md:grid-cols-3">
          <Select value={form.lineId} onChange={e => setForm({ ...form, lineId: e.target.value })}>
            <option value="">Cả order / không rõ món</option>
            {lines.map(line => <option key={line.id} value={line.id}>{pickText(line.itemSnapshot?.name)} (×{line.quantity})</option>)}
          </Select>
          <Select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>
            {INCIDENT_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
          </Select>
          {form.lineId ? <Input type="number" min={1} max={99} value={form.affectedQuantity} onChange={e => setForm({ ...form, affectedQuantity: Math.max(1, Number(e.target.value) || 1) })} /> : null}
        </div>
        <Input placeholder="Mô tả" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
        <PhotoPicker hotelSlug={hotelSlug} photos={photos} onChange={setPhotos} onError={onError} />
        <Button onClick={submit} loading={saving}>Ghi biên bản</Button>
      </CardContent>
    </Card>
  );
}
