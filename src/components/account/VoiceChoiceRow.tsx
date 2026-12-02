import { useState } from 'react';
import { Volume2 } from 'lucide-react';
import { getVoiceGender, setVoiceGender, speak, voiceSupported, type VoiceGender } from '../../lib/voice';

/** Profile setting: a woman's or a man's voice for spoken walk directions. */
export default function VoiceChoiceRow() {
  const [g, setG] = useState<VoiceGender>(getVoiceGender);
  if (!voiceSupported()) return null;
  const choose = (v: VoiceGender) => {
    setG(v);
    setVoiceGender(v);
    speak("Hi, I'll guide your walks.");
  };
  return (
    <div className="bg-white rounded-2xl border border-surface-border p-4">
      <div className="flex items-center gap-3 mb-3">
        <Volume2 className="w-5 h-5 text-ink-secondary shrink-0" />
        <div className="flex-1">
          <p className="text-sm font-semibold text-ink">Walk voice</p>
          <p className="text-[11px] text-ink-muted">Used for spoken directions during walks</p>
        </div>
        <button type="button" onClick={() => speak('Turn left in fifty metres.')} className="text-xs font-bold text-primary">Test</button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {([['female', "Woman's voice"], ['male', "Man's voice"]] as const).map(([v, label]) => (
          <button key={v} type="button" onClick={() => choose(v)}
            className={`h-10 rounded-xl text-sm font-bold border-2 ${g === v ? 'text-white border-transparent' : 'bg-white text-ink border-surface-border'}`}
            style={g === v ? { background: '#1B4332' } : undefined}>{label}</button>
        ))}
      </div>
    </div>
  );
}
