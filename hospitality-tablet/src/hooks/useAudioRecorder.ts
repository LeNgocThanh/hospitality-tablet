import { useState, useRef, useCallback } from 'react';

export type RecordingState = 'idle' | 'recording' | 'processing';

export function useAudioRecorder() {
  const [state,     setState]     = useState<RecordingState>('idle');
  const [duration,  setDuration]  = useState(0);
  const mediaRef   = useRef<MediaRecorder | null>(null);
  const chunksRef  = useRef<Blob[]>([]);
  const timerRef   = useRef<number | null>(null);

  const start = useCallback(async (): Promise<boolean> => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
      chunksRef.current = [];

      mr.ondataavailable = e => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mr.start(100);
      mediaRef.current = mr;
      setState('recording');
      setDuration(0);

      timerRef.current = window.setInterval(() => {
        setDuration(d => d + 1);
      }, 1000);

      return true;
    } catch {
      return false;
    }
  }, []);

  const stop = useCallback((): Promise<Blob | null> => {
    return new Promise(resolve => {
      const mr = mediaRef.current;
      if (!mr || mr.state === 'inactive') { resolve(null); return; }

      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      setState('processing');

      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        mr.stream.getTracks().forEach(t => t.stop());
        mediaRef.current = null;
        setState('idle');
        setDuration(0);
        resolve(blob);
      };
      mr.stop();
    });
  }, []);

  const cancel = useCallback(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    mediaRef.current?.stream.getTracks().forEach(t => t.stop());
    mediaRef.current = null;
    chunksRef.current = [];
    setState('idle');
    setDuration(0);
  }, []);

  return { state, duration, start, stop, cancel };
}
