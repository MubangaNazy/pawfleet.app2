import type { Dog } from '../../types';

type Sex = Dog['sex'];
type Steril = Dog['sterilised'];

/** Male / female, then spayed or neutered? Used when adding a pet and on the pet's profile. */
export default function SexFields({ sex, sterilised, onChange, required = true }: {
  sex: Sex; sterilised: Steril; onChange: (v: { sex: Sex; sterilised: Steril }) => void; required?: boolean;
}) {
  const word = sex === 'female' ? 'spayed' : sex === 'male' ? 'neutered' : 'spayed / neutered';
  const pill = (on: boolean) => `flex-1 h-11 rounded-xl border-2 text-sm font-bold transition-all ${on ? 'text-white border-transparent' : 'bg-white text-ink border-surface-border'}`;
  return (
    <div className="space-y-3">
      <div>
        <label className="block text-sm font-medium text-ink-secondary mb-1.5">
          Sex {required && <span className="text-danger">*</span>}
        </label>
        <div className="flex gap-2">
          {([['male', '♂ Male'], ['female', '♀ Female']] as const).map(([v, label]) => (
            <button key={v} type="button" onClick={() => onChange({ sex: v, sterilised })}
              className={pill(sex === v)} style={sex === v ? { background: v === 'female' ? '#BE185D' : '#1D4ED8' } : undefined}>{label}</button>
          ))}
        </div>
      </div>
      {sex && (
        <div>
          <label className="block text-sm font-medium text-ink-secondary mb-1.5">Is {sex === 'female' ? 'she' : 'he'} {word}?</label>
          <div className="flex gap-2">
            {([['yes', 'Yes'], ['no', 'No'], ['unknown', 'Not sure']] as const).map(([v, label]) => (
              <button key={v} type="button" onClick={() => onChange({ sex, sterilised: v })}
                className={pill(sterilised === v)} style={sterilised === v ? { background: '#1B4332' } : undefined}>{label}</button>
            ))}
          </div>
          <p className="text-[11px] text-ink-muted mt-1.5">
            {sex === 'female'
              ? (sterilised === 'yes' ? 'No heat or pregnancy tracking needed.' : 'We’ll help you track her heat cycles and any pregnancy.')
              : (sterilised === 'yes' ? 'Thanks. Nothing extra to track.' : 'Walkers will be told he’s an intact male.')}
          </p>
        </div>
      )}
    </div>
  );
}
