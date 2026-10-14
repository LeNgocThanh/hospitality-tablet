import { useState } from 'react';
import { Mic, Sparkles } from 'lucide-react';
import { Button, Card, Textarea } from '@hospitality/ui';
import { staffApi, type InboxItem } from '../api/client';

type Props = {
  item: InboxItem;
  kind?: 'service' | 'laundry';
  hotelSlug: string;
  disabled?: boolean;
  onDone: (message: string) => void;
  onError: (message: string) => void;
};

export function QuickReportPanel({ item, kind = 'service', hotelSlug, disabled, onDone, onError }: Props) {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [preview, setPreview] = useState('');
  const hint = kind === 'laundry'
    ? 'Có thể nói/nhập: “đã nhận đồ”, “đang giặt”, “giặt xong”, “đã giao khách”, “đã hoàn thành”, “hủy đơn”, “thiếu đồ”, “đồ bị rách/ố”.'
    : 'Có thể nói/nhập: “đã nhận việc”, “đang dọn”, “đã dọn xong”, “không vào được phòng”, “thiếu khăn”, “khách cần thêm nước”, “hủy yêu cầu”.';
  const placeholder = kind === 'laundry'
    ? 'VD: Đã giặt xong, chờ giao khách.'
    : 'VD: Đã dọn xong phòng, khách cần thêm 2 khăn.';

  async function submitQuickReport(nextText = text) {
    const reportText = nextText.trim();
    if (!reportText) {
      onError('Vui lòng nhập hoặc nói nội dung báo cáo.');
      return;
    }
    setLoading(true);
    setPreview('');
    try {
      const request = kind === 'laundry' ? staffApi.quickReportLaundry : staffApi.quickReportService;
      const res = await request(item.sourceId, {
        hotelSlug,
        text: reportText,
        autoApply: true,
      });
      if (res.data.applied) {
        setText('');
        onDone(res.data.message || 'Đã cập nhật báo cáo nhanh.');
      } else {
        setPreview(res.data.message || 'Chưa đủ chắc chắn để tự cập nhật.');
      }
    } catch (error: any) {
      onError(error.response?.data?.message ?? error.message ?? 'Không gửi được báo cáo nhanh.');
    } finally {
      setLoading(false);
    }
  }

  function startVoiceInput() {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      onError('Trình duyệt chưa hỗ trợ nhập giọng nói. Bạn có thể nhập bằng text.');
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'vi-VN';
    recognition.interimResults = false;
    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => {
      setListening(false);
      onError('Không nhận được giọng nói, bạn thử nói lại hoặc nhập text nhé.');
    };
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? '';
      if (!transcript) return;
      setText(transcript);
      setPreview('Đã nhận giọng nói thành text. Vui lòng kiểm tra rồi bấm Gửi để cập nhật.');
    };
    recognition.start();
  }

  return (
    <Card className="border-indigo-100 bg-indigo-50/40 p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-black uppercase tracking-wider text-indigo-700">Báo cáo nhanh</p>
          <p className="text-xs font-semibold text-slate-500">{hint}</p>
        </div>
        <Button
          className="cursor-pointer rounded-xl bg-white text-indigo-700 ring-1 ring-indigo-150 hover:bg-indigo-50"
          onClick={startVoiceInput}
          disabled={disabled || loading || listening}
        >
          <Mic className="h-4 w-4" /> {listening ? 'Đang nghe' : 'Nói'}
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <Textarea
          value={text}
          onChange={event => setText(event.target.value)}
          disabled={disabled || loading}
          placeholder={placeholder}
          className="min-h-[64px] rounded-xl border-indigo-100 bg-white text-sm"
        />
        <Button
          onClick={() => submitQuickReport()}
          loading={loading}
          disabled={disabled}
          className="cursor-pointer rounded-xl bg-indigo-600 px-5 font-bold text-white hover:bg-indigo-700"
        >
          <Sparkles className="h-4 w-4" /> Gửi
        </Button>
      </div>
      {preview && (
        <div className="mt-2 rounded-xl border border-amber-100 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          {preview}
        </div>
      )}
    </Card>
  );
}
