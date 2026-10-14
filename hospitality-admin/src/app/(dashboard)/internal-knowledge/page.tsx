'use client';
import { useEffect, useMemo, useState } from 'react';
import { hotelApi, internalRagApi } from '@/api/client';
import type { DepartmentCatalog, Hotel, LocalizedText, ServiceCatalog } from '@/types';
import {
  Card, CardContent, CardHeader, CardTitle,
  Button, Select, Badge, Toast, Label, Input,
} from '@/components/ui';
import { BookOpen, ChevronDown, ChevronUp, Edit3, Eye, FileText, RefreshCw, Save, Search, Send, Trash2, Upload, X } from 'lucide-react';

type InternalDoc = {
  documentId: string;
  filename: string;
  lang: string;
  category: string;
  chunks: number;
  uploadedAt?: string | null;
  hotelId?: string | null;
  hotelScope?: 'all' | 'specific';
  departmentScope?: 'all' | 'specific';
  department?: string | null;
  serviceKey?: string | null;
};

type InternalChunk = {
  content: string;
  score?: number;
  category?: string;
  lang?: string;
  documentId?: string;
};

type InternalDocDetail = InternalDoc & {
  chunks: Array<{ index: number; content: string }>;
};

type EditDraft = {
  filename: string;
  lang: string;
  category: string;
  hotelScope: 'all' | 'specific';
  departmentScope: 'all' | 'specific';
  department: string;
  serviceKey: string;
  content: string;
};

const LANG_OPTIONS = [
  { value: 'vi', label: 'Tiếng Việt' },
  { value: 'en', label: 'English' },
  { value: 'all', label: 'Tất cả ngôn ngữ' },
];

const CATEGORY_OPTIONS = [
  { value: 'sop', label: 'SOP / Quy trình' },
  { value: 'checklist', label: 'Checklist' },
  { value: 'handover', label: 'Bàn giao' },
  { value: 'service', label: 'Dịch vụ' },
  { value: 'incident', label: 'Sự cố' },
  { value: 'general', label: 'Thông tin chung' },
];

