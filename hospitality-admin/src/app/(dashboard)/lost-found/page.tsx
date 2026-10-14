'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { hotelApi, lostFoundApi } from '@/api/client';
import type { Hotel, LocalizedText, StatusCatalog } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Label, Select, Spinner, Toast } from '@/components/ui';
import { Clock, FileSearch, ImagePlus, Plus, RefreshCw, Search, X, UserRound } from 'lucide-react';

type LostFoundCase = {
  id: string;
  hotelId: string;
  caseCode: string;
  type: 'lost_report' | 'found_item';
  status: string;
  guestName?: string;
  guestPhone?: string;
  guestEmail?: string;
  roomNumber?: string;
  locationType?: string;
  locationText?: string;
  itemCategory?: string;
  itemName?: string;
  description?: string;
  lostAt?: string;
  foundAt?: string;
  attachments?: any[];
  assignedUserName?: string;
  assignedDepartmentKey?: string;
  firstResponseDueAt?: string;
  initialSearchDueAt?: string;
  nextFollowUpAt?: string;
  retentionUntil?: string;
  storageStatus?: string;
  storageLocationId?: string;
  storageCode?: string;
  storageSlot?: string;
  storageNote?: string;
  storedAt?: string;
  storedByName?: string;
  releasedAt?: string;
  releasedByName?: string;
  storageLocation?: LostFoundStorageLocation | null;
  tasks?: LostFoundTask[];
  events?: LostFoundEvent[];
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
};

type LostFoundStorageLocation = {
  id: string;
  code: string;
  name?: LocalizedText;
  locationText?: string;
  departmentKey?: string;
  managerName?: string;
  enabled?: boolean;
};

type LostFoundTask = {
  id: string;
  taskCode: string;
  title: string;
  status: string;
  assignedUserName?: string;
  assignedDepartmentKey?: string;
  dueAt?: string;
  completedAt?: string;
  note?: string;
  createdAt?: string;
};

type LostFoundEvent = {
  id: string;
  eventType: string;
  fromStatus?: string;
  toStatus?: string;
  actor?: string;
  note?: string;
  attachments?: any[];
  createdAt?: string;
  payload?: Record<string, any>;
};

const CASE_TYPES = [
  { value: 'lost_report', label: 'Khách báo mất' },
  { value: 'found_item', label: 'Đồ tìm thấy' },
];

const ITEM_CATEGORIES = [
  { value: 'wallet', label: 'Ví / tiền' },
  { value: 'phone', label: 'Điện thoại' },
  { value: 'clothes', label: 'Quần áo' },
  { value: 'jewelry', label: 'Trang sức' },
  { value: 'bag', label: 'Túi / hành lý' },
  { value: 'document', label: 'Giấy tờ' },
  { value: 'electronics', label: 'Đồ điện tử' },
  { value: 'key', label: 'Chìa khóa' },
  { value: 'other', label: 'Khác' },
];

const LOCATION_TYPES = [
  { value: 'room', label: 'Trong phòng' },
  { value: 'restaurant', label: 'Nhà hàng' },
  { value: 'lobby', label: 'Sảnh' },
  { value: 'spa', label: 'Spa' },
  { value: 'transport', label: 'Xe đưa đón' },
  { value: 'public_area', label: 'Khu vực chung' },
  { value: 'back_of_house', label: 'Khu vực nội bộ' },
  { value: 'other', label: 'Khác' },
];

const FALLBACK_STATUSES = [
  { value: 'reported', label: 'Mới báo' },
  { value: 'searching', label: 'Đang tìm kiếm' },
  { value: 'pending_guest_info', label: 'Chờ thêm thông tin khách' },
  { value: 'not_found', label: 'Chưa tìm thấy' },
  { value: 'dormant', label: 'Theo dõi dài hạn' },
  { value: 'reopened', label: 'Mở lại' },
  { value: 'found', label: 'Đã tìm thấy' },
  { value: 'matched', label: 'Đã khớp với khách' },
  { value: 'return_scheduled', label: 'Đã hẹn trả' },
  { value: 'returned', label: 'Đã trả khách' },
  { value: 'archived', label: 'Lưu hồ sơ' },
  { value: 'cancelled', label: 'Đã hủy' },
];

