'use client';

import { useEffect, useMemo, useState } from 'react';
import { conversationApi, hotelApi } from '@/api/client';
import type { Conversation, ConversationLifecycle, Hotel, ServiceSubmission } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Spinner } from '@/components/ui';
import { ClipboardList, MessageSquare, RefreshCw, Star, UserRound } from 'lucide-react';
import { formatDate } from '@/lib/utils';

type LifecyclePageData = {
  items: ConversationLifecycle[];
  total: number;
  page: number;
  limit: number;
  pages: number;
};

type TimelineItem =
  | { id: string; type: 'conversation'; createdAt: string; conversation: Conversation }
  | { id: string; type: 'service'; createdAt: string; submission: ServiceSubmission }
  | { id: string; type: 'survey'; createdAt: string; survey: NonNullable<ConversationLifecycle['survey']> };

function pickLocalizedText(value: string | Record<string, string> | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function statusVariant(status?: string) {
  if (['closed', 'completed', 'submitted'].includes(status ?? '')) return 'success';
  if (['idle', 'sent', 'processing', 'acknowledged'].includes(status ?? '')) return 'warning';
  if (['cancelled', 'failed'].includes(status ?? '')) return 'danger';
  return 'gray';
}

function firstText(item: ConversationLifecycle) {
  return item.firstUserText || item.summary?.firstUserText || item.summary?.lastUserText || item.sessionId;
}

function buildServiceJourneys(submissions: ServiceSubmission[]): LifecyclePageData {
  const bySession = new Map<string, ConversationLifecycle>();
  submissions.forEach(submission => {
    const sessionId = submission.sessionId || `service-${submission.id}`;
    const title = pickLocalizedText(submission.service?.name) || submission.serviceId || 'Yêu cầu dịch vụ';
    const createdAt = submission.submittedAt ?? submission.createdAt;
    const updatedAt = submission.updatedAt ?? createdAt;
    const current = bySession.get(sessionId);
    if (!current) {
      bySession.set(sessionId, {
        id: `service-journey:${sessionId}`,
        hotelId: submission.hotelId,
        sessionId,
        firstUserText: title,
        lang: 'vi',
        status: ['completed', 'cancelled', 'failed'].includes(submission.status) ? 'closed' : 'active',
        turns: 0,
        startedAt: createdAt,
        lastActivityAt: updatedAt,
        summary: { firstUserText: title, source: 'service_submission' },
        surveyStatus: 'skipped',
        context: {
          sourceApiKeyId: submission.sourceApiKeyId,
          sourceApiKeyLabel: submission.sourceApiKeyLabel,
        },
        createdAt,
        updatedAt,
        survey: null,
      });
      return;
    }
    if (new Date(updatedAt).getTime() > new Date(current.lastActivityAt).getTime()) {
      current.lastActivityAt = updatedAt;
      current.updatedAt = updatedAt;
      current.status = ['completed', 'cancelled', 'failed'].includes(submission.status) ? current.status : 'active';
    }
  });
  const items = Array.from(bySession.values()).sort((left, right) => new Date(right.lastActivityAt).getTime() - new Date(left.lastActivityAt).getTime());
  return { items, total: items.length, page: 1, limit: items.length || 20, pages: 1 };
}

export default function GuestJourneysPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [selectedHotel, setSelectedHotel] = useState('');
  const [lifecycles, setLifecycles] = useState<LifecyclePageData | null>(null);
  const [selected, setSelected] = useState<ConversationLifecycle | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [submissions, setSubmissions] = useState<ServiceSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [page, setPage] = useState(1);

  useEffect(() => { loadHotels(); }, []);
  useEffect(() => { if (selectedHotel) loadJourneys(1); }, [selectedHotel]);

  async function loadHotels() {
    setLoading(true);
    try {
      const res = await hotelApi.list();
      const rows = res.data ?? [];
      setHotels(rows);
      setSelectedHotel(current => current || rows[0]?.slug || '');
    } finally {
      setLoading(false);
    }
  }

  async function loadJourneys(nextPage = page) {
    if (!selectedHotel) return;
    setLoading(true);
    try {
      const [lifeRes, surveyRes, submissionRes] = await Promise.all([
        conversationApi.lifecycle(selectedHotel, nextPage, 20).catch(() => null),
        conversationApi.surveys(selectedHotel, 1, 300).catch(() => null),
        hotelApi.serviceSubmissions(selectedHotel).catch(() => null),
      ]);
      const surveyMap = new Map<string, any>();
      (surveyRes?.data?.items ?? []).forEach((survey: any) => surveyMap.set(survey.sessionId, survey));
      const fallbackData = buildServiceJourneys(Array.isArray(submissionRes?.data) ? submissionRes.data : []);
      const lifecycleData = lifeRes?.data ?? fallbackData;
      const items = (lifecycleData.items ?? []).map((item: ConversationLifecycle) => ({ ...item, survey: surveyMap.get(item.sessionId) ?? item.survey ?? null }));
      setLifecycles({ ...lifecycleData, items });
      setPage(nextPage);
      if (!selected && items[0]) openJourney(items[0]);
    } finally {
      setLoading(false);
    }
  }

  async function openJourney(item: ConversationLifecycle) {
    setSelected(item);
    setDetailLoading(true);
    try {
      const [conversationRes, submissionRes] = await Promise.all([
        conversationApi.list(selectedHotel, { page: 1, limit: 80, sessionId: item.sessionId }).catch(() => null),
        hotelApi.serviceSubmissions(selectedHotel, undefined, item.sessionId).catch(() => null),
      ]);
      setConversations(conversationRes?.data?.items ?? []);
      setSubmissions(Array.isArray(submissionRes?.data) ? submissionRes.data : []);
    } finally {
      setDetailLoading(false);
    }
  }

  const timeline = useMemo<TimelineItem[]>(() => {
    const rows: TimelineItem[] = [
      ...conversations.map(conversation => ({
        id: `conversation:${conversation.id}`,
        type: 'conversation' as const,
        createdAt: conversation.createdAt,
        conversation,
      })),
      ...submissions.map(submission => ({
        id: `service:${submission.id}`,
        type: 'service' as const,
        createdAt: submission.submittedAt ?? submission.createdAt,
        submission,
      })),
    ];
    if (selected?.survey) {
      rows.push({
        id: `survey:${selected.survey.id}`,
        type: 'survey',
        createdAt: selected.survey.createdAt,
        survey: selected.survey,
      });
    }
    return rows.sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime());
  }, [conversations, selected?.survey, submissions]);

  const stats = useMemo(() => {
    const items = lifecycles?.items ?? [];
    return {
      total: lifecycles?.total ?? 0,
      active: items.filter(item => item.status === 'active' || item.status === 'reopened').length,
      lowSurvey: items.filter(item => Number(item.survey?.score ?? 5) <= 2).length,
      withSurvey: items.filter(item => item.survey).length,
    };
  }, [lifecycles]);

  return (
    <div className="p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Guest Journey</h1>
          <p className="mt-1 text-sm text-gray-500">Theo dõi toàn bộ hành trình khách theo lifecycle: chat, dịch vụ và survey.</p>
        </div>
        <div className="flex gap-2">
          <select
            value={selectedHotel}
            onChange={event => { setSelectedHotel(event.target.value); setSelected(null); }}
            className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </select>
          <Button variant="outline" size="sm" onClick={() => loadJourneys(page)}>
            <RefreshCw className="w-4 h-4" /> Làm mới
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Card><CardContent><p className="text-sm text-gray-500">Tổng journey</p><p className="mt-1 text-2xl font-bold">{stats.total}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Đang mở</p><p className="mt-1 text-2xl font-bold">{stats.active}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Có survey</p><p className="mt-1 text-2xl font-bold">{stats.withSurvey}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Survey thấp</p><p className="mt-1 text-2xl font-bold">{stats.lowSurvey}</p></CardContent></Card>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[420px_1fr]">
        <Card>
          <CardHeader><CardTitle>Danh sách journey</CardTitle></CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="flex justify-center py-16"><Spinner /></div>
            ) : !lifecycles?.items.length ? (
              <Empty message="Chưa có journey nào" />
            ) : (
              <div className="divide-y divide-gray-100">
                {lifecycles.items.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openJourney(item)}
                    className={`w-full px-5 py-4 text-left hover:bg-gray-50 ${selected?.id === item.id ? 'bg-indigo-50' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-gray-900">{firstText(item)}</p>
                        <p className="mt-1 text-xs text-gray-500">{item.sessionId}</p>
                        <p className="mt-1 text-xs text-gray-400">{formatDate(item.lastActivityAt)}</p>
                      </div>
                      <Badge variant={statusVariant(item.status) as any}>{item.status}</Badge>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Badge variant="gray">{item.turns} lượt</Badge>
                      <Badge variant={item.survey ? 'success' : 'gray'}>{item.survey?.score ? `${item.survey.score}/5` : item.surveyStatus ?? 'survey'}</Badge>
                    </div>
                  </button>
                ))}
              </div>
            )}
            {(lifecycles?.pages ?? 0) > 1 && (
              <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => loadJourneys(page - 1)}>Trước</Button>
                <span className="text-xs text-gray-500">Trang {page}/{lifecycles?.pages}</span>
                <Button variant="outline" size="sm" disabled={page >= (lifecycles?.pages ?? 1)} onClick={() => loadJourneys(page + 1)}>Sau</Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{selected ? firstText(selected) : 'Chi tiết journey'}</CardTitle>
          </CardHeader>
          <CardContent>
            {!selected ? (
              <Empty message="Chọn một journey để xem chi tiết" />
            ) : detailLoading ? (
              <div className="flex justify-center py-16"><Spinner /></div>
            ) : (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="rounded-xl bg-gray-50 p-3">
                    <p className="text-xs text-gray-500">Session</p>
                    <p className="mt-1 break-all text-sm font-medium text-gray-900">{selected.sessionId}</p>
                  </div>
                  <div className="rounded-xl bg-gray-50 p-3">
                    <p className="text-xs text-gray-500">Lifecycle</p>
                    <p className="mt-1 text-sm font-medium text-gray-900">{selected.status} · {selected.closeReason ?? '—'}</p>
                  </div>
                  <div className="rounded-xl bg-gray-50 p-3">
                    <p className="text-xs text-gray-500">Survey</p>
                    <p className="mt-1 text-sm font-medium text-gray-900">{selected.survey ? `${selected.survey.score ?? '—'}/5 · ${selected.survey.label ?? 'Đã gửi'}` : selected.surveyStatus ?? '—'}</p>
                  </div>
                </div>

                {selected.summary && (
                  <div className="rounded-xl border border-gray-200 bg-white p-4">
                    <p className="text-sm font-semibold text-gray-900">Tóm tắt context</p>
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-xs text-gray-700">{JSON.stringify(selected.summary, null, 2)}</pre>
                  </div>
                )}

                <div className="space-y-3">
                  <p className="text-sm font-semibold text-gray-900">Timeline</p>
                  {!timeline.length ? (
                    <Empty message="Chưa có sự kiện trong journey này" />
                  ) : timeline.map(item => (
                    <div key={item.id} className="flex gap-3 rounded-xl border border-gray-200 p-4">
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                        {item.type === 'conversation' ? <MessageSquare className="w-4 h-4" /> : item.type === 'service' ? <ClipboardList className="w-4 h-4" /> : <Star className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-gray-900">
                            {item.type === 'conversation' ? 'Hội thoại' : item.type === 'service' ? pickLocalizedText(item.submission.service?.name) || item.submission.serviceId : 'Survey'}
                          </p>
                          <span className="text-xs text-gray-400">{formatDate(item.createdAt)}</span>
                          {item.type === 'service' && <Badge variant={statusVariant(item.submission.status) as any}>{item.submission.status}</Badge>}
                        </div>
                        {item.type === 'conversation' && (
                          <div className="mt-2 space-y-2 text-sm">
                            <div className="rounded-lg bg-indigo-50 p-3 text-indigo-950"><UserRound className="mr-1 inline w-3.5 h-3.5" />{item.conversation.userText || '—'}</div>
                            <div className="rounded-lg bg-gray-50 p-3 text-gray-800">{item.conversation.botText || '—'}</div>
                          </div>
                        )}
                        {item.type === 'service' && (
                          <div className="mt-2 rounded-lg bg-gray-50 p-3 text-xs text-gray-700">
                            <p>API/tablet: {item.submission.sourceApiKeyLabel ?? '—'}</p>
                            <p className="mt-1">Ghi chú: {item.submission.internalNote ?? '—'}</p>
                            <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap">{JSON.stringify(item.submission.payload ?? {}, null, 2)}</pre>
                          </div>
                        )}
                        {item.type === 'survey' && (
                          <div className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                            <p className="font-semibold">{item.survey.score ?? '—'}/5 · {item.survey.label ?? 'Đã gửi'}</p>
                            <p className="mt-1">{item.survey.comment ?? 'Không có comment'}</p>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
