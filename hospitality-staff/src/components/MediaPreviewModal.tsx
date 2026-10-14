import { X, ChevronLeft, ChevronRight } from 'lucide-react';

interface MediaPreviewModalProps {
  items: Array<Record<string, any>>;
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

export function MediaPreviewModal({
  items,
  index,
  onIndexChange,
  onClose,
}: MediaPreviewModalProps) {
  const rows = items.filter(item => item?.url);
  const safeIndex = Math.min(Math.max(index, 0), Math.max(rows.length - 1, 0));
  const item = rows[safeIndex];

  if (!item) return null;

  const prev = () => onIndexChange((safeIndex - 1 + rows.length) % rows.length);
  const next = () => onIndexChange((safeIndex + 1) % rows.length);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md">
      {/* Background click to close */}
      <div className="absolute inset-0 cursor-default" onClick={onClose} />

      <div className="relative w-full max-w-4xl overflow-hidden rounded-3xl bg-slate-900 p-2 shadow-2xl ring-1 ring-white/10 animate-in zoom-in-95 duration-200">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 z-10 cursor-pointer rounded-full bg-white/90 p-2 text-slate-800 shadow-lg backdrop-blur hover:bg-white active:scale-95 transition-all"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Media Player/Viewer */}
        <div className="flex min-h-[55vh] items-center justify-center rounded-2xl bg-black overflow-hidden">
          {item.type === 'video' || item.resourceType === 'video' ? (
            <video src={item.url} controls className="max-h-[75vh] max-w-full" autoPlay />
          ) : (
            <img
              src={item.url}
              alt={item.originalName ?? 'Ảnh chứng từ'}
              className="max-h-[75vh] max-w-full object-contain"
            />
          )}
        </div>

        {/* Carousel Navigation */}
        {rows.length > 1 && (
          <>
            <button
              type="button"
              onClick={prev}
              className="absolute left-4 top-1/2 -translate-y-1/2 cursor-pointer rounded-full bg-white/90 p-3 text-slate-800 shadow-md hover:bg-white active:scale-90 transition-all"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={next}
              className="absolute right-4 top-1/2 -translate-y-1/2 cursor-pointer rounded-full bg-white/90 p-3 text-slate-800 shadow-md hover:bg-white active:scale-90 transition-all"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}

        {/* Caption info */}
        <p className="mt-3.5 pb-2 text-center text-xs font-bold text-white/70 tracking-wide">
          {safeIndex + 1} / {rows.length} · {item.originalName ?? item.publicId ?? 'Ảnh chứng từ'}
        </p>
      </div>
    </div>
  );
}