const TASK_STATUSES = [
  { value: 'open', label: 'Cần xử lý' },
  { value: 'claimed', label: 'Đã nhận' },
  { value: 'done', label: 'Hoàn tất task' },
  { value: 'cancelled', label: 'Hủy task' },
];

const initialForm = {
  type: 'lost_report',
  guestName: '',
  guestPhone: '',
  roomNumber: '',
  locationType: 'room',
  locationText: '',
  itemCategory: 'other',
  itemName: '',
  description: '',
};

export default function LostFoundPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [cases, setCases] = useState<LostFoundCase[]>([]);
  const [selected, setSelected] = useState<LostFoundCase | null>(null);
  const [storageLocations, setStorageLocations] = useState<LostFoundStorageLocation[]>([]);
  const [statusCatalog, setStatusCatalog] = useState<StatusCatalog[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type?: 'success' | 'error' } | null>(null);
  const [filters, setFilters] = useState({ status: '', type: '', q: '', from: '', to: '' });
  const [form, setForm] = useState(initialForm);
  const [formAttachments, setFormAttachments] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);
  const [statusDraft, setStatusDraft] = useState({ status: '', note: '' });
  const [taskDraft, setTaskDraft] = useState({ title: '', assignedDepartmentKey: 'frontdesk', dueAt: '', note: '' });
  const [storageForm, setStorageForm] = useState({ code: '', nameVi: '', locationText: '', managerName: '' });
  const [storageDraft, setStorageDraft] = useState({ storageLocationId: '', storageSlot: '', note: '' });

  const statusRows = useMemo(() => statusCatalog.length ? statusCatalog : FALLBACK_STATUSES.map(item => ({
    id: item.value,
    domain: 'lost_found_case',
    value: item.value,
    label: { vi: item.label },
    group: 'active',
    terminal: false,
    priority: 0,
    createdAt: '',
    updatedAt: '',
  })), [statusCatalog]);

  useEffect(() => {
    hotelApi.list().then(res => {
      const rows = res.data ?? [];
      setHotels(rows);
      setHotelSlug(rows[0]?.slug ?? '');
    }).catch(() => setHotels([]));
  }, []);

  useEffect(() => {
    if (hotelSlug) loadData();
  }, [hotelSlug]);

  async function loadData() {
    setLoading(true);
    try {
      const [caseRes, statusRes, storageRes] = await Promise.all([
        lostFoundApi.listCases(hotelSlug, compactParams(filters)),
        hotelApi.listStatusCatalogs('lost_found_case'),
        lostFoundApi.listStorageLocations(hotelSlug),
      ]);
      const rows = caseRes.data ?? [];
      setCases(rows);
      setSelected(current => current ? rows.find((item: LostFoundCase) => item.id === current.id) ?? null : rows[0] ?? null);
      const statuses = Array.isArray(statusRes.data?.items) ? statusRes.data.items : Array.isArray(statusRes.data) ? statusRes.data : [];
      setStatusCatalog(statuses);
      setStorageLocations(storageRes.data ?? []);
    } catch {
      setToast({ msg: 'Không tải được dữ liệu Lost & Found', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function refreshDetail(id = selected?.id) {
    if (!id) return;
    const res = await lostFoundApi.getCase(hotelSlug, id);
    setSelected(res.data);
    setCases(rows => rows.map(item => item.id === id ? { ...item, ...res.data } : item));
  }

  async function createCase() {
    if (!form.itemName.trim() && !form.description.trim()) {
      setToast({ msg: 'Vui lòng nhập tên đồ hoặc mô tả.', type: 'error' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        guestName: emptyToUndefined(form.guestName),
        guestPhone: emptyToUndefined(form.guestPhone),
        roomNumber: form.locationType === 'room' ? emptyToUndefined(form.roomNumber) : undefined,
        locationText: form.locationType !== 'room' ? emptyToUndefined(form.locationText) : undefined,
        itemName: emptyToUndefined(form.itemName),
        description: emptyToUndefined(form.description),
        attachments: formAttachments,
      };
      const res = await lostFoundApi.createCase(hotelSlug, payload);
      setForm(initialForm);
      setFormAttachments([]);
      setShowCreate(false);
      await loadData();
      setSelected(res.data);
      setToast({ msg: 'Đã tạo hồ sơ Lost & Found', type: 'success' });
    } catch {
      setToast({ msg: 'Không tạo được hồ sơ.', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus() {
    if (!selected || !statusDraft.status) return;
    setSaving(true);
    try {
      await lostFoundApi.updateStatus(hotelSlug, selected.id, statusDraft.status, statusDraft.note || undefined);
      setStatusDraft({ status: '', note: '' });
      await refreshDetail(selected.id);
      await loadData();
      setToast({ msg: 'Đã cập nhật trạng thái', type: 'success' });
    } catch {
      setToast({ msg: 'Không cập nhật được trạng thái.', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function createTask() {
    if (!selected || !taskDraft.title.trim()) return;
    setSaving(true);
    try {
      await lostFoundApi.createTask(hotelSlug, selected.id, {
        title: taskDraft.title.trim(),
        assignedDepartmentKey: taskDraft.assignedDepartmentKey || undefined,
        dueAt: taskDraft.dueAt || undefined,
        note: taskDraft.note || undefined,
      });
      setTaskDraft({ title: '', assignedDepartmentKey: 'frontdesk', dueAt: '', note: '' });
      await refreshDetail(selected.id);
      setToast({ msg: 'Đã thêm task', type: 'success' });
    } catch {
      setToast({ msg: 'Không thêm được task.', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function updateTask(taskId: string, status: string) {
    if (!selected) return;
    await lostFoundApi.updateTaskStatus(hotelSlug, selected.id, taskId, status);
    await refreshDetail(selected.id);
  }

  async function uploadCaseMedia(files: FileList | null, target: 'form' | 'detail') {
    if (!files?.length || !hotelSlug) return;
    setUploading(true);
    try {
      const uploaded: any[] = [];
      for (const file of Array.from(files)) {
        const resourceType = file.type.startsWith('video/') ? 'video' : 'image';
        const res = await lostFoundApi.uploadMedia(hotelSlug, file, resourceType);
        uploaded.push(res.data);
      }
      if (target === 'form') {
        setFormAttachments(rows => [...rows, ...uploaded]);
      } else if (selected) {
        const nextAttachments = [...(selected.attachments ?? []), ...uploaded];
        await lostFoundApi.updateCase(hotelSlug, selected.id, { attachments: nextAttachments });
        await refreshDetail(selected.id);
      }
      setToast({ msg: 'Đã upload ảnh lên Cloudinary', type: 'success' });
    } catch {
      setToast({ msg: 'Không upload được ảnh.', type: 'error' });
    } finally {
      setUploading(false);
    }
  }

  function selectCase(item: LostFoundCase) {
    setSelected(item);
    setStatusDraft({ status: '', note: '' });
    refreshDetail(item.id).catch(() => undefined);
  }

  async function createStorageLocation() {
    if (!storageForm.code.trim()) return;
    setSaving(true);
    try {
      await lostFoundApi.createStorageLocation(hotelSlug, {
        code: storageForm.code.trim(),
        name: { vi: storageForm.nameVi.trim() || storageForm.code.trim() },
        locationText: emptyToUndefined(storageForm.locationText),
        managerName: emptyToUndefined(storageForm.managerName),
      });
      setStorageForm({ code: '', nameVi: '', locationText: '', managerName: '' });
      await loadData();
      setToast({ msg: 'Đã thêm kho lưu trữ', type: 'success' });
    } catch {
      setToast({ msg: 'Không thêm được kho lưu trữ.', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function toggleStorageLocation(item: LostFoundStorageLocation) {
    setSaving(true);
    try {
      if (item.enabled) {
        await lostFoundApi.deleteStorageLocation(hotelSlug, item.id);
      } else {
        await lostFoundApi.updateStorageLocation(hotelSlug, item.id, { enabled: true });
      }
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  async function storeSelectedCase() {
    if (!selected || !storageDraft.storageLocationId) return;
    setSaving(true);
    try {
      await lostFoundApi.storeCase(hotelSlug, selected.id, {
        storageLocationId: storageDraft.storageLocationId,
        storageSlot: emptyToUndefined(storageDraft.storageSlot),
        note: emptyToUndefined(storageDraft.note),
      });
      setStorageDraft({ storageLocationId: '', storageSlot: '', note: '' });
      await refreshDetail(selected.id);
      await loadData();
      setToast({ msg: 'Đã lưu kho đồ vật', type: 'success' });
    } catch {
      setToast({ msg: 'Không lưu kho được đồ vật.', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function releaseSelectedCase() {
    if (!selected) return;
    setSaving(true);
    try {
      await lostFoundApi.releaseCase(hotelSlug, selected.id, { note: emptyToUndefined(storageDraft.note) });
      setStorageDraft({ storageLocationId: '', storageSlot: '', note: '' });
      await refreshDetail(selected.id);
      await loadData();
      setToast({ msg: 'Đã xuất kho đồ vật', type: 'success' });
    } catch {
      setToast({ msg: 'Không xuất kho được đồ vật.', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.25em] text-indigo-500">Lost & Found</p>
          <h1 className="text-2xl font-bold text-gray-900">Hồ sơ thất lạc / tìm thấy</h1>
          <p className="text-sm text-gray-500">Quản lý case dài hạn, task tìm kiếm ngắn hạn và timeline trả đồ.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={hotelSlug} onChange={event => setHotelSlug(event.target.value)} className="min-w-64">
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </Select>
          <Button variant="outline" onClick={loadData} disabled={!hotelSlug || loading}>
            <RefreshCw className="h-4 w-4" /> Tải lại
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="grid gap-3 md:grid-cols-6">
          <Select value={filters.status} onChange={event => setFilters({ ...filters, status: event.target.value })}>
            <option value="">Tất cả trạng thái</option>
            {statusRows.map(item => <option key={item.value} value={item.value}>{localizedText(item.label) || item.value}</option>)}
          </Select>
          <Select value={filters.type} onChange={event => setFilters({ ...filters, type: event.target.value })}>
            <option value="">Tất cả loại case</option>
            {CASE_TYPES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </Select>
          <Input type="date" value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })} />
          <Input type="date" value={filters.to} onChange={event => setFilters({ ...filters, to: event.target.value })} />
          <Input placeholder="Tìm mã, đồ, khách, phòng..." value={filters.q} onChange={event => setFilters({ ...filters, q: event.target.value })} />
          <Button onClick={loadData} disabled={!hotelSlug || loading}>
            <Search className="h-4 w-4" /> Lọc
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[420px_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Kho lưu trữ Lost & Found</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-2 md:grid-cols-2">
                <Input placeholder="Mã kho/kệ" value={storageForm.code} onChange={event => setStorageForm({ ...storageForm, code: event.target.value })} />
                <Input placeholder="Tên kho" value={storageForm.nameVi} onChange={event => setStorageForm({ ...storageForm, nameVi: event.target.value })} />
                <Input placeholder="Vị trí kho" value={storageForm.locationText} onChange={event => setStorageForm({ ...storageForm, locationText: event.target.value })} />
                <Input placeholder="Người phụ trách" value={storageForm.managerName} onChange={event => setStorageForm({ ...storageForm, managerName: event.target.value })} />
              </div>
              <Button size="sm" onClick={createStorageLocation} disabled={!storageForm.code.trim()} loading={saving}>
                <Plus className="h-4 w-4" /> Thêm kho
              </Button>
              <div className="space-y-2">
                {storageLocations.length === 0 ? (
                  <p className="text-xs text-gray-500">Chưa có kho lưu trữ.</p>
                ) : storageLocations.map(item => (
                  <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-3 text-sm">
                    <div>
                      <p className="font-semibold text-gray-900">{localizedText(item.name) || item.code}</p>
                      <p className="text-xs text-gray-500">{item.code} · {item.locationText || '—'} · {item.managerName || '—'}</p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => toggleStorageLocation(item)} disabled={saving}>
                      {item.enabled ? 'Ẩn' : 'Bật lại'}
                    </Button>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Danh sách hồ sơ</CardTitle>
              <Button size="sm" onClick={() => setShowCreate(value => !value)}>
                <Plus className="h-4 w-4" /> Tạo case
              </Button>
            </CardHeader>
            {showCreate && (
              <CardContent className="space-y-3 border-b border-gray-100 bg-gray-50">
                <div className="grid gap-3 md:grid-cols-2">
                  <Field label="Loại case">
                    <Select value={form.type} onChange={event => setForm({ ...form, type: event.target.value })}>
                      {CASE_TYPES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </Select>
                  </Field>
                  <Field label="Nhóm đồ">
                    <Select value={form.itemCategory} onChange={event => setForm({ ...form, itemCategory: event.target.value })}>
                      {ITEM_CATEGORIES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </Select>
                  </Field>
                </div>
                <Input placeholder="Tên đồ: ví, điện thoại, túi..." value={form.itemName} onChange={event => setForm({ ...form, itemName: event.target.value })} />
                <div className="grid gap-3 md:grid-cols-2">
                  <Input placeholder="Tên khách" value={form.guestName} onChange={event => setForm({ ...form, guestName: event.target.value })} />
                  <Input placeholder="SĐT khách" value={form.guestPhone} onChange={event => setForm({ ...form, guestPhone: event.target.value })} />
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <Select value={form.locationType} onChange={event => setForm({ ...form, locationType: event.target.value })}>
                    {LOCATION_TYPES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </Select>
                  <Input
                    placeholder={form.locationType === 'room' ? 'Số phòng' : 'Vị trí cụ thể'}
                    value={form.locationType === 'room' ? form.roomNumber : form.locationText}
                    onChange={event => setForm(form.locationType === 'room' ? { ...form, roomNumber: event.target.value } : { ...form, locationText: event.target.value })}
                  />
                </div>
                <textarea
                  className="min-h-24 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="Mô tả chi tiết, thời điểm mất/tìm thấy, đặc điểm nhận dạng..."
                  value={form.description}
                  onChange={event => setForm({ ...form, description: event.target.value })}
                />
                <MediaUploader
                  title="Ảnh đồ thất lạc/tìm thấy"
                  attachments={formAttachments}
                  uploading={uploading}
                  onUpload={files => uploadCaseMedia(files, 'form')}
                  onRemove={index => setFormAttachments(rows => rows.filter((_, itemIndex) => itemIndex !== index))}
                />
                <Button onClick={createCase} loading={saving}>Lưu hồ sơ</Button>
              </CardContent>
            )}
            <CardContent className="p-0">
              {loading ? (
                <div className="flex justify-center py-12"><Spinner /></div>
              ) : cases.length === 0 ? (
                <Empty message="Chưa có hồ sơ Lost & Found." />
              ) : (
                <div className="max-h-[680px] divide-y divide-gray-100 overflow-y-auto">
                  {cases.map(item => (
                    <button
                      key={item.id}
                      onClick={() => selectCase(item)}
                      className={`w-full px-5 py-4 text-left transition hover:bg-indigo-50 ${selected?.id === item.id ? 'bg-indigo-50' : 'bg-white'}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-gray-900">{item.caseCode}</p>
                          <p className="mt-1 text-sm text-gray-600">{item.itemName || item.description || 'Chưa có mô tả'}</p>
                        </div>
                        <Badge variant={statusVariant(item.status)}>{statusLabel(item.status, statusRows)}</Badge>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2 text-xs text-gray-500">
                        <span>{typeLabel(item.type)}</span>
                        <span>•</span>
                        <span>{locationLabel(item)}</span>
                        <span>•</span>
                        <span>{dateTime(item.updatedAt)}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <DetailPanel
          item={selected}
          statusRows={statusRows}
          statusDraft={statusDraft}
          setStatusDraft={setStatusDraft}
          updateStatus={updateStatus}
          taskDraft={taskDraft}
          setTaskDraft={setTaskDraft}
          createTask={createTask}
          updateTask={updateTask}
          uploadMedia={files => uploadCaseMedia(files, 'detail')}
          storageLocations={storageLocations.filter(item => item.enabled)}
          storageDraft={storageDraft}
          setStorageDraft={setStorageDraft}
          storeCase={storeSelectedCase}
          releaseCase={releaseSelectedCase}
          uploading={uploading}
          saving={saving}
        />
      </div>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}

function DetailPanel({
  item,
  statusRows,
  statusDraft,
  setStatusDraft,
  updateStatus,
  taskDraft,
  setTaskDraft,
  createTask,
  updateTask,
  uploadMedia,
  storageLocations,
  storageDraft,
  setStorageDraft,
  storeCase,
  releaseCase,
  uploading,
  saving,
}: {
  item: LostFoundCase | null;
  statusRows: StatusCatalog[];
  statusDraft: { status: string; note: string };
  setStatusDraft: (value: { status: string; note: string }) => void;
  updateStatus: () => void;
  taskDraft: { title: string; assignedDepartmentKey: string; dueAt: string; note: string };
  setTaskDraft: (value: { title: string; assignedDepartmentKey: string; dueAt: string; note: string }) => void;
  createTask: () => void;
  updateTask: (taskId: string, status: string) => void;
  uploadMedia: (files: FileList | null) => void;
  storageLocations: LostFoundStorageLocation[];
  storageDraft: { storageLocationId: string; storageSlot: string; note: string };
  setStorageDraft: (value: { storageLocationId: string; storageSlot: string; note: string }) => void;
  storeCase: () => void;
  releaseCase: () => void;
  uploading: boolean;
  saving: boolean;
}) {
  if (!item) {
    return (
      <Card>
        <Empty message="Chọn một hồ sơ để xem chi tiết." />
      </Card>
    );
  }
  const nextStatuses = statusOptionsFor(item.status, statusRows);
  const tasks = item.tasks ?? [];
  const events = item.events ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>{item.caseCode} · {item.itemName || 'Lost & Found'}</CardTitle>
            <p className="mt-1 text-sm text-gray-500">{typeLabel(item.type)} · {locationLabel(item)}</p>
          </div>
          <Badge variant={statusVariant(item.status)}>{statusLabel(item.status, statusRows)}</Badge>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-3 md:grid-cols-3">
            <Info icon={<UserRound className="h-4 w-4" />} label="Khách" value={compactJoin([item.guestName, item.guestPhone]) || '—'} />
            <Info icon={<FileSearch className="h-4 w-4" />} label="Nhóm đồ" value={categoryLabel(item.itemCategory)} />
            <Info icon={<Clock className="h-4 w-4" />} label="Cập nhật" value={dateTime(item.updatedAt)} />
          </div>
          <div className="rounded-xl bg-gray-50 p-4">
            <p className="text-sm font-semibold text-gray-700">Mô tả</p>
            <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">{item.description || '—'}</p>
          </div>
          <MediaUploader
            title="Ảnh/chứng từ Lost & Found"
            attachments={item.attachments ?? []}
            uploading={uploading}
            onUpload={uploadMedia}
          />
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-amber-900">Kho lưu trữ</p>
                <p className="mt-1 text-sm text-amber-800">
                  {storageStatusLabel(item.storageStatus)} · {item.storageCode || item.storageLocation?.code || 'Chưa có kho'}
                  {item.storageSlot ? ` · ${item.storageSlot}` : ''}
                </p>
                <p className="mt-1 text-xs text-amber-700">
                  {item.storedAt ? `Lưu kho: ${dateTime(item.storedAt)}${item.storedByName ? ` · ${item.storedByName}` : ''}` : 'Chưa lưu kho'}
                  {item.releasedAt ? ` · Xuất kho: ${dateTime(item.releasedAt)}` : ''}
                </p>
                {item.storageNote && <p className="mt-2 whitespace-pre-wrap text-sm text-amber-900">{item.storageNote}</p>}
              </div>
              <Badge variant={item.storageStatus === 'stored' ? 'warning' : item.storageStatus === 'released' ? 'success' : 'gray'}>
                {storageStatusLabel(item.storageStatus)}
              </Badge>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-[220px_160px_1fr_auto]">
              <Select value={storageDraft.storageLocationId} onChange={event => setStorageDraft({ ...storageDraft, storageLocationId: event.target.value })}>
                <option value="">Chọn kho lưu</option>
                {storageLocations.map(storage => (
                  <option key={storage.id} value={storage.id}>{localizedText(storage.name) || storage.code}</option>
                ))}
              </Select>
              <Input placeholder="Ngăn/kệ" value={storageDraft.storageSlot} onChange={event => setStorageDraft({ ...storageDraft, storageSlot: event.target.value })} />
              <Input placeholder="Ghi chú lưu/xuất kho" value={storageDraft.note} onChange={event => setStorageDraft({ ...storageDraft, note: event.target.value })} />
              <div className="flex gap-2">
                <Button onClick={storeCase} disabled={!storageDraft.storageLocationId} loading={saving}>Lưu kho</Button>
                <Button variant="outline" onClick={releaseCase} disabled={item.storageStatus !== 'stored'} loading={saving}>Xuất kho</Button>
              </div>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-4">
            <Info label="Phản hồi trước" value={dateTime(item.firstResponseDueAt)} />
            <Info label="Tìm kiếm ban đầu" value={dateTime(item.initialSearchDueAt)} />
            <Info label="Follow-up" value={dateTime(item.nextFollowUpAt)} />
            <Info label="Lưu giữ đến" value={dateTime(item.retentionUntil)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cập nhật trạng thái</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-[220px_1fr_auto]">
          <Select value={statusDraft.status} onChange={event => setStatusDraft({ ...statusDraft, status: event.target.value })}>
            <option value="">Chọn trạng thái tiếp theo</option>
            {nextStatuses.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
          </Select>
          <Input placeholder="Ghi chú trạng thái" value={statusDraft.note} onChange={event => setStatusDraft({ ...statusDraft, note: event.target.value })} />
          <Button onClick={updateStatus} disabled={!statusDraft.status} loading={saving}>Cập nhật</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Task ngắn hạn</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-[1fr_160px_180px_auto]">
            <Input placeholder="VD: Kiểm tra phòng 402" value={taskDraft.title} onChange={event => setTaskDraft({ ...taskDraft, title: event.target.value })} />
            <Select value={taskDraft.assignedDepartmentKey} onChange={event => setTaskDraft({ ...taskDraft, assignedDepartmentKey: event.target.value })}>
              <option value="frontdesk">Lễ tân</option>
              <option value="housekeeping">Buồng phòng</option>
              <option value="security">An ninh</option>
            </Select>
            <Input type="datetime-local" value={taskDraft.dueAt} onChange={event => setTaskDraft({ ...taskDraft, dueAt: event.target.value })} />
            <Button onClick={createTask} disabled={!taskDraft.title.trim()} loading={saving}>Thêm</Button>
          </div>
          {tasks.length === 0 ? (
            <Empty message="Chưa có task nào." />
          ) : (
            <div className="space-y-3">
              {tasks.map(task => (
                <div key={task.id} className="rounded-xl border border-gray-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-gray-900">{task.title}</p>
                      <p className="mt-1 text-xs text-gray-500">{task.taskCode} · {task.assignedDepartmentKey || 'Chưa gán'} · hạn {dateTime(task.dueAt)}</p>
                      {task.note && <p className="mt-2 text-sm text-gray-600">{task.note}</p>}
                    </div>
                    <Select className="w-40" value={task.status} onChange={event => updateTask(task.id, event.target.value)}>
                      {TASK_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
                    </Select>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Timeline</CardTitle>
        </CardHeader>
        <CardContent>
          {events.length === 0 ? (
            <Empty message="Chưa có timeline." />
          ) : (
            <div className="space-y-3">
              {events.map(event => (
                <div key={event.id} className="rounded-xl border border-gray-200 bg-white p-4">
                  <div className="flex flex-wrap justify-between gap-3">
                    <div>
                      <p className="font-semibold text-gray-900">{event.eventType}</p>
                      <p className="mt-1 text-sm text-gray-500">
                        {event.fromStatus || '—'} → {event.toStatus || '—'} · {event.actor || 'System'}
                      </p>
                    </div>
                    <span className="text-xs text-gray-500">{dateTime(event.createdAt)}</span>
                  </div>
                  {event.note && <p className="mt-3 whitespace-pre-wrap text-sm text-gray-700">{event.note}</p>}
                  {Array.isArray((event as any).attachments) && (event as any).attachments.length > 0 && (
                    <MediaGrid items={(event as any).attachments} />
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function MediaUploader({ title, attachments, uploading, onUpload, onRemove }: {
  title: string;
  attachments: any[];
  uploading: boolean;
  onUpload: (files: FileList | null) => void;
  onRemove?: (index: number) => void;
}) {
  return (
    <div className="rounded-xl border border-dashed border-indigo-200 bg-indigo-50/40 p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-indigo-900">{title}</p>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
          <ImagePlus className="h-4 w-4" /> {uploading ? 'Đang tải...' : 'Upload ảnh'}
          <input
            type="file"
            accept="image/*,video/*"
            multiple
            disabled={uploading}
            className="hidden"
            onChange={event => {
              onUpload(event.target.files);
              event.target.value = '';
            }}
          />
        </label>
      </div>
      {attachments.length ? <MediaGrid items={attachments} onRemove={onRemove} /> : <p className="text-xs text-gray-500">Chưa có ảnh.</p>}
    </div>
  );
}

function MediaGrid({ items, onRemove }: { items: any[]; onRemove?: (index: number) => void }) {
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {items.filter(item => item?.url).map((item, index) => (
        <div key={item.publicId ?? item.url ?? index} className="group relative h-20 w-24 overflow-hidden rounded-xl border border-white bg-gray-900 shadow-sm">
          {item.type === 'video' || item.resourceType === 'video' ? (
            <video src={item.url} className="h-full w-full object-cover" controls />
          ) : (
            <a href={item.url} target="_blank" rel="noreferrer">
              <img src={item.url} alt={item.originalName ?? 'Lost & Found'} className="h-full w-full object-cover" />
            </a>
          )}
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(index)}
              className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-red-600 opacity-0 shadow group-hover:opacity-100"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function Info({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-gray-400">
        {icon}
        {label}
      </div>
      <p className="mt-2 text-sm font-medium text-gray-800">{value}</p>
    </div>
  );
}

function compactParams(params: Record<string, string>) {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value));
}

function emptyToUndefined(value: string) {
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function localizedText(value?: LocalizedText) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function statusLabel(value: string, rows: StatusCatalog[]) {
  return localizedText(rows.find(item => item.value === value)?.label) || FALLBACK_STATUSES.find(item => item.value === value)?.label || value;
}

function statusOptionsFor(current: string, rows: StatusCatalog[]) {
  const byValue = new Map(rows.map(item => [item.value, item]));
  const currentRow = byValue.get(current);
  const allowedTo = currentRow?.metadata?.allowedTo;
  const values = [current, ...(Array.isArray(allowedTo) ? allowedTo.map(String) : [])].filter((value, index, list) => value && list.indexOf(value) === index);
  return values.map(value => ({
    value,
    label: statusLabel(value, rows),
  }));
}

function statusVariant(status: string): 'default' | 'success' | 'warning' | 'danger' | 'info' | 'gray' {
  if (['returned', 'archived'].includes(status)) return 'success';
  if (['cancelled'].includes(status)) return 'danger';
  if (['not_found', 'dormant', 'pending_guest_info'].includes(status)) return 'warning';
  if (['found', 'matched', 'return_scheduled'].includes(status)) return 'info';
  return 'default';
}

function storageStatusLabel(value?: string) {
  if (value === 'stored') return 'Đang lưu kho';
  if (value === 'released') return 'Đã xuất kho';
  if (value === 'disposed') return 'Đã xử lý bỏ';
  return 'Chưa lưu kho';
}

function typeLabel(value: string) {
  return CASE_TYPES.find(item => item.value === value)?.label ?? value;
}

function categoryLabel(value?: string) {
  return ITEM_CATEGORIES.find(item => item.value === value)?.label ?? value ?? 'Khác';
}

function locationLabel(item: LostFoundCase) {
  if (item.locationType === 'room' && item.roomNumber) return `Phòng ${item.roomNumber}`;
  return item.locationText || LOCATION_TYPES.find(location => location.value === item.locationType)?.label || 'Chưa rõ vị trí';
}

function dateTime(value?: string) {
  return value ? new Date(value).toLocaleString('vi-VN') : '—';
}

function compactJoin(values: Array<string | undefined>) {
  return values.filter(value => value && value.trim()).join(' · ');
}
