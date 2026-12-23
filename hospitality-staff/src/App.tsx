import { useEffect, useMemo, useRef, useState } from 'react';
import { ShieldCheck, BookOpen, MessageCircle, RefreshCw, Send, UserCog, UserRound, Armchair } from 'lucide-react';
import {
  authApi,
  hotelApi,
  internalRagApi,
  notificationApi,
  staffApi,
  type Actor,
  type AppNotification,
  type ConversationMessage,
  type HandoffSession,
  type Hotel,
  type InboxItem,
  type InternalRagQueryResponse,
  type LostFoundStorageLocation,
  type MiniAppCatalog,
  type RestaurantTableBoardRow,
  type StatusCatalogItem,
  type StaffAvailability,
  type StaffAvailabilityStatus,
  type TransportPartner,
  type UserProfile
} from './api/client';
import { Card, Button, Label, Select } from '@hospitality/ui';

// Modular Redesigned Components
import { LoginScreen } from './components/LoginScreen';
import { Metric } from './components/Metric';
import { ViewButton } from './components/ViewButton';
import { NotificationPill } from './components/NotificationPill';
import { ProfileModal } from './components/ProfileModal';
import { InternalKnowledgeCard } from './components/InternalKnowledgeCard';
import { AvailabilityCard } from './components/AvailabilityCard';
import { OffworkApprovalCard } from './components/OffworkApprovalCard';
import { InboxCard, type StatusCatalogMap, type TransportDispatchDraft } from './components/InboxCard';
import { MediaPreviewModal } from './components/MediaPreviewModal';
import { QuickReportPanel } from './components/QuickReportPanel';
import { LaundryInspectionPanel } from './components/LaundryInspectionPanel';
import { TableBoardCard } from './components/TableBoardCard';
import { BillPaymentModal } from './components/BillPaymentModal';

// Constants & Shared Utils
import { TEXT } from './lib/constants';

type WorkView = 'all' | 'mine' | 'unassigned' | 'warning' | 'overdue';
type StaffScreen = 'work' | 'wiki' | 'chat' | 'tables';
type ConversationListMode = 'handoff' | 'all';
type ConversationBotMode = 'ai_full' | 'human_full' | 'hybrid_forms_auto' | 'ai_suggest_human_approve' | 'inherit';

