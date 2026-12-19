import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Shield } from 'lucide-react';
import SafetyCentre from '../../components/safety/SafetyCentre';

export default function PrivacySafety() {
  const navigate = useNavigate();
  return (
    <div className="max-w-2xl mx-auto pb-28">
      <div className="sticky top-0 z-10 bg-white border-b border-surface-border px-4 py-3 flex items-center gap-3">
        <button onClick={() => navigate(-1)} aria-label="Back" className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-surface-hover text-ink-secondary">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-bold text-ink flex-1">Privacy & Safety</h1>
      </div>
      <div className="px-4 pt-4 space-y-4">
        <div className="rounded-2xl p-4" style={{ background: 'linear-gradient(135deg, #1B4332, #2B8A50)' }}>
          <div className="flex items-center gap-2 mb-2">
            <Shield className="w-5 h-5 text-white" />
            <p className="font-bold text-white text-sm">Your safety matters</p>
          </div>
          <p className="text-white/80 text-xs leading-relaxed">Our team approves every walker before they can take a job. If something feels wrong, report it here or call us.</p>
        </div>
        <SafetyCentre />
      </div>
    </div>
  );
}
