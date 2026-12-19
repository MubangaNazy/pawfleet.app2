import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, Lock } from 'lucide-react';
import SafetyCentre from '../../components/safety/SafetyCentre';

const SECTIONS = [
  { icon: Eye, title: 'Location sharing', desc: 'Owners can see where you are while you are online or on a job. It stops when you go offline or the job ends. The route of a finished walk is kept with that walk.' },
  { icon: Lock, title: 'Your ID and details', desc: 'Your NRC and application answers can only be seen by you and PawFleet admins.' },
];

export default function WalkerPrivacy() {
  const navigate = useNavigate();
  return (
    <div className="max-w-xl mx-auto pb-28">
      <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-surface-border px-4 py-3 flex items-center gap-3">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back"
          className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-surface-hover text-ink-secondary">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-extrabold text-ink leading-tight">Privacy & Safety</h1>
      </div>
      <div className="px-4 pt-5 space-y-4">
        {SECTIONS.map(({ icon: Icon, title, desc }) => (
          <div key={title} className="flex gap-4 p-4 bg-white border border-surface-border rounded-2xl">
            <div className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0" style={{ background: '#EBF5EF' }}>
              <Icon className="w-5 h-5" style={{ color: '#2B8A50' }} />
            </div>
            <div>
              <p className="text-sm font-bold text-ink">{title}</p>
              <p className="text-xs text-ink-muted mt-1 leading-relaxed">{desc}</p>
            </div>
          </div>
        ))}
        <SafetyCentre />
      </div>
    </div>
  );
}
