'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import { hotelApi, ragApi, apiKeyApi } from '@/api/client';
import type { Hotel, ApiKey } from '@/types';
import {
  Card, CardContent, CardHeader, CardTitle,
  Button, Select, Badge, Spinner, Toast, Label, Input,
} from '@/components/ui';
import {
  Upload, FileText, Trash2, Plus, Search,
  ChevronDown, ChevronUp, CheckCircle, XCircle,
  BookOpen, RefreshCw, Send, Eye, EyeOff,
  Edit3, Save, X, Copy, AlertTriangle, ShieldCheck,
} from 'lucide-react';

// ─── Types ─────────────────────────────────────────────────────────────────

interface UploadedDoc {
  id:          string;
  documentId:  string;
  filename:    string;
  lang:        string;
  category:    string;
  chunks:      number;
  status:      'uploading' | 'success' | 'error';
  error?:      string;
  uploadedAt:  Date;
  hotelId?:     string | null;
  ownerStatus?: 'active' | 'foreign' | 'unassigned';
}

interface RagDocumentDetail {
  documentId: string;
  filename: string;
  lang: string;
  category: string;
  hotelId: string | null;
  chunks: Array<{ index: number; content: string }>;
}

interface RagQualityReport {
  summary: {
    totalChunks: number;
    totalDocuments: number;
    duplicateChunks: number;
    tooShortChunks: number;
    tooLongChunks: number;
    missingHotelIdChunks: number;
    foreignHotelIdChunks: number;
    encodingIssueChunks: number;
    score: number;
  };
  issues: Array<{
    type: string;
    severity: 'warning' | 'danger';
    documentId: string;
    filename: string;
    hotelId: string | null;
    chunkIndex: number;
    length: number;
    message: string;
    preview: string;
    duplicateCount?: number;
  }>;
  documents: Array<{
    documentId: string;
    filename: string;
    hotelId: string | null;
    chunks: number;
    issues: number;
    queryHint: string;
  }>;
}

interface TextEntry {
  id:       string;
  title:    string;
  content:  string;
  lang:     string;
  category: string;
}

const LANG_OPTIONS = [
  { value: 'vi',  label: '🇻🇳 Tiếng Việt' },
  { value: 'en',  label: '🇬🇧 English' },
  { value: 'zh',  label: '🇨🇳 中文' },
  { value: 'ja',  label: '🇯🇵 日本語' },
  { value: 'ko',  label: '🇰🇷 한국어' },
  { value: 'all', label: '🌐 Tất cả ngôn ngữ' },
];

const CATEGORY_OPTIONS = [
  { value: 'menu',    label: '🍽️ Menu & Ẩm thực',      desc: 'Thực đơn, món ăn, đồ uống' },
  { value: 'policy',  label: '📋 Chính sách',           desc: 'Check-in/out, giá phòng, hủy đặt' },
  { value: 'faq',     label: '❓ FAQ',                  desc: 'Câu hỏi thường gặp' },
  { value: 'room',    label: '🛏️ Phòng & Tiện nghi',   desc: 'Loại phòng, tiện ích, view' },
  { value: 'service', label: '🌟 Dịch vụ',              desc: 'Spa, tour, đưa đón, giặt ủi' },
  { value: 'general', label: '📌 Thông tin chung',      desc: 'Địa chỉ, giờ mở cửa, liên hệ' },
];

const FILE_ICONS: Record<string, string> = {
  pdf:  '📄', docx: '📝', doc: '📝',
  txt:  '📃', md:   '📃', json: '📊',
};

function getFileIcon(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return FILE_ICONS[ext] ?? '📁';
}

function generateDocId(filename: string) {
  return `doc-${filename.replace(/[^a-z0-9]/gi, '-').toLowerCase()}-${Date.now()}`;
}

// ─── Component ─────────────────────────────────────────────────────────────

