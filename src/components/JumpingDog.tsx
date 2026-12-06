import { useEffect, useState } from 'react';

// Golden retriever for the loading screen, cut from the owner's splash GIF (public/splash/).
// dog-jump.webp plays once (1.2 s, leaps in from the left), then dog-idle.webp loops (panting, tail wag),
// so the dog never jumps in twice. Both have a see-through background.
const JUMP_MS = 1200;

export default function JumpingDog({ delay = 600 }: { delay?: number }) {
  const [stage, setStage] = useState<'wait' | 'jump' | 'idle'>('wait');
  useEffect(() => {
    ['/splash/dog-jump.webp', '/splash/dog-idle.webp'].forEach(src => { new Image().src = src; });
    const a = window.setTimeout(() => setStage('jump'), delay);
    const b = window.setTimeout(() => setStage('idle'), delay + JUMP_MS);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [delay]);

  return (
    <div aria-hidden style={{ width: 'min(390px, 100vw)', aspectRatio: '390 / 335', marginTop: -96, position: 'relative', pointerEvents: 'none' }}>
      {stage !== 'wait' && (
        <img key={stage} src={stage === 'jump' ? '/splash/dog-jump.webp' : '/splash/dog-idle.webp'} alt=""
          style={{ width: '100%', height: '100%', display: 'block' }} />
      )}
    </div>
  );
}
