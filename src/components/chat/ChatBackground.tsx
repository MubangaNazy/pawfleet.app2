import { useRef, useState } from 'react';
import { Palette, X, Camera, Check } from 'lucide-react';
import { prepareImage } from '../../lib/image';

// Chat wallpaper, chosen per conversation and kept on this phone (localStorage), like WhatsApp's.

export interface ChatBg { id: string; label: string; css: React.CSSProperties }

const paw = (color: string) =>
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64' viewBox='0 0 64 64'%3E%3Cg fill='${encodeURIComponent(color)}'%3E%3Cellipse cx='22' cy='34' rx='5' ry='6'/%3E%3Cellipse cx='32' cy='28' rx='5' ry='6'/%3E%3Cellipse cx='42' cy='34' rx='5' ry='6'/%3E%3Cpath d='M32 38c-7 0-11 6-11 10 0 3 3 4 6 3 2-1 3-1 5-1s3 0 5 1c3 1 6 0 6-3 0-4-4-10-11-10z'/%3E%3C/g%3E%3C/svg%3E")`;

export const CHAT_BACKGROUNDS: ChatBg[] = [
  { id: 'default', label: 'Default', css: { background: '#F7FAF8' } },
  { id: 'mint',    label: 'Mint',    css: { background: '#E8F5EC' } },
  { id: 'paws',    label: 'Paws',    css: { backgroundColor: '#F1F8F3', backgroundImage: paw('#D3E9DA'), backgroundSize: '64px 64px' } },
  { id: 'sand',    label: 'Sand',    css: { background: '#FBF4EA' } },
  { id: 'sky',     label: 'Sky',     css: { background: '#EAF3FB' } },
  { id: 'blush',   label: 'Blush',   css: { background: '#FCEFF3' } },
  { id: 'forest',  label: 'Forest',  css: { backgroundColor: '#1B4332', backgroundImage: paw('#24563F'), backgroundSize: '64px 64px' } },
  { id: 'night',   label: 'Night',   css: { background: '#111827' } },
];
const DARK = new Set(['forest', 'night']);

const keyFor = (chatKey: string) => `pf_chat_bg:${chatKey}`;

function load(chatKey: string): { id: string; photo?: string } {
  try { const raw = localStorage.getItem(keyFor(chatKey)); return raw ? JSON.parse(raw) : { id: 'default' }; } catch { return { id: 'default' }; }
}

/** The chosen wallpaper for one conversation, and a button + sheet to change it. */
export function useChatBackground(chatKey: string) {
  const [choice, setChoice] = useState(() => load(chatKey));
  const [open, setOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const save = (c: { id: string; photo?: string }) => {
    setChoice(c);
    try { localStorage.setItem(keyFor(chatKey), JSON.stringify(c)); } catch { /* full or private mode */ }
  };

  const style: React.CSSProperties = choice.id === 'photo' && choice.photo
    ? { backgroundImage: `linear-gradient(rgba(255,255,255,0.55), rgba(255,255,255,0.55)), url(${choice.photo})`, backgroundSize: 'cover', backgroundPosition: 'center' }
    : (CHAT_BACKGROUNDS.find(b => b.id === choice.id) ?? CHAT_BACKGROUNDS[0]).css;
  const dark = DARK.has(choice.id);

  const button = (
    <button type="button" onClick={() => setOpen(true)} aria-label="Chat background"
      className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-surface-hover text-ink-secondary shrink-0">
      <Palette className="w-5 h-5" />
    </button>
  );

  const sheet = open ? (
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-end justify-center" onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div className="bg-white w-full max-w-lg rounded-t-3xl px-5 pt-4 space-y-4" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)' }}>
        <div className="flex items-center justify-between">
          <p className="text-base font-extrabold text-ink">Chat background</p>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-surface-hover"><X className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-4 gap-2.5">
          {CHAT_BACKGROUNDS.map(b => (
            <button key={b.id} type="button" onClick={() => { save({ id: b.id }); setOpen(false); }}
              className="relative h-20 rounded-2xl border-2 flex items-end justify-center pb-1.5 text-[10px] font-bold"
              style={{ ...b.css, borderColor: choice.id === b.id ? '#2B8A50' : '#E5E7EB', color: DARK.has(b.id) ? '#FFFFFF' : '#374151' }}>
              {choice.id === b.id && <Check className="absolute top-1.5 right-1.5 w-4 h-4" style={{ color: DARK.has(b.id) ? '#FFFFFF' : '#2B8A50' }} />}
              {b.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => fileRef.current?.click()}
          className="w-full h-12 rounded-2xl border-2 border-dashed border-[#DDE9E2] text-sm font-bold text-ink flex items-center justify-center gap-2">
          <Camera className="w-4 h-4 text-primary" /> Use my own photo
        </button>
        <input ref={fileRef} type="file" accept="image/*" className="hidden"
          onChange={async e => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            try { save({ id: 'photo', photo: await prepareImage(f, { maxDim: 1200, quality: 0.7, maxBytes: 250_000 }) }); setOpen(false); } catch { /* unreadable photo */ }
          }} />
        <p className="text-[11px] text-ink-muted text-center">Only you see this. It's saved on this phone for this chat.</p>
      </div>
    </div>
  ) : null;

  return { style, dark, button, sheet };
}