export default function KnowledgePage() {
  const [hotels,    setHotels]    = useState<Hotel[]>([]);
  const [slug,      setSlug]      = useState('all');
  const [apiKeys,   setApiKeys]   = useState<ApiKey[]>([]);
  const [docs,      setDocs]      = useState<UploadedDoc[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [quality, setQuality] = useState<RagQualityReport | null>(null);
  const [qualityLoading, setQualityLoading] = useState(false);
  const [showQualityIssues, setShowQualityIssues] = useState(false);
  const [tab,       setTab]       = useState<'upload' | 'text' | 'test'>('upload');
  const [dragOver,  setDragOver]  = useState(false);
  const [toast,     setToast]     = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Upload form state
  const [uploadLang, setUploadLang] = useState('vi');
  const [uploadCat,  setUploadCat]  = useState('general');
  const [uploading,  setUploading]  = useState(false);
  const [applyAllHotels, setApplyAllHotels] = useState(false);
  const [targetHotelIds, setTargetHotelIds] = useState<string[]>([]);

  // Text entry state
  const [textEntry,  setTextEntry]  = useState<TextEntry>({
    id: '', title: '', content: '', lang: 'vi', category: 'general',
  });
  const [savingText, setSavingText] = useState(false);

  // Search test state
  const [testQuery,    setTestQuery]    = useState('');
  const [testLang,     setTestLang]     = useState('vi');
  const [testApiKey,   setTestApiKey]   = useState('');
  const [testResult,   setTestResult]   = useState<any>(null);
  const [testing,      setTesting]      = useState(false);
  const [showRagChunks, setShowRagChunks] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<RagDocumentDetail | null>(null);
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [docEditing, setDocEditing] = useState(false);
  const [docSaving, setDocSaving] = useState(false);
  const [docForm, setDocForm] = useState({
    filename: '',
    lang: 'vi',
    category: 'general',
    chunksText: '',
  });
  const [cloneDoc, setCloneDoc] = useState<UploadedDoc | null>(null);
  const [cloneAllHotels, setCloneAllHotels] = useState(false);
  const [cloneTargetHotelIds, setCloneTargetHotelIds] = useState<string[]>([]);
  const [cloningDoc, setCloningDoc] = useState(false);
  const [docSearch, setDocSearch] = useState('');
  const [docLangFilter, setDocLangFilter] = useState('all');
  const [docCategoryFilter, setDocCategoryFilter] = useState('all');
  const [docOwnerFilter, setDocOwnerFilter] = useState('all');
  const [docPage, setDocPage] = useState(1);
  const [docPageSize, setDocPageSize] = useState(10);
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [expandedChunks, setExpandedChunks] = useState<Record<string, boolean>>({});
  const [docDetails, setDocDetails] = useState<Record<string, RagDocumentDetail>>({});
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);

  const [isOpen, setIsOpen] = useState(true);

  useEffect(() => {
    hotelApi.list().then(r => {
      setHotels(r.data);
    });
  }, []);

  useEffect(() => {
    if (!slug) return;
    if (slug === 'all') {
      setApiKeys([]);
      setTestApiKey('');
      loadDocs('all');
      return;
    }
    apiKeyApi.list(slug).then(r => {
      setApiKeys(r.data.filter((k: ApiKey) => k.isActive));
      if (r.data.length > 0) setTestApiKey(r.data[0].key);
    });
    loadDocs(slug);
  }, [slug]);

  useEffect(() => {
    setDocPage(1);
  }, [docSearch, docLangFilter, docCategoryFilter, docOwnerFilter, slug]);

  async function loadDocs(hotelId = slug) {
    if (!hotelId) return;
    setDocsLoading(true);
    try {
      const res = await ragApi.listDocuments(hotelId);
      const loaded: UploadedDoc[] = (res.data.documents ?? []).map((doc: any) => ({
        id: doc.documentId,
        documentId: doc.documentId,
        filename: doc.filename ?? doc.documentId,
        lang: doc.lang ?? 'all',
        category: doc.category ?? 'general',
        chunks: doc.chunks ?? 0,
        status: 'success',
        uploadedAt: doc.uploadedAt ? new Date(doc.uploadedAt) : new Date(0),
        hotelId: doc.hotelId ?? null,
        ownerStatus: doc.ownerStatus ?? 'active',
      }));
      setDocs(loaded);
      await loadQuality(hotelId);
    } catch (err: any) {
      setToast({ msg: `Không tải được danh sách tài liệu: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setDocsLoading(false);
    }
  }

  // ── Upload ────────────────────────────────────────────────────────────────

  async function loadQuality(hotelId = slug, documentId?: string) {
    setQualityLoading(true);
    try {
      const res = await ragApi.quality({
        hotelId,
        documentId,
        minChars: 40,
        maxChars: 2200,
      });
      setQuality({
        summary: res.data.summary,
        issues: res.data.issues ?? [],
        documents: res.data.documents ?? [],
      });
    } catch (err: any) {
      setToast({ msg: `Không tải được RAG health: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setQualityLoading(false);
    }
  }

  function getTargetHotelIds() {
    if (applyAllHotels) return hotels.map(hotel => hotel.slug);
    const selected = targetHotelIds.filter(Boolean);
    if (selected.length > 0) return selected;
    return slug !== 'all' ? [slug] : [];
  }

  function toggleTargetHotel(hotelId: string) {
    setTargetHotelIds(prev => prev.includes(hotelId)
      ? prev.filter(value => value !== hotelId)
      : [...prev, hotelId]);
  }

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    uploadFiles(files);
  }, [slug, uploadLang, uploadCat]);

  async function uploadFiles(files: File[]) {
    const targetHotels = getTargetHotelIds();
    if (targetHotels.length === 0) {
      setToast({ msg: 'Vui lòng chọn ít nhất một khách sạn để lưu RAG', type: 'error' });
      return;
    }
    const allowed = ['pdf','docx','doc','txt','md','json'];
    const valid   = files.filter(f => allowed.includes(f.name.split('.').pop()?.toLowerCase() ?? ''));

    if (valid.length === 0) {
      setToast({ msg: 'Chỉ hỗ trợ: PDF, DOCX, TXT, MD, JSON', type: 'error' });
      return;
    }

    setUploading(true);

    for (const file of valid) {
      const documentId = generateDocId(file.name);
      const pending: UploadedDoc = {
        id:         crypto.randomUUID(),
        documentId,
        filename:   file.name,
        lang:       uploadLang,
        category:   uploadCat,
        chunks:     0,
        status:     'uploading',
        uploadedAt: new Date(),
      };
      setDocs(prev => [pending, ...prev]);

      try {
        const res = await ragApi.uploadFile(targetHotels[0], file, {
          lang: uploadLang, category: uploadCat, documentId, hotelIds: targetHotels,
        });
        setDocs(prev => prev.map(d =>
          d.id === pending.id
            ? { ...d, status: 'success', chunks: res.data.chunksIngested }
            : d
        ));
        setToast({ msg: `✅ "${file.name}" — ${res.data.chunksIngested} chunks`, type: 'success' });
      } catch (err: any) {
        setDocs(prev => prev.map(d =>
          d.id === pending.id
            ? { ...d, status: 'error', error: err.response?.data?.message ?? err.message }
            : d
        ));
        setToast({ msg: `❌ "${file.name}" lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
      }
    }
    setUploading(false);
  }

  async function deleteDoc(doc: UploadedDoc) {
    if (slug === 'all' && !doc.hotelId) {
      setToast({ msg: 'Tài liệu chưa gắn hotel. Hãy chọn hotel cụ thể, mở chi tiết và lưu lại trước khi xóa.', type: 'error' });
      return;
    }
    if (!confirm(`Xóa tài liệu "${doc.filename}" khỏi RAG?`)) return;
    try {
      await ragApi.deleteDocument(doc.documentId, slug === 'all' ? doc.hotelId ?? undefined : slug);
      setDocs(prev => prev.filter(d => d.id !== doc.id));
      setToast({ msg: 'Đã xóa tài liệu', type: 'success' });
    } catch {
      setToast({ msg: 'Lỗi xóa tài liệu', type: 'error' });
    }
  }

  // ── Text entry ────────────────────────────────────────────────────────────

  function getCloneSourceHotelId(doc: UploadedDoc | null) {
    return doc?.hotelId ?? (slug !== 'all' ? slug : null);
  }

  function getCloneAvailableHotels(doc = cloneDoc) {
    const sourceHotelId = getCloneSourceHotelId(doc);
    return hotels.filter(hotel => hotel.slug !== sourceHotelId);
  }

  function openCloneDoc(doc: UploadedDoc) {
    const available = getCloneAvailableHotels(doc);
    setCloneDoc(doc);
    setCloneAllHotels(false);
    setCloneTargetHotelIds(available.length === 1 ? [available[0].slug] : []);
  }

  function toggleCloneTargetHotel(hotelId: string) {
    setCloneTargetHotelIds(prev => prev.includes(hotelId)
      ? prev.filter(value => value !== hotelId)
      : [...prev, hotelId]);
  }

  async function cloneSelectedDoc() {
    if (!cloneDoc) return;
    const available = getCloneAvailableHotels(cloneDoc);
    const targetHotelIds = cloneAllHotels
      ? available.map(hotel => hotel.slug)
      : cloneTargetHotelIds.filter(Boolean);
    if (targetHotelIds.length === 0) {
      setToast({ msg: 'Vui lòng chọn ít nhất một khách sạn để clone RAG', type: 'error' });
      return;
    }
    setCloningDoc(true);
    try {
      const res = await ragApi.cloneDocument(cloneDoc.documentId, targetHotelIds);
      setToast({ msg: `Đã clone "${cloneDoc.filename}" sang ${targetHotelIds.length} khách sạn (${res.data.chunksIngested} chunks)`, type: 'success' });
      setCloneDoc(null);
      setCloneAllHotels(false);
      setCloneTargetHotelIds([]);
      await loadDocs();
    } catch (err: any) {
      setToast({ msg: `Lỗi clone RAG: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setCloningDoc(false);
    }
  }

  async function openDoc(doc: UploadedDoc) {
    try {
      const res = await ragApi.getDocument(doc.documentId);
      const detail = res.data.document as RagDocumentDetail | null;
      if (!detail) {
        setToast({ msg: 'Không tìm thấy chi tiết tài liệu', type: 'error' });
        return;
      }
      setSelectedDoc(detail);
      setDocForm({
        filename: detail.filename,
        lang: detail.lang,
        category: detail.category,
        chunksText: detail.chunks.map(c => c.content).join('\n\n---CHUNK---\n\n'),
      });
      setDocEditing(false);
      setDocModalOpen(true);
    } catch (err: any) {
      setToast({ msg: `Không tải được chi tiết: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    }
  }

  async function toggleDocInline(doc: UploadedDoc) {
    if (expandedDocId === doc.documentId) {
      setExpandedDocId(null);
      return;
    }
    setExpandedDocId(doc.documentId);
    if (docDetails[doc.documentId]) return;
    setDetailLoadingId(doc.documentId);
    try {
      const res = await ragApi.getDocument(doc.documentId);
      const detail = res.data.document as RagDocumentDetail | null;
      if (!detail) {
        setToast({ msg: 'Khong tim thay chi tiet tai lieu', type: 'error' });
        return;
      }
      setDocDetails(prev => ({ ...prev, [doc.documentId]: detail }));
    } catch (err: any) {
      setToast({ msg: `Khong tai duoc chunks: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setDetailLoadingId(null);
    }
  }

  async function openInlineChunk(documentId: string, chunkIndex: number, hotelId?: string | null) {
    const targetDoc = docs.find(doc => doc.documentId === documentId) ?? {
      id: documentId,
      documentId,
      filename: documentId,
      lang: 'all',
      category: 'general',
      chunks: 0,
      status: 'success' as const,
      uploadedAt: new Date(0),
      hotelId: hotelId ?? null,
      ownerStatus: 'active' as const,
    };
    if (hotelId && hotelId !== slug && hotelId !== 'all' && hotels.some(hotel => hotel.slug === hotelId)) {
      setSlug(hotelId);
    }
    setExpandedDocId(documentId);
    setExpandedChunks(prev => ({ ...prev, [`${documentId}:${chunkIndex}`]: true }));
    if (docDetails[documentId]) return;
    setDetailLoadingId(documentId);
    try {
      const res = await ragApi.getDocument(targetDoc.documentId);
      const detail = res.data.document as RagDocumentDetail | null;
      if (!detail) {
        setToast({ msg: 'Khong tim thay chi tiet tai lieu', type: 'error' });
        return;
      }
      setDocDetails(prev => ({ ...prev, [documentId]: detail }));
    } catch (err: any) {
      setToast({ msg: `Khong tai duoc chunk: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setDetailLoadingId(null);
    }
  }

  function startDocumentTest(doc: RagQualityReport['documents'][number]) {
    if (doc.hotelId && doc.hotelId !== slug && hotels.some(hotel => hotel.slug === doc.hotelId)) {
      setSlug(doc.hotelId);
    }
    setTab('test');
    setTestQuery(doc.queryHint);
  }

  function toggleChunk(docId: string, index: number) {
    const key = `${docId}:${index}`;
    setExpandedChunks(prev => ({ ...prev, [key]: !prev[key] }));
  }

  async function copyText(text: string, message = 'Da copy noi dung') {
    try {
      await navigator.clipboard.writeText(text);
      setToast({ msg: message, type: 'success' });
    } catch {
      setToast({ msg: 'Khong copy duoc noi dung', type: 'error' });
    }
  }

  async function copyDocChunks(doc: UploadedDoc) {
    let detail = docDetails[doc.documentId];
    if (!detail) {
      setDetailLoadingId(doc.documentId);
      try {
        const res = await ragApi.getDocument(doc.documentId);
        const loaded = res.data.document as RagDocumentDetail | null;
        if (!loaded) {
          setToast({ msg: 'Khong tim thay chunks de copy', type: 'error' });
          return;
        }
        detail = loaded;
        setDocDetails(prev => ({ ...prev, [doc.documentId]: loaded }));
      } catch (err: any) {
        setToast({ msg: `Khong copy duoc tai lieu: ${err.response?.data?.message ?? err.message}`, type: 'error' });
        return;
      } finally {
        setDetailLoadingId(null);
      }
    }
    await copyText(detail.chunks.map(chunk => chunk.content).join('\n\n'), 'Da copy toan bo tai lieu');
  }

  function getChunkTitle(content: string) {
    const firstLine = content.split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? content.trim();
    return firstLine.length > 120 ? `${firstLine.slice(0, 120)}...` : firstLine || 'Chunk trong';
  }

  async function saveDocEdit() {
    if (!selectedDoc) return;
    if (slug === 'all') {
      setToast({ msg: 'Vui lòng chọn một khách sạn cụ thể trước khi lưu/sửa tài liệu', type: 'error' });
      return;
    }
    const chunks = docForm.chunksText
      .split(/\n\s*---CHUNK---\s*\n/g)
      .map(c => c.trim())
      .filter(Boolean);

    if (!docForm.filename.trim() || chunks.length === 0) {
      setToast({ msg: 'Cần có tên tài liệu và ít nhất 1 chunk', type: 'error' });
      return;
    }

    setDocSaving(true);
    try {
      const res = await ragApi.updateDocument(selectedDoc.documentId, {
        hotelId: slug,
        lang: docForm.lang,
        category: docForm.category,
        filename: docForm.filename.trim(),
        chunks,
      });
      setSelectedDoc({
        ...selectedDoc,
        filename: docForm.filename.trim(),
        lang: docForm.lang,
        category: docForm.category,
        hotelId: slug,
        chunks: chunks.map((content, index) => ({ index, content })),
      });
      setDocEditing(false);
      await loadDocs();
      setToast({ msg: `Đã cập nhật tài liệu (${res.data.chunksIngested} chunks)`, type: 'success' });
    } catch (err: any) {
      setToast({ msg: `Lỗi cập nhật: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setDocSaving(false);
    }
  }

  async function saveText() {
    const targetHotels = getTargetHotelIds();
    if (targetHotels.length === 0) {
      setToast({ msg: 'Vui lòng chọn ít nhất một khách sạn để lưu RAG', type: 'error' });
      return;
    }
    if (!textEntry.title.trim() || !textEntry.content.trim()) {
      setToast({ msg: 'Cần nhập tiêu đề và nội dung', type: 'error' });
      return;
    }
    setSavingText(true);
    try {
      // Tách nội dung thành chunks đơn giản theo đoạn văn
      const chunks = textEntry.content
        .split(/\n\n+/)
        .map(c => c.trim())
        .filter(c => c.length > 30);

      if (chunks.length === 0) {
        setToast({ msg: 'Nội dung quá ngắn', type: 'error' });
        return;
      }

      const documentId = generateDocId(textEntry.title);
      const res = await ragApi.ingestText({
        hotelId:    targetHotels[0],
        hotelIds:   targetHotels,
        lang:       textEntry.lang,
        category:   textEntry.category,
        documentId,
        filename:   textEntry.title,
        chunks,
      });

      const newDoc: UploadedDoc = {
        id:         crypto.randomUUID(),
        documentId,
        filename:   textEntry.title,
        lang:       textEntry.lang,
        category:   textEntry.category,
        chunks:     res.data.chunksIngested,
        status:     'success',
        uploadedAt: new Date(),
      };
      setDocs(prev => [newDoc, ...prev]);
      setTextEntry({ id: '', title: '', content: '', lang: 'vi', category: 'general' });
      setToast({ msg: `✅ Đã lưu "${textEntry.title}" — ${res.data.chunksIngested} chunks`, type: 'success' });
    } catch (err: any) {
      setToast({ msg: `Lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setSavingText(false);
    }
  }

  // ── Test search ───────────────────────────────────────────────────────────

  async function runTest() {
    if (slug === 'all') {
      setToast({ msg: 'Vui lòng chọn một khách sạn cụ thể để test RAG', type: 'error' });
      return;
    }
    if (!testQuery.trim()) return;
    if (!testApiKey) {
      setToast({ msg: 'Vui lòng chọn API key để test RAG', type: 'error' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      // Tạm dùng X-API-Key header
      const res = await ragApi.searchTest(slug, testQuery, testLang, testApiKey);
      setTestResult(res.data);
    } catch (err: any) {
      setTestResult({ error: err.response?.data?.message ?? err.message });
    } finally { setTesting(false); }
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  const catLabel = (v: string) => CATEGORY_OPTIONS.find(c => c.value === v)?.label ?? v;
  const langLabel = (v: string) => LANG_OPTIONS.find(l => l.value === v)?.label ?? v;
  const normalizedDocSearch = docSearch.trim().toLowerCase();
  const filteredDocs = docs.filter(doc => {
    const matchesSearch = !normalizedDocSearch || [
      doc.filename,
      doc.documentId,
      doc.hotelId ?? '',
      doc.category,
      doc.lang,
    ].some(value => String(value).toLowerCase().includes(normalizedDocSearch));
    const matchesLang = docLangFilter === 'all' || doc.lang === docLangFilter;
    const matchesCategory = docCategoryFilter === 'all' || doc.category === docCategoryFilter;
    const matchesOwner = docOwnerFilter === 'all' || (doc.ownerStatus ?? 'active') === docOwnerFilter;
    return matchesSearch && matchesLang && matchesCategory && matchesOwner;
  });
  const docTotalPages = Math.max(1, Math.ceil(filteredDocs.length / docPageSize));
  const safeDocPage = Math.min(docPage, docTotalPages);
  const visibleDocs = filteredDocs.slice((safeDocPage - 1) * docPageSize, safeDocPage * docPageSize);

  return (
    <div className="p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Cơ sở kiến thức (RAG)</h1>
          <p className="text-gray-500 text-sm mt-0.5">
            Upload tài liệu để bot trả lời chính xác hơn
          </p>
        </div>
        <Select value={slug} onChange={e => setSlug(e.target.value)} className="w-56">
          <option value="all">Tất cả khách sạn</option>
          {hotels.map(h => <option key={h.slug} value={h.slug}>{h.name}</option>)}
        </Select>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-4 gap-4 mb-6">
        {CATEGORY_OPTIONS.slice(0,4).map(cat => {
          const count = docs.filter(d => d.category === cat.value && d.status === 'success').length;
          return (
            <Card key={cat.value} className={count > 0 ? 'border-indigo-200 bg-indigo-50/30' : ''}>
              <CardContent className="py-3 flex items-center gap-3">
                <span className="text-2xl">{cat.label.split(' ')[0]}</span>
                <div>
                  <p className="font-bold text-gray-900 text-lg">{count}</p>
                  <p className="text-xs text-gray-500">{cat.label.slice(3)}</p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card className="mb-6">
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2">
              {quality && quality.summary.score >= 80 ? <ShieldCheck className="w-5 h-5 text-emerald-600" /> : <AlertTriangle className="w-5 h-5 text-amber-600" />}
              RAG Quality / Knowledge Health
            </CardTitle>
            <div className="flex items-center gap-2">
              {quality && <Badge variant={quality.summary.score >= 80 ? 'success' : quality.summary.score >= 50 ? 'warning' : 'danger'}>Score {quality.summary.score}/100</Badge>}
              <Button variant="outline" size="sm" onClick={() => loadQuality(slug)} loading={qualityLoading}>
                <RefreshCw className="w-4 h-4" /> Quét lại
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setShowQualityIssues(prev => !prev)}>
                {showQualityIssues ? 'Ẩn lỗi' : 'Xem lỗi'}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {qualityLoading && !quality ? (
            <div className="flex justify-center py-6"><Spinner /></div>
          ) : quality ? (
            <>
              <div className="grid grid-cols-4 lg:grid-cols-8 gap-3">
                {[
                  ['Documents', quality.summary.totalDocuments, 'info'],
                  ['Chunks', quality.summary.totalChunks, 'info'],
                  ['Trùng', quality.summary.duplicateChunks, quality.summary.duplicateChunks ? 'warning' : 'success'],
                  ['Quá ngắn', quality.summary.tooShortChunks, quality.summary.tooShortChunks ? 'warning' : 'success'],
                  ['Quá dài', quality.summary.tooLongChunks, quality.summary.tooLongChunks ? 'warning' : 'success'],
                  ['Thiếu hotelId', quality.summary.missingHotelIdChunks, quality.summary.missingHotelIdChunks ? 'danger' : 'success'],
                  ['Sai hotelId', quality.summary.foreignHotelIdChunks, quality.summary.foreignHotelIdChunks ? 'warning' : 'success'],
                  ['Encoding', quality.summary.encodingIssueChunks, quality.summary.encodingIssueChunks ? 'danger' : 'success'],
                ].map(([label, value, variant]) => (
                  <div key={label as string} className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                    <p className="text-xs text-gray-500">{label}</p>
                    <Badge variant={variant as any} className="mt-2">{value as number}</Badge>
                  </div>
                ))}
              </div>

              {showQualityIssues && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-gray-200 overflow-hidden">
                    <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                      <p className="font-semibold text-sm text-gray-900">Issues ({quality.issues.length})</p>
                      <span className="text-xs text-gray-500">Tối đa 300 dòng</span>
                    </div>
                    <div className="max-h-96 overflow-y-auto divide-y divide-gray-100">
                      {quality.issues.length === 0 ? (
                        <div className="p-4 text-sm text-emerald-700">Không phát hiện lỗi chất lượng RAG.</div>
                      ) : quality.issues.map((issue, index) => (
                        <div key={`${issue.documentId}-${issue.chunkIndex}-${issue.type}-${index}`} className="p-4">
                          <div className="flex items-center gap-2 mb-2">
                            <Badge variant={issue.severity === 'danger' ? 'danger' : 'warning'}>{issue.type}</Badge>
                            <span className="text-xs text-gray-500">chunk #{issue.chunkIndex} · {issue.length} ký tự</span>
                          </div>
                          <p className="text-sm font-medium text-gray-900">{issue.filename}</p>
                          <p className="text-xs text-gray-500 mt-1">{issue.message}</p>
                          <p className="text-xs text-gray-700 mt-2 line-clamp-2">{issue.preview}</p>
                          <button
                            className="mt-2 text-xs text-indigo-600 hover:underline"
                            onClick={() => openInlineChunk(issue.documentId, issue.chunkIndex, issue.hotelId)}
                          >
                            Mở document/chunk này
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-gray-200 overflow-hidden">
                    <div className="px-4 py-3 bg-gray-50 border-b border-gray-200">
                      <p className="font-semibold text-sm text-gray-900">Documents cần chú ý</p>
                    </div>
                    <div className="max-h-96 overflow-y-auto divide-y divide-gray-100">
                      {quality.documents.filter(doc => doc.issues > 0).length === 0 ? (
                        <div className="p-4 text-sm text-emerald-700">Tài liệu đang sạch.</div>
                      ) : quality.documents.filter(doc => doc.issues > 0).slice(0, 30).map(doc => (
                        <div key={doc.documentId} className="p-4">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-gray-900">{doc.filename}</p>
                              <p className="text-xs text-gray-500">{doc.chunks} chunks · hotelId: {doc.hotelId || '—'}</p>
                            </div>
                            <Badge variant="warning">{doc.issues} lỗi</Badge>
                          </div>
                          {doc.queryHint && (
                            <button
                              className="mt-2 text-xs text-indigo-600 hover:underline"
                              onClick={() => startDocumentTest(doc)}
                            >
                              Test query gợi ý: “{doc.queryHint.slice(0, 80)}”
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-gray-500">Bấm “Quét lại” để kiểm tra chất lượng dữ liệu RAG.</p>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-5 gap-6">
        {/* Left — Upload/Text/Test panel */}
       <div className={`${isOpen ? "col-span-2" : "hidden"} bg-gray-200 p-4 rounded`}>
          {/* Tab selector */}
          <div className="flex gap-1 mb-4 bg-gray-100 p-1 rounded-xl">
            {[
              { id: 'upload', label: '📤 Upload file' },
              { id: 'text',   label: '✏️ Nhập text' },
              { id: 'test',   label: '🔍 Test tìm kiếm' },
            ].map(t => (
              <button key={t.id} onClick={() => setTab(t.id as any)}
                className={`flex-1 py-2 rounded-lg text-xs font-medium transition-colors ${
                  tab === t.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                }`}>
                {t.label}
              </button>
            ))}
          </div>

          {tab !== 'test' && (
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 space-y-3 mb-4">
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={applyAllHotels}
                  onChange={e => {
                    setApplyAllHotels(e.target.checked);
                    if (e.target.checked) setTargetHotelIds([]);
                  }}
                />
                Lưu RAG cho tất cả khách sạn
              </label>
              {!applyAllHotels && (
                <div className="grid grid-cols-1 gap-2 max-h-36 overflow-y-auto">
                  {hotels.map(hotel => {
                    const checked = targetHotelIds.length > 0 ? targetHotelIds.includes(hotel.slug) : slug === hotel.slug;
                    return (
                      <label key={hotel.slug} className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTargetHotel(hotel.slug)}
                        />
                        <span className="truncate">{hotel.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── UPLOAD FILE ── */}
          {tab === 'upload' && (
            <div className="space-y-4">
              {/* Lang + Category */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Ngôn ngữ tài liệu</Label>
                  <select value={uploadLang} onChange={e => setUploadLang(e.target.value)}
                    className="h-9 w-full rounded-lg border border-gray-300 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                    {LANG_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Danh mục</Label>
                  <select value={uploadCat} onChange={e => setUploadCat(e.target.value)}
                    className="h-9 w-full rounded-lg border border-gray-300 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                    {CATEGORY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
              </div>
              <p className="text-xs text-gray-500 -mt-2">
                💡 {CATEGORY_OPTIONS.find(c => c.value === uploadCat)?.desc}
              </p>

              <div className="hidden rounded-xl border border-gray-200 bg-gray-50 p-3 space-y-3">
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={applyAllHotels}
                    onChange={e => {
                      setApplyAllHotels(e.target.checked);
                      if (e.target.checked) setTargetHotelIds([]);
                    }}
                  />
                  Lưu RAG cho tất cả khách sạn
                </label>
                {!applyAllHotels && (
                  <div className="grid grid-cols-1 gap-2 max-h-36 overflow-y-auto">
                    {hotels.map(hotel => {
                      const checked = targetHotelIds.length > 0 ? targetHotelIds.includes(hotel.slug) : slug === hotel.slug;
                      return (
                        <label key={hotel.slug} className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleTargetHotel(hotel.slug)}
                          />
                          <span className="truncate">{hotel.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Drop zone */}
              <div
                onDragOver={e => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                onClick={() => fileRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
                  dragOver
                    ? 'border-indigo-400 bg-indigo-50 scale-[1.02]'
                    : 'border-gray-300 hover:border-indigo-300 hover:bg-gray-50'
                }`}>
                <div className="flex flex-col items-center gap-2">
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
                    dragOver ? 'bg-indigo-100' : 'bg-gray-100'
                  }`}>
                    <Upload className={`w-6 h-6 ${dragOver ? 'text-indigo-600' : 'text-gray-400'}`} />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-gray-700">
                      {dragOver ? 'Thả file vào đây!' : 'Kéo thả hoặc nhấn để chọn file'}
                    </p>
                    <p className="text-xs text-gray-400 mt-1">PDF, DOCX, TXT, MD, JSON • Nhiều file cùng lúc</p>
                  </div>
                </div>
                <input ref={fileRef} type="file" multiple className="hidden"
                  accept=".pdf,.docx,.doc,.txt,.md,.json"
                  onChange={e => e.target.files && uploadFiles(Array.from(e.target.files))} />
              </div>

              {uploading && (
                <div className="flex items-center gap-2 text-indigo-600 text-sm">
                  <Spinner className="w-4 h-4" /> Đang xử lý và phân tích tài liệu...
                </div>
              )}

              {/* Format hints */}
              <Card className="bg-gray-50">
                <CardContent className="py-3 space-y-1.5">
                  <p className="text-xs font-medium text-gray-700">Định dạng được hỗ trợ:</p>
                  {[
                    { ext: 'PDF',  desc: 'Brochure, menu scan, chính sách' },
                    { ext: 'DOCX', desc: 'Tài liệu Word có định dạng' },
                    { ext: 'TXT',  desc: 'Văn bản thuần, FAQ, ghi chú' },
                    { ext: 'MD',   desc: 'Markdown có tiêu đề, danh sách' },
                    { ext: 'JSON', desc: 'Menu cấu trúc, danh sách phòng' },
                  ].map(({ ext, desc }) => (
                    <div key={ext} className="flex items-center gap-2">
                      <span className="text-xs font-mono bg-gray-200 text-gray-700 px-1.5 py-0.5 rounded w-12 text-center">
                        {ext}
                      </span>
                      <span className="text-xs text-gray-500">{desc}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          )}

          {/* ── TEXT ENTRY ── */}
          {tab === 'text' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Ngôn ngữ</Label>
                  <select value={textEntry.lang}
                    onChange={e => setTextEntry(t => ({ ...t, lang: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-gray-300 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                    {LANG_OPTIONS.filter(l => l.value !== 'all').map(o => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Danh mục</Label>
                  <select value={textEntry.category}
                    onChange={e => setTextEntry(t => ({ ...t, category: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-gray-300 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                    {CATEGORY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Tiêu đề / Tên tài liệu *</Label>
                <Input
                  value={textEntry.title}
                  onChange={e => setTextEntry(t => ({ ...t, title: e.target.value }))}
                  placeholder="VD: Chính sách hủy phòng 2024"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Nội dung *</Label>
                <textarea
                  value={textEntry.content}
                  onChange={e => setTextEntry(t => ({ ...t, content: e.target.value }))}
                  rows={10}
                  placeholder={`Nhập nội dung tài liệu vào đây...

Mẹo: Phân tách các đoạn bằng dòng trống để tạo chunks tốt hơn.

Ví dụ:
Giá phòng Standard: 1.200.000 VNĐ/đêm
Bao gồm: WiFi, bữa sáng cho 2 người

Giá phòng Deluxe: 1.800.000 VNĐ/đêm
Bao gồm: WiFi, bữa sáng, view hồ bơi`}
                  className="w-full rounded-xl border border-gray-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none font-mono text-gray-700 placeholder:text-gray-400 placeholder:font-sans"
                />
                <p className="text-xs text-gray-400">
                  {textEntry.content.split(/\n\n+/).filter(c => c.trim().length > 30).length} chunks ước tính
                </p>
              </div>

              <Button onClick={saveText} loading={savingText} className="w-full">
                <Plus className="w-4 h-4" /> Thêm vào cơ sở kiến thức
              </Button>
            </div>
          )}

          {/* ── TEST SEARCH ── */}
          {tab === 'test' && (
            <div className="space-y-4">
              <Card className="bg-blue-50 border-blue-200">
                <CardContent className="py-3 text-xs text-blue-700">
                  <p className="font-medium mb-1">🔍 Test tìm kiếm RAG</p>
                  <p>Nhập câu hỏi như khách sẽ hỏi để xem bot tìm được thông tin gì từ cơ sở kiến thức.</p>
                </CardContent>
              </Card>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Ngôn ngữ test</Label>
                  <select value={testLang} onChange={e => setTestLang(e.target.value)}
                    className="h-9 w-full rounded-lg border border-gray-300 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                    {LANG_OPTIONS.filter(l => l.value !== 'all').map(o => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">API Key</Label>
                  <select value={testApiKey} onChange={e => setTestApiKey(e.target.value)}
                    className="h-9 w-full rounded-lg border border-gray-300 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                    {apiKeys.map(k => <option key={k.id} value={k.key}>{k.label}</option>)}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                {/* Quick test queries */}
                <Label className="text-xs">Gợi ý câu hỏi:</Label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Giá phòng bao nhiêu?',
                    'Check-in lúc mấy giờ?',
                    'Có menu chay không?',
                    'Đặt xe sân bay',
                    'WiFi mật khẩu?',
                  ].map(q => (
                    <button key={q} onClick={() => setTestQuery(q)}
                      className="text-xs px-2.5 py-1.5 bg-gray-100 hover:bg-indigo-100 hover:text-indigo-700 text-gray-600 rounded-lg transition-colors">
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-2">
                <Input
                  value={testQuery}
                  onChange={e => setTestQuery(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && runTest()}
                  placeholder="Nhập câu hỏi test..."
                  className="flex-1"
                />
                <Button onClick={runTest} loading={testing} size="md">
                  <Send className="w-4 h-4" />
                </Button>
              </div>

              {testResult && (
                <div className="space-y-3">
                  {testResult.error ? (
                    <Card className="border-red-200 bg-red-50">
                      <CardContent className="py-3">
                        <p className="text-xs text-red-600">{testResult.error}</p>
                      </CardContent>
                    </Card>
                  ) : (
                    <>
                      {/* Bot response */}
                      <Card className="border-indigo-200">
                        <CardHeader className="py-2.5">
                          <div className="flex items-center justify-between">
                            <CardTitle className="text-xs">Câu trả lời của bot</CardTitle>
                            <div className="flex gap-1.5">
                              {testResult.meta?.usedRag && (
                                <Badge variant="success" className="text-xs">📚 RAG hit</Badge>
                              )}
                              <Badge variant="info" className="text-xs">
                                {testResult.meta?.totalDurationMs}ms
                              </Badge>
                            </div>
                          </div>
                        </CardHeader>
                        <CardContent className="py-2">
                          <p className="text-sm text-gray-800 leading-relaxed">{testResult.text}</p>
                        </CardContent>
                      </Card>

                      {/* RAG chunks detail */}
                      {testResult.meta?.usedRag && (
                        <div>
                          <button
                            onClick={() => setShowRagChunks(v => !v)}
                            className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-700">
                            {showRagChunks ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            {showRagChunks ? 'Ẩn' : 'Xem'} chunks RAG ({testResult.meta?.ragChunks})
                          </button>
                          {showRagChunks && testResult.meta?.ragChunks > 0 && (
                            <p className="text-xs text-gray-400 mt-1 italic">
                              * RAG chunks chi tiết xem trong Scenario Tester
                            </p>
                          )}
                        </div>
                      )}

                      {!testResult.meta?.usedRag && (
                        <Card className="border-amber-200 bg-amber-50">
                          <CardContent className="py-3">
                            <p className="text-xs text-amber-700">
                              ⚠️ Bot không tìm được thông tin từ cơ sở kiến thức cho câu hỏi này.
                              Thử upload thêm tài liệu liên quan hoặc điều chỉnh ngôn ngữ.
                            </p>
                          </CardContent>
                        </Card>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right — Document list */}
       <div className={`${isOpen ? "col-span-3" : "col-span-5"} bg-blue-200 p-4 rounded transition-all`}>
          <button
        onClick={() => setIsOpen(!isOpen)} // Khi click sẽ đảo ngược trạng thái (true <-> false)
        className="mb-4 px-4 py-2 bg-blue-600 text-white rounded shadow hover:bg-blue-700 transition"
      >
        {isOpen ? "Ẩn tạo Rag" : "Hiện tạo Rag"}
      </button>
          <Card className="h-full">
            <CardHeader>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <CardTitle>Tài liệu đã upload ({filteredDocs.length}/{docs.length})</CardTitle>
                  <p className="text-xs text-gray-500 mt-1">Mở rộng tài liệu để đọc chunks trực tiếp trong danh sách.</p>
                </div>
                <button onClick={() => loadDocs()}
                  disabled={docsLoading}
                  className="text-xs text-gray-400 hover:text-gray-600 disabled:opacity-60 flex items-center gap-1">
                  <RefreshCw className={`w-3.5 h-3.5 ${docsLoading ? 'animate-spin' : ''}`} /> Refresh
                </button>
              </div>
              <div className="mt-4 grid grid-cols-5 gap-2">
                <div className="col-span-2 relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <Input
                    value={docSearch}
                    onChange={e => setDocSearch(e.target.value)}
                    placeholder="Tìm theo tên, documentId, hotel..."
                    className="pl-9"
                  />
                </div>
                <select value={docLangFilter} onChange={e => setDocLangFilter(e.target.value)}
                  className="h-9 rounded-lg border border-gray-300 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                  <option value="all">Tất cả ngôn ngữ</option>
                  {LANG_OPTIONS.filter(l => l.value !== 'all').map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                <select value={docCategoryFilter} onChange={e => setDocCategoryFilter(e.target.value)}
                  className="h-9 rounded-lg border border-gray-300 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                  <option value="all">Tất cả danh mục</option>
                  {CATEGORY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                <select value={docOwnerFilter} onChange={e => setDocOwnerFilter(e.target.value)}
                  className="h-9 rounded-lg border border-gray-300 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                  <option value="all">Tất cả trạng thái</option>
                  <option value="active">Đúng hotel</option>
                  <option value="foreign">Khác hotel</option>
                  <option value="unassigned">Chưa gắn hotel</option>
                </select>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {docsLoading ? (
                <div className="flex flex-col items-center justify-center py-16 text-gray-400">
                  <Spinner className="w-8 h-8 mb-3" />
                  <p className="text-sm font-medium">Dang tai danh sach tai lieu...</p>
                </div>
              ) : docs.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-gray-400">
                  <BookOpen className="w-10 h-10 mb-3 opacity-30" />
                  <p className="text-sm font-medium">Chưa có tài liệu nào</p>
                  <p className="text-xs mt-1">Upload file hoặc nhập text để bắt đầu</p>
                </div>
              ) : filteredDocs.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-gray-400">
                  <Search className="w-10 h-10 mb-3 opacity-30" />
                  <p className="text-sm font-medium">Không có tài liệu phù hợp</p>
                  <p className="text-xs mt-1">Thử đổi bộ lọc hoặc từ khóa tìm kiếm</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-50">
                  {visibleDocs.map(doc => (
                    <div key={doc.id} className="px-5 py-3.5 hover:bg-gray-50 transition-colors">
                      <div className="flex items-start gap-4">
                      <button
                        onClick={() => doc.status === 'success' && toggleDocInline(doc)}
                        disabled={doc.status !== 'success'}
                        className="mt-0.5 p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 disabled:opacity-40">
                        {expandedDocId === doc.documentId ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                      {/* File icon */}
                      <span className="text-2xl shrink-0 mt-0.5">{getFileIcon(doc.filename)}</span>

                      {/* Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <p className="text-sm font-medium text-gray-900 truncate max-w-[300px]" title={doc.filename}>
                            {doc.filename}
                          </p>
                          {doc.status === 'uploading' && (
                            <div className="flex items-center gap-1 text-xs text-indigo-600">
                              <Spinner className="w-3 h-3" /> Đang xử lý...
                            </div>
                          )}
                          {doc.status === 'success' && (
                            <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                          )}
                          {doc.status === 'error' && (
                            <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant="info" className="text-xs">
                            {LANG_OPTIONS.find(l => l.value === doc.lang)?.label ?? doc.lang}
                          </Badge>
                          <Badge variant="gray" className="text-xs">
                            {catLabel(doc.category)}
                          </Badge>
                          {doc.status === 'success' && doc.chunks > 0 && (
                            <span className="text-xs text-emerald-600 font-medium">
                              {doc.chunks} chunks
                            </span>
                          )}
                          {slug === 'all' && doc.hotelId && (
                            <Badge variant="gray" className="text-xs">
                              {doc.hotelId}
                            </Badge>
                          )}
                          {doc.status === 'error' && (
                            <span className="text-xs text-red-500 truncate max-w-[200px]">
                              {doc.error}
                            </span>
                          )}
                          {doc.ownerStatus && doc.ownerStatus !== 'active' && (
                            <Badge variant="warning" className="text-xs">
                              {doc.ownerStatus === 'unassigned' ? 'Chưa gắn hotel' : `Sai hotel: ${doc.hotelId}`}
                            </Badge>
                          )}
                          <span className="text-xs text-gray-400">
                            {doc.uploadedAt.toLocaleDateString('vi-VN')} {doc.uploadedAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-gray-400 font-mono truncate" title={doc.documentId}>
                          {doc.documentId}
                        </p>
                      </div>

                      {/* Delete */}
                      {doc.status === 'success' && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button onClick={() => copyDocChunks(doc)}
                            className="p-2 rounded-lg hover:bg-blue-50 text-gray-400 hover:text-blue-600 transition-colors"
                            title="Copy toàn bộ chunks">
                            <Copy className="w-4 h-4" />
                          </button>
                          <button onClick={() => openDoc(doc)}
                            className="p-2 rounded-lg hover:bg-indigo-50 text-gray-400 hover:text-indigo-600 transition-colors"
                            title="Sửa chunks">
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button onClick={() => openCloneDoc(doc)}
                            className="p-2 rounded-lg hover:bg-emerald-50 text-gray-400 hover:text-emerald-600 transition-colors"
                            title="Clone sang khách sạn khác">
                            <Copy className="w-4 h-4" />
                          </button>
                        <button onClick={() => deleteDoc(doc)}
                          className="p-2 rounded-lg hover:bg-red-50 text-gray-400 hover:text-red-500 transition-colors shrink-0"
                          title="Xóa khỏi RAG">
                          <Trash2 className="w-4 h-4" />
                        </button>
                        </div>
                      )}
                      </div>
                      {expandedDocId === doc.documentId && (
                        <div className="mt-3 pl-[56px]">
                          {detailLoadingId === doc.documentId && (
                            <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-3 text-sm text-gray-500">
                              <Spinner className="w-4 h-4" /> Đang tải chunks...
                            </div>
                          )}
                          {docDetails[doc.documentId] && (
                            <div className="space-y-2">
                              {docDetails[doc.documentId].chunks.map(chunk => {
                                const chunkKey = `${doc.documentId}:${chunk.index}`;
                                const chunkExpanded = !!expandedChunks[chunkKey];
                                return (
                                  <div key={chunk.index} className="rounded-lg border border-gray-200 bg-white">
                                    <div className="flex items-center gap-2 px-3 py-2">
                                      <button
                                        onClick={() => toggleChunk(doc.documentId, chunk.index)}
                                        className="p-1 rounded hover:bg-gray-100 text-gray-500">
                                        {chunkExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                      </button>
                                      <span className="text-xs font-mono text-gray-400 shrink-0">#{chunk.index + 1}</span>
                                      <button
                                        onClick={() => toggleChunk(doc.documentId, chunk.index)}
                                        className="flex-1 min-w-0 text-left text-sm font-medium text-gray-800 truncate"
                                        title={getChunkTitle(chunk.content)}>
                                        {getChunkTitle(chunk.content)}
                                      </button>
                                      <button
                                        onClick={() => copyText(chunk.content, 'Đã copy chunk')}
                                        className="p-1.5 rounded-lg hover:bg-blue-50 text-gray-400 hover:text-blue-600"
                                        title="Copy chunk">
                                        <Copy className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                    {chunkExpanded && (
                                      <div className="border-t border-gray-100 px-4 py-3">
                                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700">{chunk.content}</p>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-3 px-5 py-3 bg-gray-50/70">
                    <div className="flex items-center gap-2 text-xs text-gray-500">
                      <span>Hiển thị {(safeDocPage - 1) * docPageSize + 1}-{Math.min(safeDocPage * docPageSize, filteredDocs.length)} / {filteredDocs.length}</span>
                      <select value={docPageSize} onChange={e => { setDocPageSize(Number(e.target.value)); setDocPage(1); }}
                        className="h-8 rounded-lg border border-gray-300 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500">
                        {[5, 10, 20, 50].map(size => <option key={size} value={size}>{size}/trang</option>)}
                      </select>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="outline" onClick={() => setDocPage(page => Math.max(1, page - 1))} disabled={safeDocPage <= 1}>
                        <ChevronUp className="w-3.5 h-3.5 -rotate-90" />
                      </Button>
                      <span className="px-2 text-xs text-gray-600">{safeDocPage}/{docTotalPages}</span>
                      <Button size="sm" variant="outline" onClick={() => setDocPage(page => Math.min(docTotalPages, page + 1))} disabled={safeDocPage >= docTotalPages}>
                        <ChevronUp className="w-3.5 h-3.5 rotate-90" />
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Tips */}
      <div className="mt-6 grid grid-cols-3 gap-4">
        {[
          {
            icon: '📁',
            title: 'Tổ chức tài liệu tốt',
            tips: ['Menu tiếng Việt → lang: vi, category: menu', 'Policy → category: policy', 'FAQ → category: faq'],
          },
          {
            icon: '✍️',
            title: 'Viết nội dung để bot hiểu tốt',
            tips: ['Chia đoạn rõ ràng bằng dòng trống', 'Mỗi đoạn là 1 ý hoàn chỉnh', 'Tránh viết tắt khó hiểu'],
          },
          {
            icon: '🔍',
            title: 'Kiểm tra sau khi upload',
            tips: ['Dùng tab "Test tìm kiếm" để verify', 'Thử câu hỏi thực tế của khách', 'Nếu không ra kết quả → thêm từ khoá'],
          },
        ].map(({ icon, title, tips }) => (
          <Card key={title} className="bg-gray-50">
            <CardContent className="py-4">
              <p className="font-medium text-sm text-gray-900 mb-2">{icon} {title}</p>
              <ul className="space-y-1">
                {tips.map(tip => (
                  <li key={tip} className="text-xs text-gray-600 flex items-start gap-1.5">
                    <span className="text-gray-400 mt-0.5">•</span> {tip}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>

      {cloneDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
          <div className="w-full max-w-lg overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900 truncate">Clone RAG sang khách sạn khác</p>
                <p className="text-xs text-gray-500 truncate">{cloneDoc.filename}</p>
              </div>
              <button
                onClick={() => setCloneDoc(null)}
                className="p-2 rounded-lg hover:bg-gray-100 text-gray-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                Nội dung, ngôn ngữ, category và chunks sẽ được copy sang hotel đích. Hotel nguồn sẽ không bị thay đổi.
              </div>

              <label className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={cloneAllHotels}
                  onChange={e => setCloneAllHotels(e.target.checked)}
                  className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                />
                Áp dụng cho tất cả khách sạn còn lại
              </label>

              {!cloneAllHotels && (
                <div className="max-h-64 overflow-auto rounded-xl border border-gray-200 divide-y divide-gray-100">
                  {getCloneAvailableHotels().length === 0 ? (
                    <div className="px-3 py-4 text-sm text-gray-500">Không còn khách sạn nào để clone.</div>
                  ) : getCloneAvailableHotels().map(hotel => (
                    <label key={hotel.slug} className="flex items-center gap-3 px-3 py-2.5 hover:bg-gray-50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cloneTargetHotelIds.includes(hotel.slug)}
                        onChange={() => toggleCloneTargetHotel(hotel.slug)}
                        className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">{hotel.name}</p>
                        <p className="text-xs text-gray-500 truncate">{hotel.slug}</p>
                      </div>
                    </label>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button size="sm" variant="outline" onClick={() => setCloneDoc(null)} disabled={cloningDoc}>
                  Hủy
                </Button>
                <Button
                  size="sm"
                  onClick={cloneSelectedDoc}
                  loading={cloningDoc}
                  disabled={getCloneAvailableHotels().length === 0}>
                  <Copy className="w-4 h-4" /> Clone
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {docModalOpen && selectedDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
          <div className="w-full max-w-5xl max-h-[90vh] overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900 truncate">{selectedDoc.filename}</p>
                <p className="text-xs text-gray-500 truncate">{selectedDoc.documentId}</p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setDocEditing(v => !v)}>
                  <Edit3 className="w-4 h-4" /> {docEditing ? 'Xem' : 'Sửa'}
                </Button>
                {docEditing && (
                  <Button size="sm" onClick={saveDocEdit} loading={docSaving} disabled={slug === 'all'}>
                    <Save className="w-4 h-4" /> Lưu
                  </Button>
                )}
                <button
                  onClick={() => setDocModalOpen(false)}
                  className="p-2 rounded-lg hover:bg-gray-100 text-gray-500">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="max-h-[calc(90vh-76px)] overflow-y-auto p-5 space-y-4">
              {slug === 'all' && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                  Đang xem toàn bộ RAG. Chọn một khách sạn cụ thể ở dropdown nếu muốn sửa và gắn tài liệu về hotel đó.
                </div>
              )}

              {slug !== 'all' && selectedDoc.hotelId !== slug && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Tài liệu này chưa gắn đúng hotel hiện tại. Khi bấm Lưu, hệ thống sẽ reindex về hotel <b>{slug}</b>.
                </div>
              )}

              {docEditing ? (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Tên tài liệu</Label>
                      <Input
                        value={docForm.filename}
                        onChange={e => setDocForm(f => ({ ...f, filename: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Ngôn ngữ</Label>
                      <select value={docForm.lang}
                        onChange={e => setDocForm(f => ({ ...f, lang: e.target.value }))}
                        className="h-9 w-full rounded-lg border border-gray-300 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                        {LANG_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Danh mục</Label>
                      <select value={docForm.category}
                        onChange={e => setDocForm(f => ({ ...f, category: e.target.value }))}
                        className="h-9 w-full rounded-lg border border-gray-300 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                        {CATEGORY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Chunks</Label>
                    <textarea
                      value={docForm.chunksText}
                      onChange={e => setDocForm(f => ({ ...f, chunksText: e.target.value }))}
                      rows={18}
                      className="w-full rounded-xl border border-gray-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y font-mono text-gray-700"
                    />
                    <p className="text-xs text-gray-400">Phân tách chunk bằng dòng ---CHUNK---</p>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="info">{langLabel(selectedDoc.lang)}</Badge>
                    <Badge variant="gray">{catLabel(selectedDoc.category)}</Badge>
                    <Badge variant="success">{selectedDoc.chunks.length} chunks</Badge>
                    <Badge variant={selectedDoc.hotelId === slug ? 'success' : 'warning'}>
                      {selectedDoc.hotelId === slug ? 'Đang dùng cho hotel này' : `hotel_id: ${selectedDoc.hotelId ?? 'trống'}`}
                    </Badge>
                  </div>

                  <div className="space-y-3">
                    {selectedDoc.chunks.map(chunk => (
                      <div key={chunk.index} className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                        <div className="mb-2 text-xs font-medium text-gray-500">Chunk #{chunk.index + 1}</div>
                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-800">{chunk.content}</p>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
