'use client';

import { useEffect, useMemo, useState } from 'react';
import { platformApi } from '@/api/client';
import type { StatusCatalog } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Label, Select, Spinner } from '@/components/ui';

const EMPTY = {
  domain: 'maintenance_ticket',
  value: '',
  labelVi: '',
  labelEn: '',
  group: 'active',
  terminal: false,
  priority: 0,
  color: '',
  icon: '',
  stage: '',
  allowedTo: [] as string[],
  metadataRows: [] as Array<{ key: string; value: string }>,
};

const DOMAIN_OPTIONS = ['maintenance_ticket', 'service_submission', 'food_order', 'laundry_order', 'transport_request'];
const GROUP_OPTIONS = ['active', 'ended', 'error'];
const STAGE_OPTIONS = ['triage', 'inspection', 'approval', 'parts', 'repair', 'verification', 'completion', 'general'];

function pickText(value: any) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function localized(value: any, lang: 'vi' | 'en') {
  if (!value) return '';
  if (typeof value === 'string') return lang === 'vi' ? value : '';
  return value[lang] ?? '';
}

function valueToInput(value: unknown) {
  if (typeof value === 'string') return value;
  return JSON.stringify(value ?? '');
}

function inputToValue(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (['true', 'false', 'null'].includes(trimmed)) return JSON.parse(trimmed);
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return value;
    }
  }
  return value;
}

function rowsFromMetadata(metadata?: Record<string, any>) {
  return Object.entries(metadata ?? {})
    .filter(([key]) => key !== 'allowedTo' && key !== 'stage')
    .map(([key, value]) => ({ key, value: valueToInput(value) }));
}

function metadataFromRows(rows: Array<{ key: string; value: string }>, stage: string, allowedTo: string[]) {
  const metadata = rows.reduce<Record<string, any>>((acc, row) => {
    const key = row.key.trim();
    if (!key) return acc;
    acc[key] = inputToValue(row.value);
    return acc;
  }, {});
  if (stage.trim()) metadata.stage = stage.trim();
  metadata.allowedTo = allowedTo;
  return metadata;
}

