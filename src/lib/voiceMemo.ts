// Voice memos for the pet journal: record with the phone's microphone, upload to the journal-audio bucket.
import { useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';

export const MAX_MEMO_SECONDS = 180;

/** The best audio format this phone/browser can record (iPhone: mp4, Android/Chrome: webm). */
function pickMime(): { mime: string; ext: string } {
  const R = typeof MediaRecorder !== 'undefined' ? MediaRecorder : null;
  const options = [
    { mime: 'audio/webm;codecs=opus', ext: 'webm' }, { mime: 'audio/webm', ext: 'webm' },
    { mime: 'audio/mp4', ext: 'm4a' }, { mime: 'audio/aac', ext: 'aac' }, { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
  ];
  return options.find(o => R?.isTypeSupported?.(o.mime)) ?? { mime: '', ext: 'webm' };
}

export const recordingSupported = () =>
  typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

export function useVoiceRecorder() {
  const [state, setState] = useState<'idle' | 'recording' | 'done'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const fmt = useRef(pickMime());

  const cleanup = () => {
    window.clearInterval(timer.current);
    stream.current?.getTracks().forEach(t => t.stop());
    stream.current = null;
  };
  useEffect(() => () => { cleanup(); if (url) URL.revokeObjectURL(url); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    setError('');
    if (!recordingSupported()) { setError('This phone cannot record audio in the app.'); return; }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError('Microphone access was blocked. Allow the microphone for PawFleet in your phone settings and try again.');
      return;
    }
    const chunks: BlobPart[] = [];
    const r = fmt.current.mime ? new MediaRecorder(stream.current, { mimeType: fmt.current.mime }) : new MediaRecorder(stream.current);
    r.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      const b = new Blob(chunks, { type: r.mimeType || fmt.current.mime || 'audio/webm' });
      setBlob(b);
      setUrl(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(b); });
      setState('done');
      cleanup();
    };
    rec.current = r;
    r.start(1000);
    setSeconds(0);
    setState('recording');
    const began = Date.now();
    timer.current = window.setInterval(() => {
      const s = Math.floor((Date.now() - began) / 1000);
      setSeconds(s);
      if (s >= MAX_MEMO_SECONDS) stop();
    }, 250);
  };

  const stop = () => { if (rec.current && rec.current.state !== 'inactive') rec.current.stop(); };
  const reset = () => { cleanup(); setBlob(null); if (url) URL.revokeObjectURL(url); setUrl(''); setSeconds(0); setState('idle'); };

  return { state, seconds, blob, url, error, start, stop, reset, ext: fmt.current.ext };
}

export async function uploadVoiceMemo(ownerId: string, entryId: string, blob: Blob, ext: string): Promise<string | null> {
  const path = `${ownerId}/${entryId}.${ext}`;
  const { error } = await supabase.storage.from('journal-audio').upload(path, blob, { contentType: blob.type || 'audio/webm', upsert: false, cacheControl: '31536000' });
  if (error) { console.error('voice memo upload:', error); return null; }
  return supabase.storage.from('journal-audio').getPublicUrl(path).data.publicUrl;
}

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