function pickLocalizedText(value: LocalizedText | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function generateDocId(filename: string) {
  return `internal-${filename.replace(/[^a-z0-9]/gi, '-').toLowerCase()}-${Date.now()}`;
}

function splitChunks(text: string) {
  return text
    .split(/\n\s*---CHUNK---\s*\n|\n{2,}/g)
    .map(item => item.trim())
    .filter(Boolean);
}

function joinChunks(chunks: Array<{ content: string }>) {
  return chunks.map(chunk => chunk.content).join('\n\n---CHUNK---\n\n');
}

function previewText(text: string) {
  return text.replace(/\s+/g, ' ').trim().slice(0, 180);
}

export default function InternalKnowledgePage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [departments, setDepartments] = useState<DepartmentCatalog[]>([]);
  const [services, setServices] = useState<ServiceCatalog[]>([]);
  const [hotelId, setHotelId] = useState('');
  const [docs, setDocs] = useState<InternalDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [savingText, setSavingText] = useState(false);
  const [querying, setQuerying] = useState(false);
  const [lang, setLang] = useState('vi');
  const [category, setCategory] = useState('sop');
  const [hotelScope, setHotelScope] = useState<'specific' | 'all'>('specific');
  const [departmentScope, setDepartmentScope] = useState<'all' | 'specific'>('all');
  const [department, setDepartment] = useState('');
  const [serviceKey, setServiceKey] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [query, setQuery] = useState('');
  const [chunks, setChunks] = useState<InternalChunk[]>([]);
  const [expandedDocId, setExpandedDocId] = useState('');
  const [details, setDetails] = useState<Record<string, InternalDocDetail>>({});
  const [editingDocId, setEditingDocId] = useState('');
  const [editDraft, setEditDraft] = useState<EditDraft>({ filename: '', lang: 'vi', category: 'sop', hotelScope: 'specific', departmentScope: 'all', department: '', serviceKey: '', content: '' });
  const [savingDoc, setSavingDoc] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const selectedHotelName = useMemo(
    () => hotels.find(hotel => hotel.slug === hotelId)?.name ?? hotelId,
    [hotels, hotelId],
  );

  useEffect(() => {
    Promise.all([
      hotelApi.list(),
      hotelApi.listDepartmentCatalogs(),
      hotelApi.listServiceCatalogs(),
    ])
      .then(([hotelRes, departmentRes, serviceRes]) => {
        const rows = Array.isArray(hotelRes.data) ? hotelRes.data : [];
        setHotels(rows);
        setDepartments(Array.isArray(departmentRes.data) ? departmentRes.data.filter((item: DepartmentCatalog) => item.enabled) : []);
        setServices(Array.isArray(serviceRes.data) ? serviceRes.data.filter((item: ServiceCatalog) => item.enabled) : []);
        setHotelId(current => current || rows[0]?.slug || '');
      })
      .catch(() => setToast({ msg: 'Không tải được danh sách cấu hình', type: 'error' }));
  }, []);

  useEffect(() => {
    if (hotelId) void loadDocs();
  }, [hotelId]);

  async function loadDocs() {
    if (!hotelId) return;
    setLoading(true);
    try {
      const res = await internalRagApi.listDocuments(hotelId);
      setDocs(res.data.documents ?? []);
    } catch (err: any) {
      setToast({ msg: `Không tải được Internal RAG: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function uploadFiles(files: FileList | null) {
    if (!files?.length || !hotelId) return;
    if (departmentScope === 'specific' && !department) {
      setToast({ msg: 'Cần chọn bộ phận cụ thể', type: 'error' });
      return;
    }
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        await internalRagApi.uploadFile(hotelId, file, {
          lang,
          category,
          documentId: generateDocId(file.name),
          hotelIds: hotelScope === 'all' ? [] : [hotelId],
          hotelScope,
          departmentScope,
          department: departmentScope === 'specific' ? department.trim() : undefined,
          serviceKey: serviceKey.trim() || undefined,
        });
      }
      setToast({ msg: 'Đã upload tài liệu nội bộ', type: 'success' });
      await loadDocs();
    } catch (err: any) {
      setToast({ msg: `Upload lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setUploading(false);
    }
  }

  async function saveText() {
    if (!hotelId || !title.trim() || !content.trim()) {
      setToast({ msg: 'Cần nhập tiêu đề và nội dung', type: 'error' });
      return;
    }
    if (departmentScope === 'specific' && !department) {
      setToast({ msg: 'Cần chọn bộ phận cụ thể', type: 'error' });
      return;
    }
    const rows = splitChunks(content);
    if (rows.length === 0) {
      setToast({ msg: 'Nội dung chưa có chunk hợp lệ', type: 'error' });
      return;
    }
    setSavingText(true);
    try {
      await internalRagApi.ingestText({
        hotelId,
        lang,
        category,
        documentId: generateDocId(title),
        filename: title.trim(),
        chunks: rows,
        hotelScope,
        hotelIds: hotelScope === 'all' ? [] : [hotelId],
        departmentScope,
        department: departmentScope === 'specific' ? department.trim() : undefined,
        serviceKey: serviceKey.trim() || undefined,
      });
      setTitle('');
      setContent('');
      setToast({ msg: `Đã lưu ${rows.length} chunk vào Internal RAG`, type: 'success' });
      await loadDocs();
    } catch (err: any) {
      setToast({ msg: `Lưu lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setSavingText(false);
    }
  }

  async function queryInternalRag() {
    if (!hotelId || !query.trim()) return;
    if (departmentScope === 'specific' && !department) {
      setToast({ msg: 'Cần chọn bộ phận cụ thể để test theo bộ phận', type: 'error' });
      return;
    }
    setQuerying(true);
    try {
      const res = await internalRagApi.query({
        hotelId,
        query: query.trim(),
        lang,
        department: departmentScope === 'specific' ? department.trim() : undefined,
      });
      setChunks(res.data.chunks ?? []);
    } catch (err: any) {
      setToast({ msg: `Tra cứu lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setQuerying(false);
    }
  }

  async function deleteDoc(doc: InternalDoc) {
    if (!confirm(`Xóa tài liệu nội bộ "${doc.filename}"?`)) return;
    try {
      await internalRagApi.deleteDocument(doc.documentId, doc.hotelId === 'all' ? 'all' : hotelId);
      setDocs(prev => prev.filter(item => item.documentId !== doc.documentId));
      setToast({ msg: 'Đã xóa tài liệu nội bộ', type: 'success' });
    } catch (err: any) {
      setToast({ msg: `Xóa lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    }
  }

  async function loadDocDetail(doc: InternalDoc) {
    if (details[doc.documentId]) return details[doc.documentId];
    const res = await internalRagApi.getDocument(doc.documentId);
    const detail = res.data.document;
    if (!detail) throw new Error('Không tìm thấy tài liệu');
    setDetails(prev => ({ ...prev, [doc.documentId]: detail }));
    return detail as InternalDocDetail;
  }

  async function toggleDoc(doc: InternalDoc) {
    if (expandedDocId === doc.documentId) {
      setExpandedDocId('');
      return;
    }
    try {
      await loadDocDetail(doc);
      setExpandedDocId(doc.documentId);
    } catch (err: any) {
      setToast({ msg: `Không mở được tài liệu: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    }
  }

  async function startEdit(doc: InternalDoc) {
    try {
      const detail = await loadDocDetail(doc);
      setExpandedDocId(doc.documentId);
      setEditingDocId(doc.documentId);
      setEditDraft({
        filename: detail.filename,
        lang: detail.lang,
        category: detail.category,
        hotelScope: detail.hotelScope ?? (detail.hotelId === 'all' ? 'all' : 'specific'),
        departmentScope: detail.departmentScope ?? (detail.department ? 'specific' : 'all'),
        department: detail.department ?? '',
        serviceKey: detail.serviceKey ?? '',
        content: joinChunks(detail.chunks),
      });
    } catch (err: any) {
      setToast({ msg: `Không mở được form sửa: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    }
  }

  async function saveDoc(doc: InternalDoc) {
    const rows = splitChunks(editDraft.content);
    if (!editDraft.filename.trim() || rows.length === 0) {
      setToast({ msg: 'Cần nhập tên tài liệu và ít nhất 1 chunk', type: 'error' });
      return;
    }
    if (editDraft.departmentScope === 'specific' && !editDraft.department) {
      setToast({ msg: 'Cần chọn bộ phận khi phạm vi là bộ phận cụ thể', type: 'error' });
      return;
    }
    const detail = details[doc.documentId];
    setSavingDoc(true);
    try {
      await internalRagApi.updateDocument(doc.documentId, {
        hotelId: editDraft.hotelScope === 'all'
          ? 'all'
          : ((detail?.hotelId && detail.hotelId !== 'all') ? detail.hotelId : ((doc.hotelId && doc.hotelId !== 'all') ? doc.hotelId : hotelId)),
        lang: editDraft.lang,
        category: editDraft.category,
        filename: editDraft.filename.trim(),
        hotelScope: editDraft.hotelScope,
        departmentScope: editDraft.departmentScope,
        department: editDraft.departmentScope === 'specific' ? editDraft.department : '',
        serviceKey: editDraft.serviceKey,
        chunks: rows,
      });
      setEditingDocId('');
      setDetails(prev => {
        const next = { ...prev };
        delete next[doc.documentId];
        return next;
      });
      await loadDocDetail(doc);
      await loadDocs();
      setToast({ msg: 'Đã cập nhật tài liệu nội bộ', type: 'success' });
    } catch (err: any) {
      setToast({ msg: `Lưu lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setSavingDoc(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Internal RAG</h1>
          <p className="text-sm text-gray-500">Kho tri thức nội bộ cho nhân viên, tách biệt hoàn toàn với Guest RAG.</p>
        </div>
        <div className="w-full md:w-80">
          <Label>Khách sạn</Label>
          <Select value={hotelId} onChange={e => setHotelId(e.target.value)}>
            {hotels.map(hotel => (
              <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>
            ))}
          </Select>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Upload className="h-5 w-5" /> Nạp tài liệu nội bộ</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <Label>Ngôn ngữ</Label>
                <Select value={lang} onChange={e => setLang(e.target.value)}>
                  {LANG_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </Select>
              </div>
              <div>
                <Label>Nhóm nội dung</Label>
                <Select value={category} onChange={e => setCategory(e.target.value)}>
                  {CATEGORY_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </Select>
              </div>
            </div>

            <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
              <p className="mb-3 text-sm font-semibold text-indigo-900">Phạm vi áp dụng</p>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <Label>Khách sạn</Label>
                  <Select value={hotelScope} onChange={e => setHotelScope(e.target.value as 'specific' | 'all')}>
                    <option value="specific">Chỉ khách sạn đang chọn</option>
                    <option value="all">Tất cả khách sạn</option>
                  </Select>
                </div>
                <div>
                  <Label>Bộ phận</Label>
                  <Select value={departmentScope} onChange={e => setDepartmentScope(e.target.value as 'all' | 'specific')}>
                    <option value="all">Tất cả bộ phận</option>
                    <option value="specific">Bộ phận cụ thể</option>
                  </Select>
                </div>
                {departmentScope === 'specific' && (
                  <div>
                    <Label>Mã bộ phận</Label>
                    <Select value={department} onChange={e => setDepartment(e.target.value)}>
                      <option value="">Chọn bộ phận</option>
                      {departments.map(item => (
                        <option key={item.departmentKey} value={item.departmentKey}>
                          {pickLocalizedText(item.name)} ({item.departmentKey})
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
                <div>
                  <Label>Mã dịch vụ liên quan</Label>
                  <Select value={serviceKey} onChange={e => setServiceKey(e.target.value)}>
                    <option value="">Không gắn dịch vụ cụ thể</option>
                    {services.map(item => (
                      <option key={item.serviceKey} value={item.serviceKey}>
                        {pickLocalizedText(item.name)} ({item.serviceKey})
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <p className="mt-3 text-xs text-indigo-700">
                Nếu chọn tất cả, tài liệu được lưu bằng scope all thay vì copy thành nhiều bản.
              </p>
            </div>

            <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4">
              <Label>Upload file PDF/DOCX/TXT/MD/JSON</Label>
              <Input className="mt-2" type="file" multiple onChange={e => uploadFiles(e.target.files)} />
              {uploading && <p className="mt-2 text-sm text-indigo-600">Đang upload...</p>}
            </div>

            <div className="space-y-3">
              <Input placeholder="Tiêu đề tài liệu nội bộ" value={title} onChange={e => setTitle(e.target.value)} />
              <textarea
                className="min-h-48 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                placeholder="Nhập SOP/checklist/hướng dẫn nội bộ. Có thể tách chunk bằng dòng ---CHUNK--- hoặc dòng trống."
                value={content}
                onChange={e => setContent(e.target.value)}
              />
              <Button onClick={saveText} loading={savingText}>
                <Send className="h-4 w-4" /> Lưu text vào Internal RAG
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Search className="h-5 w-5" /> Test tra cứu nội bộ</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Input
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') void queryInternalRag();
                }}
                placeholder={`Hỏi nội bộ cho ${selectedHotelName}`}
              />
              <Button onClick={queryInternalRag} loading={querying}>
                <Search className="h-4 w-4" /> Test
              </Button>
            </div>
            {chunks.length === 0 ? (
              <div className="rounded-xl bg-gray-50 p-6 text-center text-sm text-gray-500">
                Chưa có kết quả test. Nội dung này chỉ dùng cho nhân viên, không dùng trả lời khách.
              </div>
            ) : (
              <div className="space-y-3">
                {chunks.map((chunk, index) => (
                  <div key={`${chunk.documentId ?? 'doc'}-${index}`} className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <Badge variant="info">{chunk.category ?? 'general'}</Badge>
                      <span className="text-xs text-gray-500">{chunk.documentId || '—'}</span>
                      {chunk.score !== undefined && <span className="text-xs text-gray-400">score {chunk.score.toFixed(3)}</span>}
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-6 text-gray-800">{chunk.content}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2"><BookOpen className="h-5 w-5" /> Tài liệu nội bộ ({docs.length})</CardTitle>
            <Button variant="outline" size="sm" onClick={loadDocs} loading={loading}>
              <RefreshCw className="h-4 w-4" /> Làm mới
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {docs.length === 0 ? (
            <div className="rounded-xl bg-gray-50 p-8 text-center text-sm text-gray-500">Chưa có tài liệu Internal RAG cho khách sạn này.</div>
          ) : (
            <div className="grid gap-3">
              {docs.map(doc => {
                const expanded = expandedDocId === doc.documentId;
                const editing = editingDocId === doc.documentId;
                const detail = details[doc.documentId];
                return (
                  <div key={doc.documentId} className={expanded ? 'rounded-2xl border border-indigo-200 bg-indigo-50/30 p-4 shadow-sm' : 'rounded-2xl border border-gray-200 bg-white p-4 shadow-sm transition hover:border-indigo-200'}>
                    <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="rounded-xl bg-violet-50 p-2 text-violet-700"><FileText className="h-5 w-5" /></div>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-gray-900">{doc.filename}</p>
                          <p className="break-all text-xs text-gray-500">{doc.documentId}</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Badge variant="gray">{doc.lang}</Badge>
                            <Badge variant="info">{doc.category}</Badge>
                            <Badge variant="success">{doc.chunks} chunks</Badge>
                            {doc.hotelId === 'all' && <Badge variant="warning">Tất cả khách sạn</Badge>}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" onClick={() => toggleDoc(doc)}>
                          {expanded ? <ChevronUp className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          {expanded ? 'Thu gọn' : 'Xem'}
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => startEdit(doc)}>
                          <Edit3 className="h-4 w-4" /> Sửa
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => deleteDoc(doc)} title="Xóa">
                          <Trash2 className="h-4 w-4 text-red-500" />
                        </Button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="mt-4 rounded-2xl border border-white bg-white p-4">
                        {editing ? (
                          <div className="space-y-3">
                            <div className="grid gap-3 md:grid-cols-3">
                              <div>
                                <Label>Tên tài liệu</Label>
                                <Input value={editDraft.filename} onChange={e => setEditDraft(prev => ({ ...prev, filename: e.target.value }))} />
                              </div>
                              <div>
                                <Label>Ngôn ngữ</Label>
                                <Select value={editDraft.lang} onChange={e => setEditDraft(prev => ({ ...prev, lang: e.target.value }))}>
                                  {LANG_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                                </Select>
                              </div>
                              <div>
                                <Label>Nhóm nội dung</Label>
                                <Select value={editDraft.category} onChange={e => setEditDraft(prev => ({ ...prev, category: e.target.value }))}>
                                  {CATEGORY_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                                </Select>
                              </div>
                            </div>
                            <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
                              <p className="mb-3 text-sm font-semibold text-indigo-900">Phạm vi áp dụng</p>
                              <div className="grid gap-3 md:grid-cols-2">
                                <div>
                                  <Label>Khách sạn</Label>
                                  <Select value={editDraft.hotelScope} onChange={e => setEditDraft(prev => ({ ...prev, hotelScope: e.target.value as 'specific' | 'all' }))}>
                                    <option value="specific">Chỉ khách sạn của tài liệu</option>
                                    <option value="all">Tất cả khách sạn</option>
                                  </Select>
                                </div>
                                <div>
                                  <Label>Bộ phận</Label>
                                  <Select value={editDraft.departmentScope} onChange={e => setEditDraft(prev => ({ ...prev, departmentScope: e.target.value as 'all' | 'specific' }))}>
                                    <option value="all">Tất cả bộ phận</option>
                                    <option value="specific">Bộ phận cụ thể</option>
                                  </Select>
                                </div>
                                {editDraft.departmentScope === 'specific' && (
                                  <div>
                                    <Label>Mã bộ phận</Label>
                                    <Select value={editDraft.department} onChange={e => setEditDraft(prev => ({ ...prev, department: e.target.value }))}>
                                      <option value="">Chọn bộ phận</option>
                                      {departments.map(item => (
                                        <option key={item.departmentKey} value={item.departmentKey}>
                                          {pickLocalizedText(item.name)} ({item.departmentKey})
                                        </option>
                                      ))}
                                    </Select>
                                  </div>
                                )}
                                <div>
                                  <Label>Mã dịch vụ liên quan</Label>
                                  <Select value={editDraft.serviceKey} onChange={e => setEditDraft(prev => ({ ...prev, serviceKey: e.target.value }))}>
                                    <option value="">Không gắn dịch vụ cụ thể</option>
                                    {services.map(item => (
                                      <option key={item.serviceKey} value={item.serviceKey}>
                                        {pickLocalizedText(item.name)} ({item.serviceKey})
                                      </option>
                                    ))}
                                  </Select>
                                </div>
                              </div>
                            </div>
                            <div>
                              <Label>Nội dung chunks</Label>
                              <textarea
                                className="mt-1 min-h-80 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                                value={editDraft.content}
                                onChange={e => setEditDraft(prev => ({ ...prev, content: e.target.value }))}
                              />
                              <p className="mt-1 text-xs text-gray-500">Tách chunk bằng dòng ---CHUNK--- hoặc dòng trống.</p>
                            </div>
                            <div className="flex flex-wrap justify-end gap-2">
                              <Button variant="outline" onClick={() => setEditingDocId('')}>
                                <X className="h-4 w-4" /> Hủy
                              </Button>
                              <Button onClick={() => saveDoc(doc)} loading={savingDoc}>
                                <Save className="h-4 w-4" /> Lưu thay đổi
                              </Button>
                            </div>
                          </div>
                        ) : detail ? (
                          <div className="space-y-3">
                            <div className="grid gap-3 rounded-xl bg-gray-50 p-3 text-sm text-gray-600 md:grid-cols-3">
                              <div><span className="font-semibold text-gray-800">File:</span> {detail.filename}</div>
                              <div><span className="font-semibold text-gray-800">Hotel:</span> {detail.hotelId || '—'}</div>
                              <div><span className="font-semibold text-gray-800">Upload:</span> {detail.uploadedAt ? new Date(detail.uploadedAt).toLocaleString('vi-VN') : '—'}</div>
                            </div>
                            {detail.chunks.map(chunk => (
                              <details key={`${doc.documentId}-${chunk.index}`} className="rounded-xl border border-gray-200 bg-gray-50 p-3" open={chunk.content.length <= 500}>
                                <summary className="cursor-pointer text-sm font-semibold text-gray-900">
                                  Chunk #{chunk.index + 1}
                                  {chunk.content.length > 500 && <span className="ml-2 text-xs font-normal text-gray-500">{previewText(chunk.content)}...</span>}
                                </summary>
                                <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-gray-800">{chunk.content}</p>
                              </details>
                            ))}
                          </div>
                        ) : (
                          <div className="py-6 text-center text-sm text-gray-500">Đang tải nội dung tài liệu...</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
