'use client';
import { useEffect, useMemo, useState } from 'react';
import { hotelApi, internalRagApi } from '@/api/client';
import type { DepartmentCatalog, Hotel, LocalizedText, ServiceRegistry } from '@/types';
import {
  Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Label, Select, Toast,
} from '@/components/ui';
import { AlertTriangle, BookOpen, CheckCircle2, ChevronDown, ChevronUp, ClipboardCheck, FileText, RefreshCw, Search } from 'lucide-react';

type WikiDoc = {
  documentId: string;
  filename: string;
  lang: string;
  category: string;
  chunks: number;
  uploadedAt?: string | null;
  hotelId?: string | null;
};

type WikiDocDetail = WikiDoc & {
  chunks: Array<{ index: number; content: string }>;
};

type WikiChunk = {
  content: string;
  score?: number;
  category?: string;
  lang?: string;
  documentId?: string;
};

type ServicePlaybook = {
  summary?: string;
  checklist?: Array<{ key?: string; label?: string }>;
  warnings?: string[];
  completionNoteTemplate?: string;
};

type PlaybookItem = {
  id: string;
  hotelId: string;
  serviceKey: string;
  serviceName: string;
  departmentKeys: string[];
  playbook: ServicePlaybook;
};

const PAGE_SIZE = 6;

const CATEGORY_OPTIONS = [
  { value: 'all', label: 'Tất cả nhóm' },
  { value: 'sop', label: 'SOP / Quy trình' },
  { value: 'checklist', label: 'Checklist' },
  { value: 'handover', label: 'Bàn giao' },
  { value: 'service', label: 'Dịch vụ' },
  { value: 'incident', label: 'Sự cố' },
  { value: 'general', label: 'Thông tin chung' },
];

const LANG_OPTIONS = [
  { value: 'vi', label: 'Tiếng Việt' },
  { value: 'en', label: 'English' },
  { value: 'all', label: 'Tất cả ngôn ngữ' },
];

