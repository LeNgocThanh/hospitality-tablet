import { useEffect, useMemo, useState } from 'react';
import { Camera, ClipboardCheck, Plus, TriangleAlert, X } from 'lucide-react';
import { Button, Card, Input, Select } from '@hospitality/ui';
import { staffApi, type InboxItem } from '../api/client';

/**
 * Kiểm đồ và báo sự cố giặt là trên staff web (đợt 2c).
 * Giá trong phạm vi khách đồng ý → áp dụng ngay; vượt → order "Chờ khách xác nhận giá".
 */
type Media = { url: string; publicId?: string; type?: 'image' | 'video'; originalName?: string };
type Draft = { lineId?: string; itemId: string; priceId: string; unitPrice: number; originalPriceId?: string; perKg: boolean; minWeightKg: number; quantity: number; weightKg: string; declared: number; declaredWeight?: number; name: string; tags: string[]; note: string; photos: Media[]; touched: boolean };

const INSPECTABLE = ['submitted', 'accepted', 'awaiting_guest', 'inspected'];
const SERVICE_LABEL: Record<string, string> = { wash: 'Giặt', dry_clean: 'Giặt khô', iron: 'Là/Ủi', wash_iron: 'Giặt + là' };
const TAGS = [
  { value: 'stain', label: 'Bẩn/ố' },
  { value: 'torn', label: 'Rách' },
  { value: 'faded', label: 'Phai màu' },
  { value: 'missing_button', label: 'Mất cúc' },
  { value: 'shrunk', label: 'Co rút' },
  { value: 'other', label: 'Khác' },
];
const INCIDENT_TYPES = [
  { value: 'damaged', label: 'Hư hỏng' },
  { value: 'lost', label: 'Thất lạc' },
  { value: 'stain_remaining', label: 'Còn vết bẩn' },
  { value: 'shrunk', label: 'Co rút' },
  { value: 'faded', label: 'Phai màu' },
  { value: 'other', label: 'Khác' },
];
const ERROR: Record<string, string> = {
  LAUNDRY_INSPECTION_CLOSED: 'Order đã qua bước kiểm đồ.',
  LAUNDRY_ORDER_EMPTY: 'Phải còn ít nhất một món.',
  LAUNDRY_PRICE_NOT_FOUND: 'Giá không còn dùng được.',
  LAUNDRY_ORDER_CANCELLED: 'Order đã huỷ.',
  LAUNDRY_WEIGHT_REQUIRED: 'Dòng tính theo kg cần nhập số kg.',
};

function pickText(value: any) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}
function money(value: number | string) {
  return `${Number(value ?? 0).toLocaleString('vi-VN')}đ`;
}
function errorText(err: any, fallback: string) {
  const code = err?.response?.data?.message;
  return ERROR[code] ?? (typeof code === 'string' ? code : fallback);
}

