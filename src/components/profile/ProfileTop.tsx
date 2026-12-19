import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { isBlocked } from '../../lib/safety';
import { Pencil, MoreVertical, Plus, MapPin, Star, Dog as DogIcon, ArrowRight } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useMyLocation } from '../../hooks/useMyLocation';
import { haversineKm } from '../../lib/geo';
import { isGroomer } from '../../lib/providers';
import type { User } from '../../types';
import { useProviderRatings } from '../../lib/providerRatings';

const DARK = '#1B4332';

/**
 * Top of the owner's Profile (from the owner's reference design): greeting card, "Your pets" cards
 * (the first one dark, the rest white) and "Pet care nearby" with quick service buttons.
 */
export default function ProfileTop({ onEdit }: { onEdit: () => void }) {
  const { currentUser, data } = useApp();
  const providerRating = useProviderRatings(data.walks);
  const navigate = useNavigate();
  const loc = useMyLocation(true);
  const pets = data.dogs.filter(d => d.ownerId === currentUser?.id);
  const first = currentUser?.name?.split(' ')[0] ?? 'there';
  const initials = currentUser?.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() || '?';

  // Nearest PawFleet vet clinic and groomer (approved, with a location set).
  const nearby = useMemo(() => {
    const withKm = (u: User) => ({
      u, km: loc.pos && u.serviceLat != null && u.serviceLng != null ? haversineKm(loc.pos, [u.serviceLat, u.serviceLng]) : null,
    });
    const nearest = (list: User[]) => list.map(withKm).sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9))[0];
    const out: { kind: 'vet' | 'groom'; u: User; km: number | null; rating: number | null }[] = [];
    const ratingOf = (id: string) => providerRating(id).avg;
    const vet = nearest(data.users.filter(u => u.role === 'vet' && !isBlocked(u.id)));
    if (vet) out.push({ kind: 'vet', ...vet, rating: ratingOf(vet.u.id) });
    const groom = nearest(data.users.filter(u => isGroomer(u)));
    if (groom) out.push({ kind: 'groom', ...groom, rating: ratingOf(groom.u.id) });
    return out;
  }, [data.users, data.walks, loc.pos, providerRating]);

  const SERVICES = {
    vet: [
      { label: 'Checkup', to: '/owner/vet-booking' },
      { label: 'Vaccines', to: '/owner/vet-booking' },
      { label: 'Teeth', to: '/owner/vet-booking' },
      { label: 'Deworming', to: '/owner/vet-booking' },
    ],
    groom: [
      { label: 'Bathing', to: '/owner/grooming' },
      { label: 'Nail trim', to: '/owner/grooming' },
      { label: 'Full groom', to: '/owner/grooming' },
      { label: 'Walk', to: '/owner/request' },
    ],
  };

  return (
    <div className="space-y-5">
      <h1 className="text-lg font-extrabold text-ink text-center">Profile</h1>

      {/* Greeting card */}
      <div className="flex items-center gap-3 bg-white rounded-full p-2 pr-3 shadow-[0_8px_24px_rgba(27,67,50,0.08)] border border-[#E3EFE8]">
        <div className="w-[60px] h-[60px] rounded-full overflow-hidden shrink-0 flex items-center justify-center text-lg font-extrabold text-white" style={{ background: DARK }}>
          {currentUser?.imageUrl ? <img src={currentUser.imageUrl} alt="" className="w-full h-full object-cover" /> : initials}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[17px] font-extrabold text-ink truncate">Hi, {first}</p>
          <p className="text-xs text-ink-muted truncate">{currentUser?.email || currentUser?.phone}</p>
        </div>
        <button type="button" onClick={onEdit} aria-label="Edit profile"
          className="w-10 h-10 rounded-full bg-[#EBF5EF] flex items-center justify-center shrink-0"><Pencil className="w-4 h-4 text-[#1B4332]" /></button>
      </div>

      {/* Your pets */}
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <p className="text-base font-extrabold text-ink">Your pets</p>
          <button type="button" onClick={() => navigate('/owner/dogs')} className="text-xs font-semibold text-ink-muted">See all</button>
        </div>
        <div className="flex gap-3 overflow-x-auto -mx-4 px-4 pb-1 scrollbar-none snap-x">
          {pets.map((p, i) => {
            const dark = i === 0;
            return (
              <button key={p.id} type="button" onClick={() => navigate(`/owner/dogs/${p.id}`)}
                className={`snap-start shrink-0 w-[160px] rounded-[26px] p-3.5 text-left transition-transform active:scale-[0.98] ${dark ? 'text-white' : 'bg-white border border-[#E3EFE8] text-ink'}`}
                style={dark ? { background: DARK, boxShadow: '0 12px 28px rgba(27,67,50,0.28)' } : undefined}>
                <div className="flex items-start justify-between">
                  <div className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center ${dark ? 'bg-white/15 ring-2 ring-[#E9C46A]' : 'bg-[#EBF5EF]'}`}>
                    {p.imageUrl ? <img src={p.imageUrl} alt="" className="w-full h-full object-cover" /> : <DogIcon className={`w-6 h-6 ${dark ? 'text-white' : 'text-[#2B8A50]'}`} />}
                  </div>
                  <MoreVertical className={`w-4 h-4 ${dark ? 'text-white/70' : 'text-ink-muted'}`} />
                </div>
                <p className="mt-3 text-[15px] font-extrabold truncate">{p.name}</p>
                <p className={`text-[11px] leading-snug line-clamp-2 ${dark ? 'text-white/65' : 'text-ink-muted'}`}>{p.breed || 'Mixed breed'}</p>
              </button>
            );
          })}
          <button type="button" onClick={() => navigate('/owner/dogs?add=1')}
            className="snap-start shrink-0 w-[120px] rounded-[26px] border-2 border-dashed border-[#B7DCC6] flex flex-col items-center justify-center gap-2 text-[#2B8A50]">
            <span className="w-11 h-11 rounded-full bg-[#EBF5EF] flex items-center justify-center"><Plus className="w-5 h-5" /></span>
            <span className="text-xs font-bold">Add a pet</span>
          </button>
        </div>
      </div>

      {/* Pet care nearby */}
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <p className="text-base font-extrabold text-ink">Pet care nearby</p>
          <button type="button" onClick={() => navigate('/owner/vet-booking')} className="text-xs font-semibold text-ink-muted">See all</button>
        </div>
        {nearby.length === 0 ? (
          <button type="button" onClick={() => navigate('/owner/vet-booking')}
            className="w-full rounded-[26px] p-4 text-left text-white flex items-center gap-3" style={{ background: 'linear-gradient(135deg,#2D6A4F,#1B4332)' }}>
            <MapPin className="w-5 h-5" /> <span className="flex-1 text-sm font-bold">Find vet clinics near you</span> <ArrowRight className="w-4 h-4" />
          </button>
        ) : (
          <div className="space-y-3">
            {nearby.map(({ kind, u, km, rating }) => (
              <div key={u.id} className="rounded-[26px] p-3 text-white"
                style={{ background: kind === 'vet' ? 'linear-gradient(135deg,#0F766E,#115E59)' : 'linear-gradient(135deg,#2D6A4F,#1B4332)' }}>
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full overflow-hidden bg-white/15 flex items-center justify-center text-xl shrink-0 ring-2 ring-white/30">
                    {u.imageUrl ? <img src={u.imageUrl} alt="" className="w-full h-full object-cover" /> : kind === 'vet' ? '🏥' : '✂️'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-extrabold truncate">{u.businessName || u.name}</p>
                    <p className="text-[11px] text-white/75 flex items-center gap-2">
                      <span className="flex items-center gap-0.5"><MapPin className="w-3 h-3" />{km != null ? `${km < 10 ? km.toFixed(1) : Math.round(km)} km` : kind === 'vet' ? 'Vet clinic' : 'Groomer'}</span>
                      {rating != null && <span className="flex items-center gap-0.5"><Star className="w-3 h-3 fill-current text-[#E9C46A]" />{rating}</span>}
                    </p>
                  </div>
                  <button type="button" aria-label="More" onClick={() => navigate(kind === 'vet' ? '/owner/vet-booking' : '/owner/grooming')}
                    className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10"><MoreVertical className="w-4 h-4" /></button>
                </div>
                <div className="flex gap-2 mt-3 overflow-x-auto scrollbar-none">
                  {SERVICES[kind].map(s => (
                    <button key={s.label} type="button" onClick={() => navigate(s.to)}
                      className="shrink-0 h-10 px-4 rounded-full border border-white/40 text-[13px] font-semibold text-white hover:bg-white/10 active:scale-95">{s.label}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