function pickLocalizedText(value: LocalizedText | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function previewText(text: string, length = 260) {
  return text.replace(/\s+/g, ' ').trim().slice(0, length);
}

function serviceDepartments(service: ServiceRegistry) {
  return Array.from(new Set([service.departmentKey, ...(service.departmentKeys ?? [])].filter(Boolean))) as string[];
}

function normalizePlaybook(service: ServiceRegistry): ServicePlaybook | null {
  const playbook = service.metadata?.playbook;
  if (!playbook || typeof playbook !== 'object') return null;
  const hasContent = Boolean(
    playbook.summary
    || playbook.completionNoteTemplate
    || playbook.checklist?.length
    || playbook.warnings?.length,
  );
  return hasContent ? playbook : null;
}

function paginate<T>(items: T[], page: number) {
  return items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
}

export default function InternalWikiPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [departments, setDepartments] = useState<DepartmentCatalog[]>([]);
  const [services, setServices] = useState<ServiceRegistry[]>([]);
  const [docs, setDocs] = useState<WikiDoc[]>([]);
  const [details, setDetails] = useState<Record<string, WikiDocDetail>>({});
  const [expandedDocId, setExpandedDocId] = useState('');
  const [expandedPlaybookId, setExpandedPlaybookId] = useState('');
  const [query, setQuery] = useState('');
  const [hotelId, setHotelId] = useState('all');
  const [departmentKey, setDepartmentKey] = useState('all');
  const [serviceKey, setServiceKey] = useState('all');
  const [lang, setLang] = useState('vi');
  const [category, setCategory] = useState('all');
  const [chunks, setChunks] = useState<WikiChunk[]>([]);
  const [docPage, setDocPage] = useState(1);
  const [playbookPage, setPlaybookPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const hotelNameBySlug = useMemo(() => new Map(hotels.map(hotel => [hotel.slug, hotel.name])), [hotels]);
  const departmentNameByKey = useMemo(
    () => new Map(departments.map(item => [item.departmentKey, pickLocalizedText(item.name)])),
    [departments],
  );

  const playbooks = useMemo<PlaybookItem[]>(() => services
    .map(service => {
      const playbook = normalizePlaybook(service);
      if (!playbook) return null;
      return {
        id: service.id,
        hotelId: service.hotelId,
        serviceKey: service.serviceKey,
        serviceName: pickLocalizedText(service.name),
        departmentKeys: serviceDepartments(service),
        playbook,
      };
    })
    .filter(Boolean) as PlaybookItem[], [services]);

  const filteredPlaybooks = useMemo(() => playbooks.filter(item => {
    if (serviceKey !== 'all' && item.serviceKey !== serviceKey) return false;
    if (departmentKey !== 'all' && !item.departmentKeys.includes(departmentKey)) return false;
    return true;
  }), [departmentKey, playbooks, serviceKey]);

  const filteredDocs = useMemo(() => docs.filter(doc => {
    if (category !== 'all' && doc.category !== category) return false;
    if (lang !== 'all' && doc.lang !== lang && doc.lang !== 'all') return false;
    return true;
  }), [category, docs, lang]);

  const serviceOptions = useMemo(() => {
    const rows = services
      .filter(service => departmentKey === 'all' || serviceDepartments(service).includes(departmentKey))
      .map(service => ({
        value: service.serviceKey,
        label: `${pickLocalizedText(service.name)} (${service.serviceKey})`,
      }));
    return Array.from(new Map(rows.map(item => [item.value, item])).values());
  }, [departmentKey, services]);

  useEffect(() => {
    void loadBaseData();
  }, []);

  useEffect(() => {
    void loadWikiData();
    setDocPage(1);
    setPlaybookPage(1);
    setExpandedDocId('');
    setExpandedPlaybookId('');
  }, [hotelId]);

  useEffect(() => {
    setDocPage(1);
    setPlaybookPage(1);
  }, [category, departmentKey, lang, serviceKey]);

  async function loadBaseData() {
    try {
      const [hotelRes, departmentRes] = await Promise.all([
        hotelApi.list(),
        hotelApi.listDepartmentCatalogs(),
      ]);
      const hotelRows = Array.isArray(hotelRes.data) ? hotelRes.data : [];
      setHotels(hotelRows);
      setDepartments(Array.isArray(departmentRes.data) ? departmentRes.data.filter((item: DepartmentCatalog) => item.enabled) : []);
      await loadWikiDataForScope('all', hotelRows);
    } catch (err: any) {
      setToast({ msg: `Không tải được cấu hình wiki: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    }
  }

  async function loadWikiData() {
    await loadWikiDataForScope(hotelId, hotels);
  }

  async function loadWikiDataForScope(scopeHotelId: string, hotelRows: Hotel[]) {
    setLoading(true);
    try {
      const [docRes, serviceRows] = await Promise.all([
        internalRagApi.listDocuments(scopeHotelId),
        loadServicesForScope(scopeHotelId, hotelRows),
      ]);
      setDocs(docRes.data.documents ?? []);
      setServices(serviceRows);
    } catch (err: any) {
      setToast({ msg: `Không tải được wiki: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function loadServicesForScope(scopeHotelId: string, hotelRows: Hotel[]) {
    if (scopeHotelId !== 'all') {
      const res = await hotelApi.listServices(scopeHotelId);
      return Array.isArray(res.data) ? res.data : [];
    }
    const rows = await Promise.all(hotelRows.map(hotel => hotelApi.listServices(hotel.slug).catch(() => ({ data: [] }))));
    return rows.flatMap(res => Array.isArray(res.data) ? res.data : []);
  }

  async function searchWiki(event?: React.FormEvent) {
    event?.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await internalRagApi.query({
        hotelId,
        query: query.trim(),
        lang,
        department: departmentKey !== 'all' ? departmentKey : undefined,
      });
      setChunks(res.data.chunks ?? []);
    } catch (err: any) {
      setToast({ msg: `Tra cứu lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setSearching(false);
    }
  }

  async function loadDocDetail(doc: WikiDoc) {
    if (details[doc.documentId]) return details[doc.documentId];
    const res = await internalRagApi.getDocument(doc.documentId);
    const detail = res.data.document;
    if (!detail) throw new Error('Không tìm thấy tài liệu');
    setDetails(prev => ({ ...prev, [doc.documentId]: detail }));
    return detail as WikiDocDetail;
  }

  async function toggleDoc(doc: WikiDoc) {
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

  const playbookPages = Math.max(1, Math.ceil(filteredPlaybooks.length / PAGE_SIZE));
  const docPages = Math.max(1, Math.ceil(filteredDocs.length / PAGE_SIZE));
  const currentPlaybooks = paginate(filteredPlaybooks, Math.min(playbookPage, playbookPages));
  const currentDocs = paginate(filteredDocs, Math.min(docPage, docPages));

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Wiki nội bộ</h1>
          <p className="text-sm text-gray-500">
            Sổ tay tổng hợp Playbook dịch vụ và Internal RAG theo khách sạn, bộ phận, dịch vụ.
          </p>
        </div>
        <Button variant="outline" onClick={loadWikiData} loading={loading}>
          <RefreshCw className="h-4 w-4" /> Làm mới
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Search className="h-5 w-5" /> Bộ lọc wiki
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 lg:grid-cols-5">
          <div>
            <Label>Khách sạn</Label>
            <Select value={hotelId} onChange={e => setHotelId(e.target.value)}>
              <option value="all">Tất cả khách sạn</option>
              {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
            </Select>
          </div>
          <div>
            <Label>Bộ phận</Label>
            <Select value={departmentKey} onChange={e => setDepartmentKey(e.target.value)}>
              <option value="all">Tất cả bộ phận</option>
              {departments.map(item => (
                <option key={item.departmentKey} value={item.departmentKey}>{pickLocalizedText(item.name)} ({item.departmentKey})</option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Dịch vụ</Label>
            <Select value={serviceKey} onChange={e => setServiceKey(e.target.value)}>
              <option value="all">Tất cả dịch vụ</option>
              {serviceOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </div>
          <div>
            <Label>Ngôn ngữ</Label>
            <Select value={lang} onChange={e => setLang(e.target.value)}>
              {LANG_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </div>
          <div>
            <Label>Nhóm tài liệu</Label>
            <Select value={category} onChange={e => setCategory(e.target.value)}>
              {CATEGORY_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden border-indigo-100">
        <CardHeader className="bg-indigo-50/60">
          <CardTitle className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-indigo-700" /> Tra cứu sổ tay
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pt-5">
          <form className="grid gap-3 lg:grid-cols-[1fr_auto]" onSubmit={searchWiki}>
            <Input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Hỏi quy trình, checklist, xử lý sự cố..."
            />
            <Button type="submit" loading={searching}>
              <Search className="h-4 w-4" /> Tìm
            </Button>
          </form>
          <p className="rounded-xl bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700">
            Search dùng đúng filter khách sạn/bộ phận hiện tại. Nếu chọn tất cả, hệ thống ưu tiên tài liệu scope all.
          </p>

          {chunks.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2">
              {chunks.map((chunk, index) => (
                <article key={`${chunk.documentId ?? 'chunk'}-${index}`} className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <Badge variant="info">{chunk.category ?? 'general'}</Badge>
                    <Badge variant="gray">{chunk.lang ?? lang}</Badge>
                    <span className="text-xs text-gray-500">{chunk.documentId || 'Tài liệu nội bộ'}</span>
                  </div>
                  <p className="whitespace-pre-wrap text-sm leading-6 text-gray-800">{chunk.content}</p>
                </article>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <section className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5" /> Playbook dịch vụ ({filteredPlaybooks.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            {filteredPlaybooks.length === 0 ? (
              <EmptyWikiState text="Chưa có playbook phù hợp với bộ lọc hiện tại." />
            ) : (
              <div className="space-y-3">
                {currentPlaybooks.map(item => {
                  const expanded = expandedPlaybookId === item.id;
                  return (
                    <article key={item.id} className={expanded ? 'rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4' : 'rounded-2xl border border-gray-200 bg-white p-4'}>
                      <button type="button" className="flex w-full items-start justify-between gap-3 text-left" onClick={() => setExpandedPlaybookId(expanded ? '' : item.id)}>
                        <div>
                          <h2 className="font-semibold text-gray-900">{item.serviceName}</h2>
                          <p className="mt-1 text-xs text-gray-500">
                            {hotelNameBySlug.get(item.hotelId) ?? item.hotelId} · {item.serviceKey}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {item.departmentKeys.length ? item.departmentKeys.map(key => (
                              <Badge key={key} variant="gray">{departmentNameByKey.get(key) ?? key}</Badge>
                            )) : <Badge variant="warning">Chưa gắn bộ phận</Badge>}
                          </div>
                        </div>
                        {expanded ? <ChevronUp className="h-5 w-5 text-gray-400" /> : <ChevronDown className="h-5 w-5 text-gray-400" />}
                      </button>
                      {expanded && (
                        <div className="mt-4 space-y-4 rounded-2xl bg-white p-4">
                          {item.playbook.summary && (
                            <section>
                              <h3 className="text-sm font-semibold text-gray-900">Tóm tắt xử lý</h3>
                              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-700">{item.playbook.summary}</p>
                            </section>
                          )}
                          {Boolean(item.playbook.checklist?.length) && (
                            <section>
                              <h3 className="text-sm font-semibold text-gray-900">Checklist</h3>
                              <ol className="mt-2 space-y-2">
                                {item.playbook.checklist?.map((step, index) => (
                                  <li key={`${item.id}-step-${step.key || index}`} className="flex gap-3 rounded-xl bg-gray-50 p-3 text-sm text-gray-700">
                                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                                    <span>{step.label || step.key}</span>
                                  </li>
                                ))}
                              </ol>
                            </section>
                          )}
                          {Boolean(item.playbook.warnings?.length) && (
                            <section className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                              <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-800">
                                <AlertTriangle className="h-4 w-4" /> Lưu ý
                              </h3>
                              <ul className="mt-2 space-y-1 text-sm text-amber-800">
                                {item.playbook.warnings?.filter(Boolean).map((warning, index) => (
                                  <li key={`${item.id}-warning-${index}`}>• {warning}</li>
                                ))}
                              </ul>
                            </section>
                          )}
                          {item.playbook.completionNoteTemplate && (
                            <section>
                              <h3 className="text-sm font-semibold text-gray-900">Mẫu ghi chú hoàn tất</h3>
                              <p className="mt-2 rounded-xl bg-gray-50 p-3 text-sm text-gray-700">{item.playbook.completionNoteTemplate}</p>
                            </section>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
                <Pagination page={playbookPage} pages={playbookPages} onPage={setPlaybookPage} />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5" /> Tài liệu sổ tay ({filteredDocs.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            {filteredDocs.length === 0 ? (
              <EmptyWikiState text="Chưa có tài liệu phù hợp với bộ lọc hiện tại." />
            ) : (
              <div className="space-y-3">
                {currentDocs.map(doc => {
                  const expanded = expandedDocId === doc.documentId;
                  const detail = details[doc.documentId];
                  return (
                    <article key={doc.documentId} className={expanded ? 'rounded-2xl border border-indigo-200 bg-indigo-50/30 p-4' : 'rounded-2xl border border-gray-200 bg-white p-4'}>
                      <button type="button" className="flex w-full items-start justify-between gap-3 text-left" onClick={() => toggleDoc(doc)}>
                        <div className="min-w-0">
                          <h2 className="truncate font-semibold text-gray-900">{doc.filename}</h2>
                          <p className="mt-1 break-all text-xs text-gray-500">{doc.documentId}</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Badge variant="gray">{doc.lang}</Badge>
                            <Badge variant="info">{doc.category}</Badge>
                            <Badge variant="success">{doc.chunks} chunks</Badge>
                            {doc.hotelId === 'all' && <Badge variant="warning">Tất cả khách sạn</Badge>}
                          </div>
                        </div>
                        {expanded ? <ChevronUp className="h-5 w-5 text-gray-400" /> : <ChevronDown className="h-5 w-5 text-gray-400" />}
                      </button>

                      {expanded && (
                        <div className="mt-4 space-y-3 rounded-2xl bg-white p-4">
                          {detail ? detail.chunks.map(chunk => (
                            <details key={`${doc.documentId}-${chunk.index}`} className="rounded-xl border border-gray-200 bg-gray-50 p-3" open={chunk.content.length <= 500}>
                              <summary className="cursor-pointer text-sm font-semibold text-gray-900">
                                Mục #{chunk.index + 1}
                                {chunk.content.length > 500 && <span className="ml-2 text-xs font-normal text-gray-500">{previewText(chunk.content)}...</span>}
                              </summary>
                              <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-gray-800">{chunk.content}</p>
                            </details>
                          )) : (
                            <p className="py-6 text-center text-sm text-gray-500">Đang tải tài liệu...</p>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
                <Pagination page={docPage} pages={docPages} onPage={setDocPage} />
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}

function EmptyWikiState({ text }: { text: string }) {
  return <div className="rounded-xl bg-gray-50 p-8 text-center text-sm text-gray-500">{text}</div>;
}

function Pagination({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2 text-sm text-gray-600">
      <span>Trang {page}/{pages}</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Trước</Button>
        <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Sau</Button>
      </div>
    </div>
  );
}