function Photos({ hotelSlug, photos, onChange, onError }: { hotelSlug: string; photos: Media[]; onChange: (photos: Media[]) => void; onError: (msg: string) => void }) {
  const [uploading, setUploading] = useState(false);
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    try {
      const added: Media[] = [];
      for (const file of Array.from(files).slice(0, Math.max(0, 10 - photos.length))) {
        const res = await staffApi.uploadLaundryMedia(file, { hotelSlug });
        added.push({ url: res.data.url, publicId: res.data.publicId, type: res.data.type === 'video' ? 'video' : 'image', originalName: res.data.originalName });
      }
      onChange([...photos, ...added]);
    } catch (err) {
      onError(errorText(err, 'Không tải được ảnh'));
    } finally {
      setUploading(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {photos.map((photo, index) => (
        <div key={photo.url} className="relative">
          <img src={photo.url} alt="" className="h-12 w-12 rounded-lg object-cover" />
          <button type="button" className="absolute -right-1 -top-1 rounded-full bg-white p-0.5 shadow" onClick={() => onChange(photos.filter((_, i) => i !== index))}><X className="h-3 w-3" /></button>
        </div>
      ))}
      {photos.length < 10 && (
        <label className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-lg border border-dashed text-slate-400">
          <Camera className={uploading ? 'h-4 w-4 animate-pulse' : 'h-4 w-4'} />
          <input type="file" accept="image/*" capture="environment" multiple className="hidden" disabled={uploading} onChange={e => { upload(e.target.files); e.target.value = ''; }} />
        </label>
      )}
    </div>
  );
}

export function LaundryInspectionPanel({ item, hotelSlug, onDone, onError }: { item: InboxItem; hotelSlug: string; onDone: (msg: string) => void; onError: (msg: string) => void }) {
  const [mode, setMode] = useState<'none' | 'inspect' | 'incident'>('none');
  const [order, setOrder] = useState<Record<string, any> | null>(null);
  const [catalog, setCatalog] = useState<{ items: any[]; prices: any[] }>({ items: [], prices: [] });
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [note, setNote] = useState('');
  const [adding, setAdding] = useState({ itemId: '', priceId: '' });
  const [incident, setIncident] = useState({ lineId: '', type: 'damaged', affectedQuantity: 1, description: '' });
  const [incidentPhotos, setIncidentPhotos] = useState<Media[]>([]);
  const [saving, setSaving] = useState(false);
  const canInspect = INSPECTABLE.includes(item.status);

  const pricesByItem = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const price of catalog.prices) map.set(price.itemId, [...(map.get(price.itemId) ?? []), price]);
    return map;
  }, [catalog]);
  const priceById = useMemo(() => new Map(catalog.prices.map(price => [price.id, price])), [catalog]);

  async function open(next: 'inspect' | 'incident') {
    if (mode === next) { setMode('none'); return; }
    try {
      const [orderRes, catalogRes] = await Promise.all([
        staffApi.getLaundryOrder(item.sourceId, { hotelSlug }),
        next === 'inspect' ? staffApi.laundryCatalog({ hotelSlug }) : Promise.resolve({ data: catalog }),
      ]);
      setOrder(orderRes.data);
      setCatalog({ items: catalogRes.data.items ?? [], prices: catalogRes.data.prices ?? [] });
      setDrafts((orderRes.data.lines ?? []).map((line: any) => ({
        lineId: line.id,
        itemId: line.itemId,
        priceId: line.priceId,
        originalPriceId: line.priceId,
        unitPrice: Number(line.unitPrice),
        perKg: line.itemSnapshot?.unit === 'per_kg',
        minWeightKg: Number(line.itemSnapshot?.minWeightKg ?? 0),
        quantity: line.quantity,
        weightKg: line.weightKg ? String(Number(line.weightKg)) : '',
        declared: line.metadata?.declared?.quantity ?? line.quantity,
        declaredWeight: line.metadata?.declared?.weightKg ?? (line.weightKg ? Number(line.weightKg) : undefined),
        name: pickText(line.itemSnapshot?.name),
        tags: line.condition?.tags ?? [],
        note: line.condition?.note ?? '',
        photos: line.condition?.photos ?? [],
        touched: false,
      })));
      setMode(next);
    } catch (err) {
      onError(errorText(err, 'Không tải được order'));
    }
  }

  function patch(index: number, value: Partial<Draft>) {
    setDrafts(current => current.map((draft, i) => (i === index ? { ...draft, ...value } : draft)));
  }
  function priceOf(draft: Draft) {
    return draft.priceId === draft.originalPriceId ? draft.unitPrice : Number(priceById.get(draft.priceId)?.price ?? 0);
  }
  /** Đơn vị: giữ theo dòng nếu không đổi giá, đổi giá thì theo bảng giá. */
  function unitOf(draft: Draft) {
    if (draft.priceId === draft.originalPriceId) return { perKg: draft.perKg, min: draft.minWeightKg };
    const price = priceById.get(draft.priceId);
    return { perKg: price?.unit === 'per_kg', min: Number(price?.minWeightKg ?? 0) };
  }
  function amountOf(draft: Draft) {
    if (draft.quantity === 0) return 0;
    const { perKg, min } = unitOf(draft);
    return perKg ? Math.max(Number(draft.weightKg) || 0, min) * priceOf(draft) : draft.quantity * priceOf(draft);
  }

  async function submitInspection() {
    setSaving(true);
    try {
      const lines = drafts.map(draft => ({
        lineId: draft.lineId,
        itemId: draft.lineId ? undefined : draft.itemId,
        priceId: draft.priceId !== draft.originalPriceId ? draft.priceId : undefined,
        quantity: draft.quantity,
        weightKg: unitOf(draft).perKg && draft.weightKg ? Number(draft.weightKg) : undefined,
        condition: draft.touched || !draft.lineId ? { tags: draft.tags, note: draft.note || undefined, photos: draft.photos } : undefined,
      }));
      const res = await staffApi.inspectLaundryOrder(item.sourceId, { lines, note: note || undefined }, { hotelSlug });
      setMode('none');
      onDone(res.data.outcome === 'pending_guest'
        ? `Giá mới ${money(res.data.total)} vượt phạm vi khách đồng ý: đã gửi khách xác nhận.`
        : `Đã kiểm đồ, tổng ${money(res.data.total)}.`);
    } catch (err) {
      onError(errorText(err, 'Không lưu được kiểm đồ'));
    } finally {
      setSaving(false);
    }
  }

  async function submitIncident() {
    setSaving(true);
    try {
      await staffApi.reportLaundryIncident(item.sourceId, {
        lineId: incident.lineId || undefined,
        type: incident.type,
        affectedQuantity: incident.lineId ? incident.affectedQuantity : undefined,
        description: incident.description.trim() || undefined,
        photos: incidentPhotos,
      }, { hotelSlug });
      setMode('none');
      setIncident({ lineId: '', type: 'damaged', affectedQuantity: 1, description: '' });
      setIncidentPhotos([]);
      onDone('Đã ghi biên bản sự cố, quản lý sẽ xử lý bồi thường.');
    } catch (err) {
      onError(errorText(err, 'Không ghi được sự cố'));
    } finally {
      setSaving(false);
    }
  }

  if (item.status === 'cancelled') return null;
  const pending = order?.pendingRevision ?? (item.raw as any)?.pendingRevision;
  const subtotal = drafts.reduce((sum, draft) => sum + amountOf(draft), 0);

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap gap-2">
        {canInspect && <Button size="sm" variant={mode === 'inspect' ? 'default' : 'outline'} leftIcon={<ClipboardCheck className="h-4 w-4" />} onClick={() => open('inspect')}>Kiểm đồ</Button>}
        <Button size="sm" variant={mode === 'incident' ? 'destructive' : 'outline'} leftIcon={<TriangleAlert className="h-4 w-4" />} onClick={() => open('incident')}>Báo sự cố</Button>
      </div>
      {pending && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          Chờ khách xác nhận giá {money(pending.totals?.total ?? 0)}
          {pending.rejectedAt ? ` · khách không đồng ý${pending.rejectReason ? `: ${pending.rejectReason}` : ''}. Gọi khách rồi kiểm lại hoặc huỷ.` : ''}
        </p>
      )}

      {mode === 'inspect' && order && (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            Khách khai {money(order.metadata?.declaredTotal ?? order.total)}.
            {order.metadata?.priceAdjustConsent?.accepted ? ' Khách đồng ý điều chỉnh trong phạm vi khách sạn.' : ' Khách không đồng ý tự điều chỉnh: tăng giá phải chờ khách.'}
          </p>
          {drafts.map((draft, index) => (
            <div key={draft.lineId ?? `new-${index}`} className="space-y-2 rounded-xl border border-slate-200 p-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <b className="min-w-28">{draft.name}</b>
                <Select value={draft.priceId} onChange={e => patch(index, { priceId: e.target.value })} className="w-36">
                  {(pricesByItem.get(draft.itemId) ?? []).map(price => <option key={price.id} value={price.id}>{SERVICE_LABEL[price.serviceType] ?? price.serviceType} · {money(price.price)}{price.unit === 'per_kg' ? '/kg' : ''}</option>)}
                  {!(pricesByItem.get(draft.itemId) ?? []).some(price => price.id === draft.priceId) && <option value={draft.priceId}>Giá đã chụp</option>}
                </Select>
                <Input type="number" min={0} max={99} value={draft.quantity} onChange={e => patch(index, { quantity: Math.max(0, Math.min(99, Number(e.target.value) || 0)) })} className="w-16" />
                {unitOf(draft).perKg && (
                  <>
                    <Input type="number" min={0.1} max={100} step={0.1} placeholder="kg" value={draft.weightKg} onChange={e => patch(index, { weightKg: e.target.value })} className="w-20" />
                    <span className="text-xs text-slate-500">kg{unitOf(draft).min ? ` (tối thiểu ${unitOf(draft).min})` : ''}</span>
                  </>
                )}
                <span className="text-xs text-slate-500">khai {draft.declared}{draft.declaredWeight ? ` · ${draft.declaredWeight} kg` : ''}</span>
                <span className="ml-auto text-xs font-semibold">{money(amountOf(draft))}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {TAGS.map(tag => {
                  const active = draft.tags.includes(tag.value);
                  return (
                    <button key={tag.value} type="button"
                      className={active ? 'rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800' : 'rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600'}
                      onClick={() => patch(index, { tags: active ? draft.tags.filter(t => t !== tag.value) : [...draft.tags, tag.value], touched: true })}>
                      {tag.label}
                    </button>
                  );
                })}
              </div>
              <Input placeholder="Ghi chú tình trạng" value={draft.note} onChange={e => patch(index, { note: e.target.value, touched: true })} />
              <Photos hotelSlug={hotelSlug} photos={draft.photos} onChange={photos => patch(index, { photos, touched: true })} onError={onError} />
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <Select value={adding.itemId} onChange={e => setAdding({ itemId: e.target.value, priceId: pricesByItem.get(e.target.value)?.[0]?.id ?? '' })} className="w-48">
              <option value="">Thêm món khách quên khai…</option>
              {catalog.items.filter(row => pricesByItem.has(row.id)).map(row => <option key={row.id} value={row.id}>{pickText(row.name)}</option>)}
            </Select>
            {adding.itemId && (
              <Select value={adding.priceId} onChange={e => setAdding({ ...adding, priceId: e.target.value })} className="w-36">
                {(pricesByItem.get(adding.itemId) ?? []).map(price => <option key={price.id} value={price.id}>{SERVICE_LABEL[price.serviceType] ?? price.serviceType} · {money(price.price)}{price.unit === 'per_kg' ? '/kg' : ''}</option>)}
              </Select>
            )}
            <Button size="sm" variant="ghost" leftIcon={<Plus className="h-4 w-4" />} disabled={!adding.itemId} onClick={() => {
              const row = catalog.items.find(entry => entry.id === adding.itemId);
              if (!row || !adding.priceId) return;
              const price = priceById.get(adding.priceId);
              setDrafts(current => [...current, { itemId: row.id, priceId: adding.priceId, originalPriceId: adding.priceId, unitPrice: Number(price?.price ?? 0), perKg: price?.unit === 'per_kg', minWeightKg: Number(price?.minWeightKg ?? 0), quantity: 1, weightKg: '', declared: 0, name: pickText(row.name), tags: [], note: '', photos: [], touched: false }]);
              setAdding({ itemId: '', priceId: '' });
            }}>Thêm</Button>
          </div>
          <Input placeholder="Ghi chú kiểm đồ (gửi khách nếu cần xác nhận)" value={note} onChange={e => setNote(e.target.value)} />
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm">Tiền món: <b>{money(subtotal)}</b></span>
            <Button size="sm" loading={saving} onClick={submitInspection}>Lưu kiểm đồ</Button>
          </div>
        </div>
      )}

      {mode === 'incident' && order && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Select value={incident.lineId} onChange={e => setIncident({ ...incident, lineId: e.target.value })} className="w-48">
              <option value="">Cả order / không rõ món</option>
              {(order.lines ?? []).map((line: any) => <option key={line.id} value={line.id}>{pickText(line.itemSnapshot?.name)} (×{line.quantity})</option>)}
            </Select>
            <Select value={incident.type} onChange={e => setIncident({ ...incident, type: e.target.value })} className="w-36">
              {INCIDENT_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
            </Select>
            {incident.lineId && <Input type="number" min={1} max={99} value={incident.affectedQuantity} onChange={e => setIncident({ ...incident, affectedQuantity: Math.max(1, Number(e.target.value) || 1) })} className="w-16" />}
          </div>
          <Input placeholder="Mô tả sự cố" value={incident.description} onChange={e => setIncident({ ...incident, description: e.target.value })} />
          <Photos hotelSlug={hotelSlug} photos={incidentPhotos} onChange={setIncidentPhotos} onError={onError} />
          <Button size="sm" variant="destructive" loading={saving} onClick={submitIncident}>Ghi biên bản</Button>
        </div>
      )}
    </Card>
  );
}