function App() {
  const [token, setToken] = useState(() => localStorage.getItem('staff_token') ?? '');
  const [actor, setActor] = useState<Actor | null>(null);
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [department, setDepartment] = useState('all');
  const [statusGroup, setStatusGroup] = useState('active');
  const [workView, setWorkView] = useState<WorkView>('all');
  const [screen, setScreen] = useState<StaffScreen>('work');
  const [showProfile, setShowProfile] = useState(false);
  const [items, setItems] = useState<InboxItem[]>([]);
  const [miniApps, setMiniApps] = useState<MiniAppCatalog[]>([]);
  const [transportPartners, setTransportPartners] = useState<TransportPartner[]>([]);
  const [lostFoundStorageLocations, setLostFoundStorageLocations] = useState<LostFoundStorageLocation[]>([]);
  const [availability, setAvailability] = useState<StaffAvailability | null>(null);
  const [offworkApprovals, setOffworkApprovals] = useState<StaffAvailability[]>([]);
  const [availabilityForm, setAvailabilityForm] = useState({ defaultOnTime: '', defaultOffTime: '', reason: '' });
  const [allowedDepartments, setAllowedDepartments] = useState<string[]>(['all']);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [handoffSessions, setHandoffSessions] = useState<HandoffSession[]>([]);
  const [conversationListMode, setConversationListMode] = useState<ConversationListMode>('handoff');
  const [selectedChatSession, setSelectedChatSession] = useState('');
  const [conversationMessages, setConversationMessages] = useState<ConversationMessage[]>([]);
  const [conversationReply, setConversationReply] = useState('');
  const [conversationLoading, setConversationLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [updatingId, setUpdatingId] = useState('');
  const [tableBoard, setTableBoard] = useState<RestaurantTableBoardRow[]>([]);
  const [tableBoardLoading, setTableBoardLoading] = useState(false);
  const [openingTableId, setOpeningTableId] = useState('');
  const [billTable, setBillTable] = useState<RestaurantTableBoardRow | null>(null);
  const [assigningId, setAssigningId] = useState('');
  const [focusedSourceId, setFocusedSourceId] = useState('');
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({});
  const [statusDraft, setStatusDraft] = useState<Record<string, string>>({});
  const [transportDispatchDraft, setTransportDispatchDraft] = useState<Record<string, TransportDispatchDraft>>({});
  const [maintenanceStageDraft, setMaintenanceStageDraft] = useState<Record<string, string>>({});
  const [maintenanceMaterialDraft, setMaintenanceMaterialDraft] = useState<Record<string, { name: string; quantity: string; cost: string; laborCost: string; approvalStatus: string }>>({});
  const [maintenanceAttachmentDraft, setMaintenanceAttachmentDraft] = useState<Record<string, Array<Record<string, any>>>>({});
  const [maintenanceUploadingId, setMaintenanceUploadingId] = useState('');
  const [lostFoundAttachmentDraft, setLostFoundAttachmentDraft] = useState<Record<string, Array<Record<string, any>>>>({});
  const [lostFoundStorageDraft, setLostFoundStorageDraft] = useState<Record<string, { storageLocationId: string; storageSlot: string }>>({});
  const [lostFoundUploadingId, setLostFoundUploadingId] = useState('');
  const [maintenanceDetailById, setMaintenanceDetailById] = useState<Record<string, Record<string, any>>>({});
  const [expandedMaintenanceTimelineId, setExpandedMaintenanceTimelineId] = useState('');
  const [expandedWorkIds, setExpandedWorkIds] = useState<Record<string, boolean>>({});
  const [mediaPreview, setMediaPreview] = useState<{ items: Array<Record<string, any>>; index: number } | null>(null);
  const [maintenanceStatusCatalog, setMaintenanceStatusCatalog] = useState<StatusCatalogMap>({});
  const [transportStatusCatalog, setTransportStatusCatalog] = useState<StatusCatalogMap>({});
  const [lostFoundStatusCatalog, setLostFoundStatusCatalog] = useState<StatusCatalogMap>({});
  const [internalQuery, setInternalQuery] = useState('');
  const [internalResult, setInternalResult] = useState<InternalRagQueryResponse | null>(null);
  const [internalLoading, setInternalLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileForm, setProfileForm] = useState({
    displayName: '',
    email: '',
    phone: '',
    avatarUrl: '',
    telegramChatId: '',
    telegramUsername: '',
    zaloUserId: '',
    zaloPhone: '',
    facebookId: '',
    facebookMessengerId: '',
    facebookProfileUrl: '',
    preferredNotifyChannel: '',
    notificationEnabled: true,
  });
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '' });
  const [profileLoading, setProfileLoading] = useState(false);
  const notifiedIdsRef = useRef<Set<string>>(new Set());
  const canReadInternalKnowledge = Boolean(actor?.permissions?.includes('internal_knowledge:read') || actor?.permissions?.includes('platform:manage'));
  const canApproveOffwork = Boolean(actor?.permissions?.includes('staff_handover:approve') || actor?.permissions?.includes('platform:manage'));
  const canAssistConversation = Boolean(actor?.permissions?.includes('conversation:assist') || actor?.permissions?.includes('platform:manage'));
  const canSeeTables = Boolean(actor?.permissions?.includes('miniapp:food_order:read') || actor?.permissions?.includes('platform:manage'));
  const canCollectPayment = Boolean(actor?.permissions?.includes('miniapp:food_order:payment:update') || actor?.permissions?.includes('platform:manage'));
  const canOpenTables = Boolean(actor?.permissions?.includes('miniapp:food_order:status:update') || actor?.permissions?.includes('platform:manage'));

  useEffect(() => {
    if (!token) return;
    boot();
  }, [token]);

  useEffect(() => {
    if (!hotelSlug) return;
    setTransportDispatchDraft({});
    loadMiniApps();
    loadMaintenanceStatusCatalog();
    loadTransportStatusCatalog();
    loadLostFoundStatusCatalog();
    loadTransportPartners();
    loadLostFoundStorageLocations();
  }, [hotelSlug]);

  useEffect(() => {
    if (!hotelSlug) return;
    loadInbox();
    loadAvailability();
    loadOffworkApprovals();
    loadNotifications();
    const timer = window.setInterval(() => {
      loadInbox(false);
      loadAvailability(false);
      loadOffworkApprovals(false);
      loadNotifications();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [hotelSlug, department, statusGroup, canApproveOffwork]);

  useEffect(() => {
    if (screen === 'chat' && !canAssistConversation) setScreen('work');
    if (screen === 'tables' && !canSeeTables) setScreen('work');
  }, [screen, canAssistConversation, canSeeTables]);

  useEffect(() => {
    if (!hotelSlug || screen !== 'tables' || !canSeeTables) return;
    loadTableBoard();
    const timer = window.setInterval(() => loadTableBoard(), 30000);
    return () => window.clearInterval(timer);
  }, [hotelSlug, screen, canSeeTables]);

  useEffect(() => {
    if (!hotelSlug || screen !== 'chat') return;
    if (!canAssistConversation) return;
    loadConversationSessions();
    if (selectedChatSession) loadConversationMessages(selectedChatSession, false);
    const unsubscribe = staffApi.streamConversations({ hotelSlug }, row => {
      if (!row?.id) return;
      loadConversationSessions(false);
      if (selectedChatSession && row.sessionId === selectedChatSession) {
        loadConversationMessages(selectedChatSession, false);
      }
    });
    return () => unsubscribe();
  }, [hotelSlug, screen, selectedChatSession, conversationListMode, canAssistConversation]);

  async function boot() {
    setLoading(true);
    setError('');
    try {
      const [meRes, profileRes] = await Promise.all([
        authApi.me(),
        authApi.profile().catch(() => null),
      ]);
      setActor(meRes.data);
      if (profileRes?.data) setProfile(profileRes.data);
      const hotelRes = await hotelApi.list().catch(() => ({ data: [] as Hotel[] }));
      const rows = Array.isArray(hotelRes.data) ? hotelRes.data : [];
      const fallbackHotels = (meRes.data.hotelIds ?? []).map(slug => ({ slug, name: slug }));
      const nextHotels = rows.length ? rows : fallbackHotels;
      setHotels(nextHotels);
      setHotelSlug(current => current || nextHotels[0]?.slug || '');
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.loadProfileError);
      logout();
    } finally {
      setLoading(false);
    }
  }

  async function loadInbox(showLoading = true) {
    if (!hotelSlug) return;
    if (showLoading) setLoading(true);
    setError('');
    try {
      const res = await staffApi.inbox({ hotelSlug, department, statusGroup, limit: 80 });
      const rows = res.data.items ?? [];
      setItems(rows);
      setAllowedDepartments(res.data.filters.allowedDepartments?.length ? res.data.filters.allowedDepartments : ['all']);
      setStatusDraft(Object.fromEntries(rows.map(item => [item.id, item.status])));
      setTransportDispatchDraft(prev => ({
        ...Object.fromEntries(rows
          .filter(item => item.type === 'transport_request')
          .map(item => [item.id, transportDraftFromRaw(item.raw ?? {})])),
        ...prev,
      }));
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.loadInboxError);
    } finally {
      if (showLoading) setLoading(false);
    }
  }

  async function loadMiniApps() {
    if (!hotelSlug) return;
    const cacheKey = `staff_mini_app_catalogs:${hotelSlug}`;
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) setMiniApps(JSON.parse(cached).items ?? []);
    } catch {}
    try {
      const res = await staffApi.miniApps({ hotelSlug });
      const rows = res.data.items ?? [];
      setMiniApps(rows);
      localStorage.setItem(cacheKey, JSON.stringify({ items: rows }));
    } catch {
      setMiniApps(prev => prev.length ? prev : fallbackMiniApps());
    }
  }

  async function loadTransportPartners() {
    if (!hotelSlug) return;
    try {
      const res = await staffApi.transportPartners({ hotelSlug });
      setTransportPartners(res.data.partners ?? []);
    } catch {
      setTransportPartners([]);
    }
  }

  async function loadLostFoundStorageLocations() {
    if (!hotelSlug) return;
    try {
      const res = await staffApi.lostFoundStorageLocations({ hotelSlug });
      setLostFoundStorageLocations(res.data ?? []);
    } catch {
      setLostFoundStorageLocations([]);
    }
  }

  async function loadMaintenanceStatusCatalog() {
    const cacheKey = `staff_status_catalog:${hotelSlug}:maintenance_ticket`;
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        setMaintenanceStatusCatalog(statusCatalogMap(parsed.items ?? []));
      }
    } catch {}
    try {
      const res = await staffApi.statusCatalogs({ hotelSlug, domain: 'maintenance_ticket' });
      const rows = res.data.items ?? [];
      setMaintenanceStatusCatalog(statusCatalogMap(rows));
      localStorage.setItem(cacheKey, JSON.stringify({
        updatedAt: res.data.updatedAt ?? null,
        items: rows,
      }));
    } catch {}
  }

  async function loadTransportStatusCatalog() {
    const cacheKey = `staff_status_catalog:${hotelSlug}:transport_request`;
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        setTransportStatusCatalog(statusCatalogMap(parsed.items ?? []));
      }
    } catch {}
    try {
      const res = await staffApi.statusCatalogs({ hotelSlug, domain: 'transport_request' });
      const rows = res.data.items ?? [];
      setTransportStatusCatalog(statusCatalogMap(rows));
      localStorage.setItem(cacheKey, JSON.stringify({
        updatedAt: res.data.updatedAt ?? null,
        items: rows,
      }));
    } catch {}
  }

  async function loadLostFoundStatusCatalog() {
    const cacheKey = `staff_status_catalog:${hotelSlug}:lost_found_case`;
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        setLostFoundStatusCatalog(statusCatalogMap(parsed.items ?? []));
      }
    } catch {}
    try {
      const res = await staffApi.statusCatalogs({ hotelSlug, domain: 'lost_found_case' });
      const rows = res.data.items ?? [];
      setLostFoundStatusCatalog(statusCatalogMap(rows));
      localStorage.setItem(cacheKey, JSON.stringify({
        updatedAt: res.data.updatedAt ?? null,
        items: rows,
      }));
    } catch {}
  }

  async function loadNotifications() {
    if (!hotelSlug) return;
    try {
      const [countRes, listRes] = await Promise.all([
        notificationApi.unreadCount(hotelSlug),
        notificationApi.list({ hotelId: hotelSlug, status: 'unread', limit: 5 }),
      ]);
      setUnreadCount(countRes.data.count ?? 0);
      const rows = listRes.data.items ?? [];
      notifyNewRows(rows);
      setNotifications(rows);
    } catch {
      setUnreadCount(0);
      setNotifications([]);
    }
  }

  async function loadConversationSessions(showLoading = true) {
    if (!hotelSlug) return;
    if (showLoading) setConversationLoading(true);
    try {
      const res = conversationListMode === 'all'
        ? await staffApi.allConversations({ hotelSlug, limit: 40 })
        : await staffApi.handoffConversations({ hotelSlug, limit: 30 });
      const rows = res.data.items ?? [];
      setHandoffSessions(rows);
      setSelectedChatSession(current => rows.some(item => item.sessionId === current) ? current : rows[0]?.sessionId || '');
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? 'Không tải được danh sách chat khách.');
    } finally {
      if (showLoading) setConversationLoading(false);
    }
  }

  async function loadConversationMessages(sessionId: string, showLoading = true) {
    if (!hotelSlug || !sessionId) return;
    if (showLoading) setConversationLoading(true);
    try {
      const res = await staffApi.conversationMessages(sessionId, { hotelSlug, limit: 120 });
      setConversationMessages((res.data.items ?? []).slice().reverse());
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? 'Không tải được hội thoại khách.');
    } finally {
      if (showLoading) setConversationLoading(false);
    }
  }

  async function sendGuestConversationReply() {
    const text = conversationReply.trim();
    if (!selectedChatSession || !text) return;
    setConversationLoading(true);
    setError('');
    try {
      await staffApi.sendConversationMessage(selectedChatSession, { hotelSlug, text });
      setConversationReply('');
      await Promise.all([
        loadConversationMessages(selectedChatSession, false),
        loadConversationSessions(false),
      ]);
      setNotice('Đã gửi tin nhắn cho khách.');
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? 'Không gửi được tin nhắn cho khách.');
    } finally {
      setConversationLoading(false);
    }
  }

  async function decideAiDraft(message: ConversationMessage, decision: 'approved' | 'edited' | 'rejected') {
    if (!selectedChatSession) return;
    let text = message.botText || '';
    if (decision === 'edited') {
      const edited = window.prompt('Sửa nội dung trước khi gửi cho khách', text);
      if (edited === null) return;
      text = edited.trim();
      if (!text) return;
    }
    setConversationLoading(true);
    setError('');
    try {
      await staffApi.decideAiDraft(selectedChatSession, message.id, {
        hotelSlug,
        decision,
        text: decision === 'rejected' ? undefined : text,
        lang: message.lang,
      });
      await Promise.all([
        loadConversationMessages(selectedChatSession, false),
        loadConversationSessions(false),
      ]);
      setNotice(decision === 'rejected' ? 'Đã bỏ qua draft AI.' : 'Đã gửi draft AI cho khách.');
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? 'Không xử lý được draft AI.');
    } finally {
      setConversationLoading(false);
    }
  }

  async function updateSelectedConversationBotMode(mode: ConversationBotMode) {
    if (!selectedChatSession) return;
    setConversationLoading(true);
    setError('');
    try {
      await staffApi.updateConversationBotMode(selectedChatSession, { hotelSlug, mode });
      await Promise.all([
        loadConversationMessages(selectedChatSession, false),
        loadConversationSessions(false),
      ]);
      setNotice(mode === 'inherit' ? 'Đã đưa hội thoại về chế độ mặc định.' : 'Đã đổi chế độ trả lời cho hội thoại này.');
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? 'Không đổi được chế độ hội thoại.');
    } finally {
      setConversationLoading(false);
    }
  }

  async function loadAvailability(showError = true) {
    if (!hotelSlug) return;
    try {
      const res = await staffApi.availability({ hotelSlug, department });
      setAvailability(res.data);
      setAvailabilityForm(prev => ({
        ...prev,
        defaultOnTime: res.data.effective?.onTime ?? '',
        defaultOffTime: res.data.effective?.offTime ?? '',
      }));
    } catch (err: any) {
      if (showError) setError(err.response?.data?.message ?? err.message ?? TEXT.availabilityError);
    }
  }

  async function loadOffworkApprovals(showError = false) {
    if (!hotelSlug || !canApproveOffwork) {
      setOffworkApprovals([]);
      return;
    }
    try {
      const res = await staffApi.listOffworkApprovals(hotelSlug, department !== 'all' ? department : undefined);
      const rows = Array.isArray(res.data) ? res.data : [];
      setOffworkApprovals(rows.filter(item => item.pendingOverride?.statusOverride === 'offwork'));
    } catch (err: any) {
      setOffworkApprovals([]);
      if (showError) setError(err.response?.data?.message ?? err.message ?? TEXT.availabilityError);
    }
  }

  async function setAvailabilityStatus(status: StaffAvailabilityStatus) {
    setError('');
    setNotice('');
    if (status === 'offwork' && !availabilityForm.reason.trim()) {
      setError(TEXT.offworkReasonRequired);
      return;
    }
    try {
      const res = await staffApi.updateAvailabilityStatus({
        hotelSlug,
        department,
        status,
        reason: availabilityForm.reason || undefined,
      });
      setAvailability(res.data);
      setNotice(res.data.pendingOverride?.approvalStatus === 'pending' ? TEXT.offworkApprovalPending : TEXT.availabilitySaved);
      setAvailabilityForm(prev => ({ ...prev, reason: '' }));
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.availabilityError);
    }
  }

  async function cancelOffworkRequest() {
    const requestId = availability?.pendingOverride?.id;
    if (!requestId) return;
    setError('');
    setNotice('');
    try {
      const res = await staffApi.cancelOffworkRequest(String(requestId), {
        hotelSlug,
        department,
        reason: availabilityForm.reason || undefined,
      });
      setAvailability(res.data);
      setNotice(TEXT.offworkCancelled);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.availabilityError);
    }
  }

  async function decideOffworkRequest(item: StaffAvailability, decision: 'approved' | 'rejected') {
    const requestId = item.pendingOverride?.id;
    if (!hotelSlug || !item.userId || !requestId) return;
    const managerNote = window.prompt(decision === 'approved' ? 'Ghi chú duyệt Offwork (nếu có)' : 'Lý do từ chối Offwork') || undefined;
    if (decision === 'rejected' && !managerNote) return;
    setError('');
    setNotice('');
    try {
      await staffApi.decideOffworkRequest(hotelSlug, item.userId, String(requestId), {
        department: String(item.pendingOverride?.departmentKey || item.departmentKey || 'all'),
        decision,
        managerNote,
      });
      setNotice(decision === 'approved' ? 'Đã duyệt Offwork.' : 'Đã từ chối Offwork.');
      await Promise.all([loadOffworkApprovals(false), loadAvailability(false), loadNotifications()]);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.availabilityError);
    }
  }

  async function saveAvailabilitySchedule() {
    setError('');
    setNotice('');
    try {
      const res = await staffApi.updateAvailabilitySettings({
        hotelSlug,
        department,
        defaultOnTime: availabilityForm.defaultOnTime || undefined,
        defaultOffTime: availabilityForm.defaultOffTime || undefined,
        timezone: 'Asia/Ho_Chi_Minh',
        offSoonMinutes: 30,
        autoStatusEnabled: true,
      });
      setAvailability(res.data);
      setNotice(TEXT.scheduleSaved);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.availabilityError);
    }
  }

  function notifyNewRows(rows: AppNotification[]) {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const knownIds = notifiedIdsRef.current;
    const newRows = rows.filter(item => !knownIds.has(item.id));
    rows.forEach(item => knownIds.add(item.id));
    const firstNew = newRows[0];
    if (!firstNew || window.Notification.permission !== 'granted') return;
    new window.Notification(firstNew.title, { body: firstNew.body });
  }

  async function requestBrowserNotification() {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    await window.Notification.requestPermission();
  }

  async function loadTableBoard() {
    if (!hotelSlug) return;
    setTableBoardLoading(true);
    try {
      const { data } = await staffApi.restaurantTables({ hotelSlug });
      setTableBoard(data.tables ?? []);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? 'Không tải được danh sách bàn.');
    } finally {
      setTableBoardLoading(false);
    }
  }

  async function openTable(table: RestaurantTableBoardRow) {
    setOpeningTableId(table.id);
    setError('');
    try {
      await staffApi.openRestaurantTable(table.id, { hotelSlug });
      setNotice(`Đã mở ${table.label || table.tableCode}. Order của khách sẽ vào thẳng bếp.`);
      await loadTableBoard();
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? 'Không mở được bàn.');
    } finally {
      setOpeningTableId('');
    }
  }

  async function closeTable(table: RestaurantTableBoardRow) {
    if (!table.session) return;
    if (!window.confirm(`Đóng ${table.label || table.tableCode}? Bill ${table.session.sessionCode} sẽ hoàn tất, order chưa xác nhận còn lại bị huỷ.`)) return;
    setOpeningTableId(table.id);
    setError('');
    try {
      await staffApi.closeDiningSession(table.session.id, { hotelSlug });
      setNotice(`Đã đóng ${table.label || table.tableCode}.`);
      await loadTableBoard();
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? 'Không đóng được bàn.');
    } finally {
      setOpeningTableId('');
    }
  }

  /** Order đầu tiên của bàn chưa mở ở trạng thái `draft`: staff xác nhận khách đang ngồi thật thì chuyển vào bếp. */
  async function confirmFoodOrder(item: InboxItem) {
    setUpdatingId(item.id);
    setError('');
    try {
      await staffApi.updateFoodOrderStatus(item.sourceId, { hotelSlug, status: 'submitted', note: `Xác nhận order tại bàn: ${actorName(actor)}` });
      setNotice('Đã xác nhận order, bàn được mở và order chuyển vào bếp.');
      await loadInbox(false);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.updateError);
    } finally {
      setUpdatingId('');
    }
  }

  async function updateStatus(item: InboxItem) {
    const draftStatus = statusDraft[item.id] || item.status;
    const nextStatus = item.type === 'maintenance_ticket'
      ? normalizeMaintenanceNextStatus(item.status, draftStatus, maintenanceStatusCatalog)
      : item.type === 'transport_request'
        ? normalizeTransportNextStatus(item.status, draftStatus, transportStatusCatalog)
        : draftStatus;
    const note = noteDraft[item.id]?.trim();
    setUpdatingId(item.id);
    setError('');
    try {
      if (item.type === 'service_submission') {
        await staffApi.updateServiceStatus(item.sourceId, { hotelSlug, status: nextStatus, note: note || undefined });
      } else if (item.type === 'food_order') {
        await staffApi.updateFoodOrderStatus(item.sourceId, { hotelSlug, status: nextStatus, note: note || undefined });
      } else if (item.type === 'laundry_order') {
        await staffApi.updateLaundryOrderStatus(item.sourceId, { hotelSlug, status: nextStatus, note: note || undefined });
      } else if (item.type === 'transport_request') {
        await staffApi.updateTransportRequestStatus(item.sourceId, { hotelSlug, status: nextStatus, note: note || undefined });
      } else if (item.type === 'lost_found_case') {
        const attachments = lostFoundAttachmentDraft[item.id] ?? [];
        await staffApi.updateLostFoundCaseStatus(item.sourceId, { hotelSlug, status: nextStatus, note: note || undefined, attachments: attachments.length ? attachments : undefined });
        setLostFoundAttachmentDraft(prev => ({ ...prev, [item.id]: [] }));
      } else {
        await staffApi.updateMaintenanceTicketStatus(item.sourceId, { hotelSlug, status: nextStatus, note: note || undefined });
      }
      setNoteDraft(prev => ({ ...prev, [item.id]: '' }));
      await loadInbox(false);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.updateError);
    } finally {
      setUpdatingId('');
    }
  }

  async function saveTransportDispatch(item: InboxItem) {
    if (item.type !== 'transport_request') return;
    const draft = transportDispatchDraft[item.id] ?? transportDraftFromRaw(item.raw ?? {});
    setUpdatingId(item.id);
    setError('');
    try {
      await staffApi.updateTransportRequest(item.sourceId, {
        hotelSlug,
        partnerId: draft.partnerId || undefined,
        driverName: draft.driverName.trim() || undefined,
        driverPhone: draft.driverPhone.trim() || undefined,
        vehiclePlate: draft.vehiclePlate.trim() || undefined,
        partnerPrice: draft.partnerPrice.trim() || undefined,
        guestPrice: draft.guestPrice.trim() || undefined,
        internalNote: draft.internalNote.trim() || undefined,
      });
      setNotice('Đã lưu điều phối đặt xe.');
      await loadInbox(false);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.updateError);
    } finally {
      setUpdatingId('');
    }
  }

  async function addMaintenanceWorkLog(item: InboxItem) {
    if (item.type !== 'maintenance_ticket') return;
    const note = noteDraft[item.id]?.trim();
    const draft = maintenanceMaterialDraft[item.id] ?? emptyMaintenanceDraft();
    const materialName = draft.name.trim();
    const materialQuantity = Number(draft.quantity || 0);
    const materialCost = Number(draft.cost || 0);
    const laborCost = Number(draft.laborCost || 0);
    const attachments = maintenanceAttachmentDraft[item.id] ?? [];
    const normalizedNextStatus = normalizeMaintenanceNextStatus(item.status, statusDraft[item.id] || item.status, maintenanceStatusCatalog);
    const hasStatusChange = normalizedNextStatus !== item.status;
    if (!note && !materialName && laborCost <= 0 && !draft.approvalStatus && !hasStatusChange && !attachments.length) return;
    setUpdatingId(item.id);
    setError('');
    try {
      const res = await staffApi.addMaintenanceWorkLog(item.sourceId, {
        hotelSlug,
        stage: maintenanceStageDraft[item.id] || 'general',
        note: note || undefined,
        attachments: attachments.length ? attachments : undefined,
        materials: materialName ? [{
          name: materialName,
          quantity: Number.isFinite(materialQuantity) && materialQuantity > 0 ? materialQuantity : 1,
          unitCost: Number.isFinite(materialCost) ? materialCost : 0,
          totalCost: Number.isFinite(materialCost) ? materialCost * (Number.isFinite(materialQuantity) && materialQuantity > 0 ? materialQuantity : 1) : 0,
        }] : undefined,
        laborItems: laborCost > 0 ? [{ name: 'Công sửa chữa', cost: laborCost }] : undefined,
        cost: {
          materialCost: materialName && Number.isFinite(materialCost) ? materialCost * (Number.isFinite(materialQuantity) && materialQuantity > 0 ? materialQuantity : 1) : undefined,
          laborCost: laborCost > 0 ? laborCost : undefined,
        },
        approval: draft.approvalStatus ? { status: draft.approvalStatus } : undefined,
        nextStatus: hasStatusChange ? normalizedNextStatus : undefined,
      });
      setNoteDraft(prev => ({ ...prev, [item.id]: '' }));
      setMaintenanceMaterialDraft(prev => ({ ...prev, [item.id]: emptyMaintenanceDraft() }));
      setMaintenanceAttachmentDraft(prev => ({ ...prev, [item.id]: [] }));
      if (res.data?.ticket) setMaintenanceDetailById(prev => ({ ...prev, [item.sourceId]: res.data.ticket }));
      await loadInbox(false);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.updateError);
    } finally {
      setUpdatingId('');
    }
  }

  async function uploadMaintenanceAttachments(item: InboxItem, files: FileList | null) {
    if (item.type !== 'maintenance_ticket' || !files?.length) return;
    setMaintenanceUploadingId(item.id);
    setError('');
    try {
      const rows: Array<Record<string, any>> = [];
      for (const file of Array.from(files)) {
        const resourceType = file.type.startsWith('video/') ? 'video' : 'image';
        const res = await staffApi.uploadMaintenanceMedia(file, { hotelSlug, resourceType });
        rows.push(res.data);
      }
      setMaintenanceAttachmentDraft(prev => ({
        ...prev,
        [item.id]: [...(prev[item.id] ?? []), ...rows],
      }));
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? 'Không tải được ảnh/chứng từ.');
    } finally {
      setMaintenanceUploadingId('');
    }
  }

  async function uploadLostFoundAttachments(item: InboxItem, files: FileList | null) {
    if (!files?.length) return;
    setLostFoundUploadingId(item.id);
    setError('');
    try {
      const uploaded: Array<Record<string, any>> = [];
      for (const file of Array.from(files)) {
        const resourceType = file.type.startsWith('video/') ? 'video' : 'image';
        const res = await staffApi.uploadLostFoundMedia(file, { hotelSlug, resourceType });
        uploaded.push(res.data);
      }
      setLostFoundAttachmentDraft(prev => ({ ...prev, [item.id]: [...(prev[item.id] ?? []), ...uploaded] }));
      setNotice('Đã upload ảnh Lost & Found, bấm Cập nhật để lưu vào timeline.');
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? 'Không upload được ảnh Lost & Found');
    } finally {
      setLostFoundUploadingId('');
    }
  }

  async function storeLostFoundCase(item: InboxItem) {
    if (item.type !== 'lost_found_case') return;
    const draft = lostFoundStorageDraft[item.id];
    if (!draft?.storageLocationId) {
      setError('Vui lòng chọn kho lưu trữ.');
      return;
    }
    const attachments = lostFoundAttachmentDraft[item.id] ?? [];
    setUpdatingId(item.id);
    setError('');
    try {
      await staffApi.storeLostFoundCase(item.sourceId, {
        hotelSlug,
        storageLocationId: draft.storageLocationId,
        storageSlot: draft.storageSlot.trim() || undefined,
        note: noteDraft[item.id]?.trim() || undefined,
        attachments: attachments.length ? attachments : undefined,
      });
      setLostFoundAttachmentDraft(prev => ({ ...prev, [item.id]: [] }));
      setLostFoundStorageDraft(prev => ({ ...prev, [item.id]: { storageLocationId: '', storageSlot: '' } }));
      setNoteDraft(prev => ({ ...prev, [item.id]: '' }));
      await loadInbox(false);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? 'Không lưu kho được đồ vật.');
    } finally {
      setUpdatingId('');
    }
  }

  async function releaseLostFoundCase(item: InboxItem) {
    if (item.type !== 'lost_found_case') return;
    const attachments = lostFoundAttachmentDraft[item.id] ?? [];
    setUpdatingId(item.id);
    setError('');
    try {
      await staffApi.releaseLostFoundCase(item.sourceId, {
        hotelSlug,
        note: noteDraft[item.id]?.trim() || undefined,
        attachments: attachments.length ? attachments : undefined,
      });
      setLostFoundAttachmentDraft(prev => ({ ...prev, [item.id]: [] }));
      setNoteDraft(prev => ({ ...prev, [item.id]: '' }));
      await loadInbox(false);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? 'Không xuất kho được đồ vật.');
    } finally {
      setUpdatingId('');
    }
  }

  async function toggleMaintenanceTimeline(item: InboxItem) {
    if (item.type !== 'maintenance_ticket') return;
    if (expandedMaintenanceTimelineId === item.id) {
      setExpandedMaintenanceTimelineId('');
      return;
    }
    setExpandedMaintenanceTimelineId(item.id);
    if (maintenanceDetailById[item.sourceId]) return;
    try {
      const res = await staffApi.getMaintenanceTicket(item.sourceId, { hotelSlug });
      setMaintenanceDetailById(prev => ({ ...prev, [item.sourceId]: res.data }));
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.loadInboxError);
    }
  }

  async function takeWork(item: InboxItem) {
    setAssigningId(item.id);
    setError('');
    try {
      if (item.type === 'service_submission') {
        await staffApi.assignService(item.sourceId, {
          hotelSlug,
          assignedUserId: actor?.userId,
          assignedUserName: actorName(actor),
          note: TEXT.takeWork,
        });
      } else if (item.type === 'food_order') {
        await staffApi.updateFoodOrderStatus(item.sourceId, { hotelSlug, status: 'accepted', note: `${TEXT.takeWork}: ${actorName(actor)}` });
      } else if (item.type === 'laundry_order') {
        await staffApi.updateLaundryOrderStatus(item.sourceId, { hotelSlug, status: 'accepted', note: `${TEXT.takeWork}: ${actorName(actor)}` });
      } else if (item.type === 'transport_request') {
        await staffApi.updateTransportRequestStatus(item.sourceId, { hotelSlug, status: 'accepted', note: `${TEXT.takeWork}: ${actorName(actor)}` });
      } else if (item.type === 'lost_found_case') {
        await staffApi.updateLostFoundCaseStatus(item.sourceId, { hotelSlug, status: 'searching', note: `${TEXT.takeWork}: ${actorName(actor)}` });
      } else {
        await staffApi.updateMaintenanceTicketStatus(item.sourceId, { hotelSlug, status: 'accepted', note: `${TEXT.takeWork}: ${actorName(actor)}` });
      }
      await loadInbox(false);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.assignError);
    } finally {
      setAssigningId('');
    }
  }

  async function handoverWork(item: InboxItem, target: 'next_shift' | 'general_pool') {
    if (item.type !== 'service_submission') return;
    setAssigningId(item.id);
    setError('');
    try {
      await staffApi.handoverService(item.sourceId, {
        hotelSlug,
        target,
        note: noteDraft[item.id]?.trim() || undefined,
      });
      setNoteDraft(prev => ({ ...prev, [item.id]: '' }));
      await loadInbox(false);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.handoverError);
    } finally {
      setAssigningId('');
    }
  }

  async function openNotification(notification: AppNotification) {
    try {
      if (notification.status === 'unread') await notificationApi.markRead(notification.id);
      const sourceId = notification.sourceId || notification.payload?.submissionId || notification.payload?.orderId || notification.payload?.sourceId || '';
      if (sourceId) {
        setScreen('work');
        setFocusedSourceId(String(sourceId));
        setWorkView('all');
        setStatusGroup('all');
      }
      await loadNotifications();
    } catch {
      await loadNotifications();
    }
  }

  async function markAllNotificationsRead() {
    if (!hotelSlug) return;
    try {
      await notificationApi.markAllRead(hotelSlug);
      await loadNotifications();
    } catch {
      await loadNotifications();
    }
  }

  async function archiveNotification(notification: AppNotification) {
    try {
      await notificationApi.archive(notification.id);
      await loadNotifications();
    } catch {
      await loadNotifications();
    }
  }

  async function openProfile() {
    setShowProfile(true);
    setProfileLoading(true);
    setError('');
    try {
      const res = await authApi.profile();
      setProfile(res.data);
      setProfileForm({
        displayName: res.data.user?.displayName ?? '',
        email: res.data.user?.email ?? '',
        phone: res.data.user?.phone ?? '',
        avatarUrl: res.data.profile?.avatarUrl ?? '',
        telegramChatId: res.data.profile?.telegramChatId ?? '',
        telegramUsername: res.data.profile?.telegramUsername ?? '',
        zaloUserId: res.data.profile?.zaloUserId ?? '',
        zaloPhone: res.data.profile?.zaloPhone ?? '',
        facebookId: res.data.profile?.facebookId ?? '',
        facebookMessengerId: res.data.profile?.facebookMessengerId ?? '',
        facebookProfileUrl: res.data.profile?.facebookProfileUrl ?? '',
        preferredNotifyChannel: res.data.profile?.preferredNotifyChannel ?? '',
        notificationEnabled: res.data.profile?.notificationEnabled ?? true,
      });
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.loadProfileError);
    } finally {
      setProfileLoading(false);
    }
  }

  async function saveProfile() {
    setProfileLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await authApi.updateProfile({
        ...profileForm,
        email: profileForm.email || null,
        phone: profileForm.phone || null,
        avatarUrl: profileForm.avatarUrl || null,
        telegramChatId: profileForm.telegramChatId || null,
        telegramUsername: profileForm.telegramUsername || null,
        zaloUserId: profileForm.zaloUserId || null,
        zaloPhone: profileForm.zaloPhone || null,
        facebookId: profileForm.facebookId || null,
        facebookMessengerId: profileForm.facebookMessengerId || null,
        facebookProfileUrl: profileForm.facebookProfileUrl || null,
        preferredNotifyChannel: profileForm.preferredNotifyChannel || null,
      });
      setProfile(res.data);
      setNotice(TEXT.profileSaved);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.profileError);
    } finally {
      setProfileLoading(false);
    }
  }

  async function changePassword() {
    setProfileLoading(true);
    setError('');
    setNotice('');
    try {
      await authApi.changePassword(passwordForm);
      setPasswordForm({ currentPassword: '', newPassword: '' });
      setNotice(TEXT.passwordChanged);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.profileError);
    } finally {
      setProfileLoading(false);
    }
  }

  async function searchInternalKnowledge(event?: React.FormEvent) {
    event?.preventDefault();
    if (!internalQuery.trim()) return;
    setInternalLoading(true);
    setError('');
    try {
      const res = await internalRagApi.answer({
        hotelId: 'all',
        query: internalQuery.trim(),
        lang: 'vi',
      });
      setInternalResult(res.data);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.internalError);
    } finally {
      setInternalLoading(false);
    }
  }

  function logout() {
    localStorage.removeItem('staff_token');
    localStorage.removeItem('staff_refresh_token');
    setToken('');
    setActor(null);
    setItems([]);
  }

  const filteredItems = useMemo(() => {
    return items.filter(item => {
      if (workView === 'mine') return isAssignedToMe(item, actor);
      if (workView === 'unassigned') return isUnassignedQueueItem(item);
      if (workView === 'warning') return item.sla?.state === 'warning';
      if (workView === 'overdue') return item.sla?.state === 'overdue';
      return true;
    });
  }, [actor, items, workView]);

  const counts = useMemo(() => {
    return items.reduce<Record<string, number>>((acc, item) => {
      acc.total = (acc.total ?? 0) + 1;
      acc[item.type] = (acc[item.type] ?? 0) + 1;
      if (isAssignedToMe(item, actor)) acc.mine = (acc.mine ?? 0) + 1;
      if (isUnassignedQueueItem(item)) acc.unassigned = (acc.unassigned ?? 0) + 1;
      if (item.sla?.state === 'warning') acc.warning = (acc.warning ?? 0) + 1;
      if (item.sla?.state === 'overdue') acc.overdue = (acc.overdue ?? 0) + 1;
      return acc;
    }, {});
  }, [actor, items]);

  const miniAppMetrics = useMemo(() => {
    const catalogs = miniApps.length ? miniApps : fallbackMiniApps();
    return catalogs
      .map(app => ({
        key: app.statusDomain || app.appKey,
        label: app.name && typeof app.name === 'object' ? app.name.vi ?? app.name.en ?? app.appKey : String(app.name ?? app.appKey),
        value: counts[app.statusDomain || app.appKey] ?? 0,
      }))
      .filter((item, index, rows) => rows.findIndex(row => row.key === item.key) === index);
  }, [counts, miniApps]);

  const departmentOptions = useMemo(() => {
    const rows = allowedDepartments.length ? allowedDepartments : ['all'];
    return Array.from(new Set(['all', ...rows])).map(value => ({ value, label: departmentLabel(value) }));
  }, [allowedDepartments]);

  if (!token) return <LoginScreen onLogin={nextToken => setToken(nextToken)} />;

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,#e0e7ff,transparent_34%),linear-gradient(180deg,#f8fafc,#eef2ff)] text-slate-950">
      <header className="sticky top-0 z-20 border-b border-white/70 bg-white/85 shadow-sm backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:py-4">
          <div className="flex items-center gap-3">
            <StaffAvatar avatarUrl={profile?.profile?.avatarUrl} name={actorName(actor)} />
            <div>
              <p className="text-lg font-bold text-slate-900 leading-tight">Staff Inbox</p>
              <p className="text-sm font-semibold text-slate-500">{actorName(actor)}</p>
            </div>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto sm:gap-3">
            <Button
              className={screen === 'work' ? 'flex-1 cursor-pointer sm:flex-none' : 'flex-1 cursor-pointer bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 sm:flex-none'}
              onClick={() => setScreen('work')}
            >
              <ShieldCheck className="h-4 w-4" /> {TEXT.workInbox}
            </Button>
            {canReadInternalKnowledge && (
              <Button
                className={screen === 'wiki' ? 'flex-1 cursor-pointer sm:flex-none' : 'flex-1 cursor-pointer bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 sm:flex-none'}
                onClick={() => setScreen('wiki')}
              >
                <BookOpen className="h-4 w-4" /> {TEXT.staffWiki}
              </Button>
            )}
            {canSeeTables ? (
              <Button
                className={screen === 'tables' ? 'flex-1 cursor-pointer sm:flex-none' : 'flex-1 cursor-pointer bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 sm:flex-none'}
                onClick={() => setScreen('tables')}
              >
                <Armchair className="h-4 w-4" /> Bàn
              </Button>
            ) : null}
            {canAssistConversation ? (
              <Button
                className={screen === 'chat' ? 'flex-1 cursor-pointer sm:flex-none' : 'flex-1 cursor-pointer bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 sm:flex-none'}
                onClick={() => setScreen('chat')}
              >
                <MessageCircle className="h-4 w-4" /> Chat khách
              </Button>
            ) : null}
            <NotificationPill
              count={unreadCount}
              notifications={notifications}
              onOpen={openNotification}
              onArchive={archiveNotification}
              onMarkAllRead={markAllNotificationsRead}
              onRequestPermission={requestBrowserNotification}
            />
            <Button className="flex-1 cursor-pointer bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 sm:flex-none" onClick={openProfile}>
              <UserRound className="h-4 w-4" /> {TEXT.profile}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-3 py-4 sm:px-4 sm:py-6 animate-in fade-in duration-300">
        {error && <Card className="border-red-200 bg-red-50/70 px-4 py-3 text-sm text-red-700 font-semibold rounded-xl">{error}</Card>}
        {notice && <Card className="border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-700 font-semibold rounded-xl">{notice}</Card>}

        {screen === 'wiki' ? (
          canReadInternalKnowledge ? (
            <InternalKnowledgeCard
              query={internalQuery}
              result={internalResult}
              loading={internalLoading}
              onQueryChange={setInternalQuery}
              onSubmit={searchInternalKnowledge}
            />
          ) : (
            <Card className="p-10 text-center text-slate-550 font-bold bg-white/70">{TEXT.internalError}</Card>
          )
        ) : screen === 'tables' ? (
          <TableBoardCard
            tables={tableBoard}
            loading={tableBoardLoading}
            openingId={openingTableId}
            canOpen={canOpenTables}
            canClose={canOpenTables || canCollectPayment}
            onRefresh={loadTableBoard}
            onOpen={openTable}
            onClose={closeTable}
            onCollect={setBillTable}
          />
        ) : screen === 'chat' ? (
          <GuestChatPanel
            sessions={handoffSessions}
            messages={conversationMessages}
            selectedSessionId={selectedChatSession}
            listMode={conversationListMode}
            reply={conversationReply}
            loading={conversationLoading}
            onListModeChange={mode => {
              setConversationListMode(mode);
              setSelectedChatSession('');
              setConversationMessages([]);
            }}
            onSelectSession={sessionId => {
              setSelectedChatSession(sessionId);
              loadConversationMessages(sessionId);
            }}
            onReplyChange={setConversationReply}
            onSend={sendGuestConversationReply}
            onDraftDecision={decideAiDraft}
            onBotModeChange={updateSelectedConversationBotMode}
            onRefresh={() => {
              loadConversationSessions();
              if (selectedChatSession) loadConversationMessages(selectedChatSession);
            }}
          />
        ) : (
          <>
            {/* Filter Panel */}
            <Card className="premium-card glass-panel p-5 shadow-lg">
              <div className="grid gap-4 md:grid-cols-[1.2fr_1fr_1fr_auto]">
                <div className="space-y-1">
                  <Label className="text-xs font-bold text-slate-500">{TEXT.hotel}</Label>
                  <Select value={hotelSlug} onChange={event => setHotelSlug(event.target.value)} className="rounded-xl border-slate-200 bg-white font-semibold focus:ring-indigo-500/20">
                    {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-bold text-slate-500">{TEXT.department}</Label>
                  <Select value={department} onChange={event => setDepartment(event.target.value)} className="rounded-xl border-slate-200 bg-white font-semibold focus:ring-indigo-500/20">
                    {departmentOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-bold text-slate-500">{TEXT.statusGroup}</Label>
                  <Select value={statusGroup} onChange={event => setStatusGroup(event.target.value)} className="rounded-xl border-slate-200 bg-white font-semibold focus:ring-indigo-500/20">
                    <option value="active">{TEXT.active}</option>
                    <option value="ended">{TEXT.ended}</option>
                    <option value="all">{TEXT.all}</option>
                  </Select>
                </div>
                <div className="flex items-end">
                  <Button className="w-full cursor-pointer rounded-xl bg-indigo-650 font-bold text-white hover:bg-indigo-700 py-5.5 shadow-md shadow-indigo-600/10" onClick={() => loadInbox()} loading={loading}>
                    <RefreshCw className="mr-1.5 h-4 w-4" /> {TEXT.refresh}
                  </Button>
                </div>
              </div>
            </Card>

            {/* Metric Blocks Grid */}
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
              <Metric title={TEXT.totalWork} value={counts.total ?? 0} />
              <Metric title={TEXT.myWork} value={counts.mine ?? 0} />
              <Metric title={TEXT.unassigned} value={counts.unassigned ?? 0} />
              {miniAppMetrics.map(metric => <Metric key={metric.key} title={metric.label} value={metric.value} />)}
              <Metric title={TEXT.sla} value={(counts.warning ?? 0) + (counts.overdue ?? 0)} danger />
            </div>

            {/* Availability Manager */}
            <AvailabilityCard
              availability={availability}
              form={availabilityForm}
              onFormChange={setAvailabilityForm}
              onStatus={setAvailabilityStatus}
              onCancelOffwork={cancelOffworkRequest}
              onSaveSchedule={saveAvailabilitySchedule}
            />

            {/* Offwork Approvals (Manager) */}
            {canApproveOffwork && (
              <OffworkApprovalCard
                items={offworkApprovals}
                onApprove={item => decideOffworkRequest(item, 'approved')}
                onReject={item => decideOffworkRequest(item, 'rejected')}
              />
            )}

            {/* Segment Tab Views */}
            <div className="flex gap-2 overflow-x-auto rounded-2xl bg-white/60 p-2 shadow-sm ring-1 ring-slate-100/50 backdrop-blur">
              <ViewButton active={workView === 'all'} onClick={() => setWorkView('all')}>{TEXT.all}</ViewButton>
              <ViewButton active={workView === 'mine' && statusGroup !== 'ended'} onClick={() => { setStatusGroup('active'); setWorkView('mine'); }}>{TEXT.myWork}</ViewButton>
              <ViewButton active={workView === 'unassigned'} onClick={() => setWorkView('unassigned')}>{TEXT.unassigned}</ViewButton>
              <ViewButton active={workView === 'overdue'} onClick={() => { setStatusGroup('active'); setWorkView('overdue'); }}>{TEXT.overdueOnly}</ViewButton>
              <ViewButton active={workView === 'warning'} onClick={() => { setStatusGroup('active'); setWorkView('warning'); }}>{TEXT.warningOnly}</ViewButton>
              <ViewButton active={workView === 'mine' && statusGroup === 'ended'} onClick={() => { setStatusGroup('ended'); setWorkView('mine'); }}>{TEXT.myHistory}</ViewButton>
            </div>

            {/* Workspace Inbox Lists */}
            <div className="grid gap-5">
              {loading && !items.length ? (
                <Card className="p-16 text-center text-slate-450 font-semibold bg-white shadow-sm flex flex-col items-center justify-center gap-3 rounded-2xl">
                  <RefreshCw className="h-8 w-8 animate-spin text-indigo-650" />
                  {TEXT.loadingWork}
                </Card>
              ) : filteredItems.length === 0 ? (
                <Card className="p-16 text-center text-slate-450 font-bold bg-white shadow-sm rounded-2xl">{TEXT.emptyWork}</Card>
              ) : filteredItems.map(item => (
                <div key={item.id} className="space-y-3">
                  <InboxCard
                    item={item}
                    actor={actor}
                    miniApps={miniApps}
                    maintenanceStatusCatalog={maintenanceStatusCatalog}
                    transportStatusCatalog={transportStatusCatalog}
                    lostFoundStatusCatalog={lostFoundStatusCatalog}
                    transportPartners={transportPartners}
                    lostFoundStorageLocations={lostFoundStorageLocations}
                    transportDispatchDraft={transportDispatchDraft[item.id] ?? transportDraftFromRaw(item.raw ?? {})}
                    lostFoundStorageDraft={lostFoundStorageDraft[item.id] ?? { storageLocationId: '', storageSlot: '' }}
                    statusDraft={statusDraft[item.id] ?? item.status}
                    noteDraft={noteDraft[item.id] ?? ''}
                    maintenanceStageDraft={maintenanceStageDraft[item.id] ?? 'general'}
                    maintenanceMaterialDraft={maintenanceMaterialDraft[item.id] ?? emptyMaintenanceDraft()}
                    maintenanceAttachments={maintenanceAttachmentDraft[item.id] ?? []}
                    lostFoundAttachments={lostFoundAttachmentDraft[item.id] ?? []}
                    maintenanceDetail={maintenanceDetailById[item.sourceId]}
                    maintenanceTimelineExpanded={expandedMaintenanceTimelineId === item.id}
                    maintenanceUploading={maintenanceUploadingId === item.id}
                    lostFoundUploading={lostFoundUploadingId === item.id}
                    updating={updatingId === item.id}
                    assigning={assigningId === item.id}
                    isExpanded={Boolean(expandedWorkIds[item.id])}
                    onStatusChange={status => setStatusDraft(prev => ({ ...prev, [item.id]: status }))}
                    onNoteChange={note => setNoteDraft(prev => ({ ...prev, [item.id]: note }))}
                    onTransportDispatchChange={draft => setTransportDispatchDraft(prev => ({ ...prev, [item.id]: draft }))}
                    onLostFoundStorageChange={draft => setLostFoundStorageDraft(prev => ({ ...prev, [item.id]: draft }))}
                    onMaintenanceStageChange={stage => setMaintenanceStageDraft(prev => ({ ...prev, [item.id]: stage }))}
                    onMaintenanceMaterialChange={draft => setMaintenanceMaterialDraft(prev => ({ ...prev, [item.id]: draft }))}
                    onUploadMaintenanceAttachments={files => uploadMaintenanceAttachments(item, files)}
                    onRemoveMaintenanceAttachment={index => setMaintenanceAttachmentDraft(prev => ({ ...prev, [item.id]: (prev[item.id] ?? []).filter((_, itemIndex) => itemIndex !== index) }))}
                    onUploadLostFoundAttachments={files => uploadLostFoundAttachments(item, files)}
                    onRemoveLostFoundAttachment={index => setLostFoundAttachmentDraft(prev => ({ ...prev, [item.id]: (prev[item.id] ?? []).filter((_, itemIndex) => itemIndex !== index) }))}
                    onToggleMaintenanceTimeline={() => toggleMaintenanceTimeline(item)}
                    onOpenMedia={(items, index) => setMediaPreview({ items, index })}
                    onUpdate={() => updateStatus(item)}
                    onSaveTransportDispatch={() => saveTransportDispatch(item)}
                    onStoreLostFound={() => storeLostFoundCase(item)}
                    onReleaseLostFound={() => releaseLostFoundCase(item)}
                    onAddMaintenanceWorkLog={() => addMaintenanceWorkLog(item)}
                    onTakeWork={() => takeWork(item)}
                    onConfirmFoodOrder={() => confirmFoodOrder(item)}
                    onHandover={target => handoverWork(item, target)}
                    onToggleExpanded={() => setExpandedWorkIds(prev => ({ ...prev, [item.id]: !prev[item.id] }))}
                    focused={focusedSourceId === item.sourceId}
                  />
                  {(item.type === 'service_submission' || item.type === 'laundry_order') && !['completed', 'cancelled', 'failed'].includes(item.status) && (
                    <QuickReportPanel
                      item={item}
                      kind={item.type === 'laundry_order' ? 'laundry' : 'service'}
                      hotelSlug={hotelSlug}
                      disabled={updatingId === item.id}
                      onDone={async message => {
                        setNotice(message);
                        await loadInbox(false);
                      }}
                      onError={setError}
                    />
                  )}
                  {item.type === 'laundry_order' && !['completed', 'cancelled'].includes(item.status) && (
                    <LaundryInspectionPanel
                      item={item}
                      hotelSlug={hotelSlug}
                      onDone={async message => {
                        setNotice(message);
                        await loadInbox(false);
                      }}
                      onError={setError}
                    />
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </main>

      {billTable?.session && (
        <BillPaymentModal
          sessionId={billTable.session.id}
          hotelSlug={hotelSlug}
          title={billTable.label || billTable.tableCode}
          canCollect={canCollectPayment}
          onClose={() => setBillTable(null)}
          onChanged={loadTableBoard}
        />
      )}

      {showProfile && (
        <ProfileModal
          profile={profile}
          profileForm={profileForm}
          passwordForm={passwordForm}
          loading={profileLoading}
          onClose={() => setShowProfile(false)}
          onProfileChange={setProfileForm}
          onPasswordChange={setPasswordForm}
          onSaveProfile={saveProfile}
          onChangePassword={changePassword}
          onLogout={logout}
        />
      )}

      {mediaPreview && (
        <MediaPreviewModal
          items={mediaPreview.items}
          index={mediaPreview.index}
          onIndexChange={index => setMediaPreview(prev => prev ? { ...prev, index } : prev)}
          onClose={() => setMediaPreview(null)}
        />
      )}
    </div>
  );
}

function GuestChatPanel({
  sessions,
  messages,
  selectedSessionId,
  listMode,
  reply,
  loading,
  onListModeChange,
  onSelectSession,
  onReplyChange,
  onSend,
  onDraftDecision,
  onBotModeChange,
  onRefresh,
}: {
  sessions: HandoffSession[];
  messages: ConversationMessage[];
  selectedSessionId: string;
  listMode: ConversationListMode;
  reply: string;
  loading: boolean;
  onListModeChange: (mode: ConversationListMode) => void;
  onSelectSession: (sessionId: string) => void;
  onReplyChange: (value: string) => void;
  onSend: () => void;
  onDraftDecision: (message: ConversationMessage, decision: 'approved' | 'edited' | 'rejected') => void;
  onBotModeChange: (mode: ConversationBotMode) => void;
  onRefresh: () => void;
}) {
  const selectedSession = sessions.find(session => session.sessionId === selectedSessionId);
  const selectedMode = (selectedSession?.context?.botOperationModeOverride || 'inherit') as ConversationBotMode;
  return (
    <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
      <Card className="premium-card glass-panel overflow-hidden p-0 shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <p className="text-lg font-black text-slate-950">{listMode === 'all' ? 'Tất cả chat tablet đang live' : 'Khách cần hỗ trợ'}</p>
            <p className="text-xs font-semibold text-slate-500">{sessions.length} phiên {listMode === 'all' ? 'đang live' : 'đang có handoff/staff chat'}</p>
          </div>
          <Button className="cursor-pointer bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50" onClick={onRefresh} loading={loading}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-2 border-b border-slate-100 p-3">
          <button
            type="button"
            onClick={() => onListModeChange('handoff')}
            className={`rounded-2xl px-3 py-2 text-xs font-black transition ${listMode === 'handoff' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
          >
            Cần hỗ trợ
          </button>
          <button
            type="button"
            onClick={() => onListModeChange('all')}
            className={`rounded-2xl px-3 py-2 text-xs font-black transition ${listMode === 'all' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
          >
            Chat tablet live
          </button>
        </div>
        <div className="max-h-[68vh] space-y-2 overflow-y-auto p-3">
          {sessions.length === 0 ? (
            <div className="rounded-2xl bg-slate-50 p-5 text-sm font-semibold text-slate-500">{listMode === 'all' ? 'Chưa có hội thoại tablet nào đang live.' : 'Chưa có hội thoại nào cần người hỗ trợ.'}</div>
          ) : sessions.map(session => {
            const latest = session.latestConversation;
            const preview = latest?.botText || latest?.userText || session.summary?.lastUserText || session.sessionId;
            const modeOverride = session.context?.botOperationModeOverride;
            return (
              <button
                key={session.sessionId}
                type="button"
                onClick={() => onSelectSession(session.sessionId)}
                className={`w-full rounded-2xl border p-4 text-left transition ${selectedSessionId === session.sessionId ? 'border-indigo-300 bg-indigo-50' : 'border-slate-100 bg-white hover:bg-slate-50'}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="truncate text-sm font-black text-slate-900">{session.summary?.firstUserText || session.sessionId}</p>
                  <span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-500">{session.status}</span>
                </div>
                {modeOverride ? <p className="mt-2 inline-flex rounded-full bg-amber-100 px-2 py-1 text-[11px] font-black text-amber-700">Override: {botModeLabel(String(modeOverride))}</p> : null}
                <p className="mt-2 line-clamp-2 text-xs font-semibold leading-5 text-slate-500">{preview}</p>
                <p className="mt-2 text-[11px] font-bold text-slate-400">{formatStaffDateTime(session.lastActivityAt)}</p>
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="premium-card glass-panel flex min-h-[68vh] flex-col overflow-hidden p-0 shadow-lg">
        <div className="grid gap-3 border-b border-slate-100 px-5 py-4 md:grid-cols-[1fr_260px]">
          <div>
            <p className="text-lg font-black text-slate-950">{selectedSessionId || 'Chưa chọn hội thoại'}</p>
            <p className="text-xs font-semibold text-slate-500">Tin nhắn staff được lưu chung lifecycle/conversation và tablet nhận bằng polling realtime nhẹ.</p>
          </div>
          <div className="space-y-1">
            <Label>Chế độ trả lời</Label>
            <Select value={selectedMode} onChange={event => onBotModeChange(event.target.value as ConversationBotMode)} disabled={!selectedSessionId || loading}>
              <option value="inherit">Theo mặc định</option>
              <option value="ai_full">LLM tự động</option>
              <option value="human_full">Tắt LLM - staff trả lời</option>
              <option value="hybrid_forms_auto">Hybrid: form/app tự động</option>
              <option value="ai_suggest_human_approve">AI nháp - staff duyệt</option>
            </Select>
          </div>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/70 p-4">
          {!selectedSessionId ? (
            <div className="rounded-2xl bg-white p-6 text-center text-sm font-semibold text-slate-500">Chọn một phiên ở bên trái để bắt đầu trả lời khách.</div>
          ) : messages.length === 0 ? (
            <div className="rounded-2xl bg-white p-6 text-center text-sm font-semibold text-slate-500">Chưa có tin nhắn trong phiên này.</div>
          ) : messages.map(message => <ConversationMessageRows key={message.id} message={message} onDraftDecision={onDraftDecision} />)}
        </div>
        <div className="border-t border-slate-100 bg-white p-4">
          <div className="flex gap-3">
            <textarea
              value={reply}
              onChange={event => onReplyChange(event.target.value)}
              placeholder="Nhập nội dung trả lời khách..."
              className="min-h-20 flex-1 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100"
            />
            <Button className="cursor-pointer self-stretch rounded-2xl bg-indigo-650 px-5 text-white hover:bg-indigo-700" onClick={onSend} disabled={!selectedSessionId || !reply.trim()} loading={loading}>
              <Send className="h-4 w-4" /> Gửi
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

type ConversationPartKind = 'guest' | 'ai' | 'staff' | 'system' | 'ai_draft';

function ConversationMessageRows({
  message,
  onDraftDecision,
}: {
  message: ConversationMessage;
  onDraftDecision: (message: ConversationMessage, decision: 'approved' | 'edited' | 'rejected') => void;
}) {
  const senderType = message.meta?.senderType || (message.userText ? 'guest' : 'ai');
  const replyKind: ConversationPartKind = senderType === 'staff'
    ? 'staff'
    : senderType === 'system'
      ? 'system'
      : senderType === 'ai_draft'
        ? 'ai_draft'
        : 'ai';
  const parts: Array<{ key: string; kind: ConversationPartKind; text: string }> = [];
  if (message.userText) parts.push({ key: 'guest', kind: 'guest', text: message.userText });
  if (message.botText) parts.push({ key: replyKind, kind: replyKind, text: message.botText });
  if (parts.length === 0) parts.push({ key: String(senderType), kind: replyKind, text: '—' });
  return (
    <>
      {parts.map(part => (
        <ConversationBubble
          key={`${message.id}:${part.key}`}
          message={message}
          kind={part.kind}
          text={part.text}
          onDraftDecision={onDraftDecision}
        />
      ))}
    </>
  );
}

function ConversationBubble({
  message,
  kind,
  text,
  onDraftDecision,
}: {
  message: ConversationMessage;
  kind: ConversationPartKind;
  text: string;
  onDraftDecision: (message: ConversationMessage, decision: 'approved' | 'edited' | 'rejected') => void;
}) {
  const isGuest = kind === 'guest';
  const isStaff = kind === 'staff';
  const isDraft = kind === 'ai_draft';
  const isSystem = kind === 'system';
  const draftStatus = message.meta?.draftStatus || 'pending';
  return (
    <div className={`flex ${isGuest ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[78%] rounded-3xl px-4 py-3 shadow-sm ${isGuest ? 'bg-indigo-600 text-white' : isStaff ? 'bg-emerald-50 text-emerald-950 ring-1 ring-emerald-100' : isDraft ? 'bg-amber-50 text-amber-950 ring-1 ring-amber-100' : isSystem ? 'bg-white text-slate-800 ring-1 ring-slate-100' : 'bg-sky-50 text-sky-950 ring-1 ring-sky-100'}`}>
        <div className="mb-1 flex items-center gap-2">
          <span className="text-[11px] font-black uppercase opacity-70">{isGuest ? 'Khách' : isStaff ? 'Staff' : isDraft ? 'AI draft' : isSystem ? 'System' : 'Bot/AI'}</span>
          {message.meta?.staffUserName ? <span className="text-[11px] font-bold opacity-70">{message.meta.staffUserName}</span> : null}
          {isDraft ? <span className="rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-black text-amber-700">{draftStatus}</span> : null}
          {!isGuest && !isStaff && !isSystem && message.llmProvider ? <span className="text-[11px] font-bold opacity-60">{message.llmProvider}</span> : null}
        </div>
        <p className="whitespace-pre-wrap text-sm font-semibold leading-6">{text}</p>
        {isDraft && draftStatus === 'pending' ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-black text-white" onClick={() => onDraftDecision(message, 'approved')}>Gửi</button>
            <button type="button" className="rounded-xl bg-amber-600 px-3 py-2 text-xs font-black text-white" onClick={() => onDraftDecision(message, 'edited')}>Sửa rồi gửi</button>
            <button type="button" className="rounded-xl bg-slate-200 px-3 py-2 text-xs font-black text-slate-700" onClick={() => onDraftDecision(message, 'rejected')}>Bỏ qua</button>
          </div>
        ) : null}
        <p className="mt-2 text-[11px] font-bold opacity-60">{formatStaffDateTime(message.createdAt)}</p>
      </div>
    </div>
  );
}

// ==========================================
// App Local Inline Helper mappings
// ==========================================

function actorName(actor: Actor | null) {
  if (!actor) return TEXT.staff;
  return actor.username || actor.email || actor.userId || TEXT.staff;
}

function formatStaffDateTime(value?: string | Date | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function botModeLabel(value: string) {
  const labels: Record<string, string> = {
    ai_full: 'LLM tự động',
    human_full: 'Tắt LLM - staff trả lời',
    hybrid_forms_auto: 'Hybrid form/app tự động',
    ai_suggest_human_approve: 'AI nháp - staff duyệt',
    inherit: 'Theo mặc định',
  };
  return labels[value] ?? value;
}

function StaffAvatar({ avatarUrl, name }: { avatarUrl?: string | null; name: string }) {
  const initial = name.trim().charAt(0).toUpperCase() || 'U';
  if (avatarUrl) {
    return <img src={avatarUrl} alt="Avatar" className="h-12 w-12 rounded-2xl object-cover shadow-lg shadow-indigo-200 ring-2 ring-indigo-100" />;
  }
  return (
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-200">
      {initial ? <span className="text-lg font-black">{initial}</span> : <UserCog className="h-6 w-6" />}
    </div>
  );
}

function emptyMaintenanceDraft() {
  return { name: '', quantity: '', cost: '', laborCost: '', approvalStatus: '' };
}

function transportDraftFromRaw(raw: Record<string, any>): TransportDispatchDraft {
  return {
    partnerId: raw.partnerId ?? '',
    driverName: raw.driverName ?? '',
    driverPhone: raw.driverPhone ?? '',
    vehiclePlate: raw.vehiclePlate ?? '',
    partnerPrice: raw.partnerPrice ? String(raw.partnerPrice) : '',
    guestPrice: raw.guestPrice ? String(raw.guestPrice) : '',
    internalNote: raw.internalNote ?? '',
  };
}

function isAssignedToMe(item: InboxItem, actor: Actor | null) {
  const assignedUserId = item.raw?.assignedUserId || item.raw?.metadata?.assignedUserId;
  return Boolean(actor?.userId && assignedUserId && assignedUserId === actor.userId);
}

function isUnassignedQueueItem(item: InboxItem) {
  if (item.type === 'food_order' || item.type === 'laundry_order' || item.type === 'transport_request') {
    return item.status === 'submitted' && !item.raw?.metadata?.assignedUserId;
  }
  if (item.type === 'maintenance_ticket') {
    return item.status === 'submitted' && !item.raw?.assignedUserId;
  }
  return !item.raw?.assignedUserId;
}

function fallbackMiniApps(): MiniAppCatalog[] {
  return [
    { id: 'fallback-food-order', appKey: 'food_order', statusDomain: 'food_order', name: { vi: 'Đặt món', en: 'Food order' }, icon: '🍲' },
    { id: 'fallback-laundry', appKey: 'laundry', statusDomain: 'laundry_order', name: { vi: 'Giặt là', en: 'Laundry' }, icon: '🧺' },
    { id: 'fallback-transport', appKey: 'transport', statusDomain: 'transport_request', name: { vi: 'Đặt xe', en: 'Transport' }, icon: '🚗' },
    { id: 'fallback-maintenance', appKey: 'maintenance', statusDomain: 'maintenance_ticket', name: { vi: 'Bảo trì', en: 'Maintenance' }, icon: '🛠️' },
  ];
}

function statusCatalogMap(items: StatusCatalogItem[]) {
  return Object.fromEntries(items.map(item => [item.value, item]));
}

function normalizeMaintenanceNextStatus(current: string, draft: string, catalog?: StatusCatalogMap) {
  if (draft === current) return current;
  return maintenanceNextStatuses(current, catalog).includes(draft) ? draft : current;
}

function maintenanceNextStatuses(status: string, catalog?: StatusCatalogMap) {
  const allowedTo = catalog?.[status]?.metadata?.allowedTo;
  return Array.isArray(allowedTo) ? allowedTo.filter(Boolean).map(String) : MAINTENANCE_ALLOWED_NEXT[status] ?? [];
}

const MAINTENANCE_ALLOWED_NEXT: Record<string, string[]> = {
  submitted: ['accepted', 'triaged', 'cancelled', 'duplicate'],
  triaged: ['accepted', 'inspection_started', 'inspecting', 'cancelled', 'duplicate'],
  accepted: ['inspection_started', 'inspecting', 'cannot_access_room', 'on_hold', 'cancelled'],
  inspection_started: ['inspecting', 'inspected', 'cannot_access_room', 'on_hold'],
  inspecting: ['inspected', 'approval_required', 'repair_started', 'waiting_parts', 'external_vendor_required', 'cannot_access_room', 'on_hold'],
  inspected: ['approval_required', 'approved', 'repair_started', 'waiting_parts', 'external_vendor_required', 'on_hold'],
  approval_required: ['approved', 'rejected'],
  approved: ['repair_started', 'waiting_parts', 'external_vendor_required'],
  rejected: ['inspecting', 'inspected', 'on_hold', 'cancelled'],
  waiting_parts: ['repair_started', 'fixing', 'external_vendor_required', 'on_hold'],
  external_vendor_required: ['waiting_parts', 'repair_started', 'fixing', 'on_hold'],
  repair_started: ['fixing', 'waiting_parts', 'on_hold'],
  fixing: ['repaired', 'resolved', 'waiting_parts', 'on_hold'],
  repaired: ['verification_required', 'resolved', 'verified'],
  resolved: ['verification_required', 'verified', 'completed'],
  verification_required: ['verified', 'fixing', 'on_hold'],
  verified: ['completed'],
  cannot_access_room: ['inspection_started', 'inspecting', 'on_hold', 'cancelled'],
  on_hold: ['triaged', 'accepted', 'inspecting', 'waiting_parts', 'repair_started', 'fixing', 'cancelled'],
};

function normalizeTransportNextStatus(current: string, draft: string, catalog?: StatusCatalogMap) {
  if (draft === current) return current;
  return transportNextStatuses(current, catalog).includes(draft) ? draft : current;
}

function transportNextStatuses(status: string, catalog?: StatusCatalogMap) {
  const allowedTo = catalog?.[status]?.metadata?.allowedTo;
  const TRANSPORT_STATUSES = ['submitted', 'checking', 'quote_pending', 'quoted', 'quote_rejected', 'guest_confirmed', 'partner_confirmed', 'scheduled', 'in_progress', 'completed', 'cancelled', 'no_show'];
  return Array.isArray(allowedTo) ? allowedTo.filter(Boolean).map(String) : TRANSPORT_STATUSES.filter(item => item !== status);
}

function departmentLabel(value: string) {
  const labels: Record<string, string> = {
    all: TEXT.allDepartments,
    frontdesk: TEXT.frontdesk,
    housekeeping: TEXT.housekeeping,
    restaurant: TEXT.restaurant,
    kitchen: TEXT.kitchen,
    bar: 'Bar',
    maintenance: TEXT.maintenance,
  };
  return labels[value] ?? value;
}

export default App;