export default function PlatformStatusesPage() {
  const [rows, setRows] = useState<StatusCatalog[]>([]);
  const [form, setForm] = useState({ ...EMPTY });
  const [editingId, setEditingId] = useState('');
  const [domainFilter, setDomainFilter] = useState('maintenance_ticket');
  const [loading, setLoading] = useState(true);

  const filteredRows = useMemo(() => rows.filter(item => !domainFilter || item.domain === domainFilter), [rows, domainFilter]);
  const domains = useMemo(() => Array.from(new Set([...DOMAIN_OPTIONS, ...rows.map(item => item.domain)])).sort(), [rows]);
  const statusOptions = useMemo(() => rows
    .filter(item => item.domain === form.domain && item.value !== form.value)
    .sort((left, right) => (left.priority ?? 0) - (right.priority ?? 0)), [rows, form.domain, form.value]);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try {
      const res = await platformApi.statuses();
      setRows(res.data ?? []);
    } finally {
      setLoading(false);
    }
  }

  function resetForm() {
    setEditingId('');
    setForm({ ...EMPTY, domain: domainFilter || 'maintenance_ticket' });
  }

  function edit(item: StatusCatalog) {
    setEditingId(item.id);
    setForm({
      domain: item.domain,
      value: item.value,
      labelVi: localized(item.label, 'vi'),
      labelEn: localized(item.label, 'en'),
      group: item.group ?? 'active',
      terminal: item.terminal ?? false,
      priority: item.priority ?? 0,
      color: item.color ?? '',
      icon: item.icon ?? '',
      stage: item.metadata?.stage ?? '',
      allowedTo: Array.isArray(item.metadata?.allowedTo) ? item.metadata.allowedTo : [],
      metadataRows: rowsFromMetadata(item.metadata),
    });
  }

  function toggleAllowedTo(value: string) {
    setForm(current => ({
      ...current,
      allowedTo: current.allowedTo.includes(value)
        ? current.allowedTo.filter(item => item !== value)
        : [...current.allowedTo, value],
    }));
  }

  function updateMetadataRow(index: number, patch: Partial<{ key: string; value: string }>) {
    setForm(current => ({
      ...current,
      metadataRows: current.metadataRows.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row),
    }));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const payload = {
      domain: form.domain.trim(),
      value: form.value.trim(),
      label: { vi: form.labelVi.trim(), en: form.labelEn.trim() },
      group: form.group,
      terminal: form.terminal,
      priority: Number(form.priority ?? 0),
      color: form.color.trim() || undefined,
      icon: form.icon.trim() || undefined,
      metadata: metadataFromRows(form.metadataRows, form.stage, form.allowedTo),
    };
    if (editingId) await platformApi.updateStatus(editingId, payload);
    else await platformApi.createStatus(payload);
    resetForm();
    await load();
  }

  async function remove(id: string) {
    if (!confirm('Xóa trạng thái gốc này?')) return;
    await platformApi.deleteStatus(id);
    await load();
  }

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;

  return (
    <div className="space-y-6 p-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-950">Status Catalog</h1>
        <p className="mt-2 text-slate-500">Quản lý trạng thái gốc, thứ tự hiển thị và workflow chuyển trạng thái cho từng domain.</p>
      </div>

      <Card>
        <CardHeader><CardTitle>{editingId ? 'Sửa trạng thái' : 'Tạo trạng thái'}</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={save} className="space-y-5">
            <div className="grid gap-3 md:grid-cols-4">
              <div className="space-y-1.5">
                <Label>Domain</Label>
                <Select value={form.domain} onChange={e => setForm({ ...form, domain: e.target.value, allowedTo: [] })}>
                  {domains.map(domain => <option key={domain} value={domain}>{domain}</option>)}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Mã trạng thái</Label>
                <Input value={form.value} onChange={e => setForm({ ...form, value: e.target.value })} placeholder="approval_required" required />
              </div>
              <div className="space-y-1.5">
                <Label>Label VI</Label>
                <Input value={form.labelVi} onChange={e => setForm({ ...form, labelVi: e.target.value })} placeholder="Cần duyệt chi phí" required />
              </div>
              <div className="space-y-1.5">
                <Label>Label EN</Label>
                <Input value={form.labelEn} onChange={e => setForm({ ...form, labelEn: e.target.value })} placeholder="Approval required" />
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-5">
              <div className="space-y-1.5">
                <Label>Group</Label>
                <Select value={form.group} onChange={e => setForm({ ...form, group: e.target.value })}>
                  {GROUP_OPTIONS.map(group => <option key={group} value={group}>{group}</option>)}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Priority</Label>
                <Input type="number" value={form.priority} onChange={e => setForm({ ...form, priority: Number(e.target.value) })} />
              </div>
              <div className="space-y-1.5">
                <Label>Stage</Label>
                <Select value={form.stage} onChange={e => setForm({ ...form, stage: e.target.value })}>
                  <option value="">Không gán stage</option>
                  {STAGE_OPTIONS.map(stage => <option key={stage} value={stage}>{stage}</option>)}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Icon</Label>
                <Input value={form.icon} onChange={e => setForm({ ...form, icon: e.target.value })} placeholder="🛠️" />
              </div>
              <div className="space-y-1.5">
                <Label>Color</Label>
                <Input value={form.color} onChange={e => setForm({ ...form, color: e.target.value })} placeholder="#f59e0b" />
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={form.terminal} onChange={e => setForm({ ...form, terminal: e.target.checked, group: e.target.checked ? 'ended' : form.group })} />
              Trạng thái kết thúc
            </label>

            <div className="rounded-xl border border-slate-200 p-4">
              <div>
                <p className="font-semibold text-slate-900">Trạng thái kế tiếp hợp lệ</p>
                <p className="mt-1 text-xs text-slate-500">Đây là `metadata.allowedTo`. FE chỉ hiển thị các trạng thái này và backend sẽ chặn nếu API gửi sai luồng.</p>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {statusOptions.length === 0 ? (
                  <span className="text-sm text-slate-400">Chưa có trạng thái khác cùng domain.</span>
                ) : statusOptions.map(item => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => toggleAllowedTo(item.value)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium ${form.allowedTo.includes(item.value) ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600'}`}
                  >
                    {pickText(item.label) || item.value}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-900">Metadata mở rộng</p>
                  <p className="mt-1 text-xs text-slate-500">Nhập theo key/value. `stage` và `allowedTo` đã có UI riêng phía trên.</p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={() => setForm({ ...form, metadataRows: [...form.metadataRows, { key: '', value: '' }] })}>Thêm dòng</Button>
              </div>
              <div className="mt-3 space-y-2">
                {form.metadataRows.length === 0 ? (
                  <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">Chưa có metadata mở rộng.</p>
                ) : form.metadataRows.map((row, index) => (
                  <div key={index} className="grid grid-cols-[minmax(0,220px)_minmax(0,1fr)_40px] gap-2">
                    <Input value={row.key} onChange={e => updateMetadataRow(index, { key: e.target.value })} placeholder="key" />
                    <Input value={row.value} onChange={e => updateMetadataRow(index, { value: e.target.value })} placeholder="value" />
                    <button type="button" className="rounded-lg text-red-500 hover:bg-red-50" onClick={() => setForm({ ...form, metadataRows: form.metadataRows.filter((_, rowIndex) => rowIndex !== index) })}>×</button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <Button type="submit">{editingId ? 'Lưu thay đổi' : 'Tạo trạng thái'}</Button>
              {editingId && <Button type="button" variant="outline" onClick={resetForm}>Hủy</Button>}
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Danh sách trạng thái</CardTitle>
            <Select value={domainFilter} onChange={e => { setDomainFilter(e.target.value); setForm(current => ({ ...current, domain: e.target.value || current.domain })); }} className="w-72">
              <option value="">Tất cả domain</option>
              {domains.map(domain => <option key={domain} value={domain}>{domain}</option>)}
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {filteredRows.length === 0 ? <Empty message="Chưa có trạng thái" /> : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-slate-500">
                  <tr>
                    <th className="p-3 font-medium">Trạng thái</th>
                    <th className="p-3 font-medium">Domain</th>
                    <th className="p-3 font-medium">Group</th>
                    <th className="p-3 font-medium">Priority</th>
                    <th className="p-3 font-medium">Stage</th>
                    <th className="p-3 font-medium">Allowed next</th>
                    <th className="p-3 font-medium">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredRows.map(item => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="p-3">
                        <p className="font-semibold text-slate-950">{item.icon} {pickText(item.label)}</p>
                        <p className="text-xs text-slate-500">{item.value}</p>
                      </td>
                      <td className="p-3">{item.domain}</td>
                      <td className="p-3"><Badge variant={item.terminal ? 'gray' : item.group === 'error' ? 'danger' : 'info'}>{item.group}{item.terminal ? ' · terminal' : ''}</Badge></td>
                      <td className="p-3">{item.priority}</td>
                      <td className="p-3">{item.metadata?.stage ?? '—'}</td>
                      <td className="max-w-md p-3">
                        <div className="flex flex-wrap gap-1">
                          {(Array.isArray(item.metadata?.allowedTo) ? item.metadata.allowedTo : []).map((value: string) => <Badge key={value} variant="gray">{value}</Badge>)}
                          {!Array.isArray(item.metadata?.allowedTo) || item.metadata.allowedTo.length === 0 ? <span className="text-slate-400">Không cấu hình</span> : null}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="flex gap-2">
                          <Button size="sm" variant="outline" onClick={() => edit(item)}>Sửa</Button>
                          <Button size="sm" variant="outline" onClick={() => remove(item.id)}>Xóa</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
