import { motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

/**
 * Animated AlgoBot face — now interactive: pupils & head subtly track the
 * user's most recent tap/click anywhere on the screen, and the bot briefly
 * reacts with a randomized expression (surprised, happy, curious) so the
 * mascot feels alive on both web and Android.
 */
type Reaction = 'idle' | 'surprised' | 'happy' | 'curious';

export default function AlgoBotFace({ size = 28 }: { size?: number }) {
  const ref = useRef<SVGSVGElement | null>(null);
  // Pupil offset in SVG units (viewBox 0..64). Max ~2.4 so pupils stay inside eyes.
  const [look, setLook] = useState<{ x: number; y: number } | null>(null);
  // Head tilt in degrees toward last tap.
  const [tilt, setTilt] = useState(0);
  const [reaction, setReaction] = useState<Reaction>('idle');
  const reactTimer = useRef<number | null>(null);

  useEffect(() => {
    const handler = (e: PointerEvent) => {
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy) || 1;
      // Normalize then scale to pupil range.
      const nx = dx / dist;
      const ny = dy / dist;
      setLook({ x: nx * 2.2, y: ny * 1.6 });
      setTilt(Math.max(-6, Math.min(6, (dx / Math.max(window.innerWidth, 1)) * 12)));

      // Pick a reaction. If tap is *on* the bot, prefer 'happy'.
      const onBot = e.clientX >= rect.left && e.clientX <= rect.right &&
                    e.clientY >= rect.top && e.clientY <= rect.bottom;
      const next: Reaction = onBot
        ? 'happy'
        : (['surprised', 'curious', 'happy'] as Reaction[])[Math.floor(Math.random() * 3)];
      setReaction(next);
      if (reactTimer.current) window.clearTimeout(reactTimer.current);
      reactTimer.current = window.setTimeout(() => setReaction('idle'), 900);
    };
    window.addEventListener('pointerdown', handler, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handler);
      if (reactTimer.current) window.clearTimeout(reactTimer.current);
    };
  }, []);

  // Expression deltas
  const eyeScaleY = reaction === 'surprised' ? 1.35 : reaction === 'happy' ? 0.55 : 1;
  const eyeScaleX = reaction === 'surprised' ? 1.15 : 1;
  const smilePath =
    reaction === 'happy'   ? 'M22 41 Q32 50 42 41' :
    reaction === 'surprised' ? 'M28 44 Q32 41 36 44' : // small "o"
    reaction === 'curious' ? 'M24 43 Q32 45 40 43' :
                              'M24 42 Q32 47 40 42';
  const cheekOpacity = reaction === 'happy' ? 0.45 : 0.22;
  const pupilX = look?.x ?? 0;
  const pupilY = look?.y ?? 0;

  return (
    <motion.svg
      ref={ref}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      animate={{
        y: [0, -1.5, 0, 1, 0],
        rotate: tilt,
      }}
      transition={{
        y: { duration: 4, repeat: Infinity, ease: 'easeInOut' },
        rotate: { type: 'spring', stiffness: 120, damping: 14 },
      }}
      style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.25))' }}
    >
      {/* Antenna */}
      <line x1="32" y1="6" x2="32" y2="14" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity="0.95" />
      <motion.circle
        cx="32" cy="5" r="2.6"
        fill="currentColor"
        animate={{
          opacity: reaction === 'surprised' ? [1, 0.6, 1] : [0.5, 1, 0.5],
          scale: reaction === 'surprised' ? [1.3, 1.5, 1.3] : [0.85, 1.15, 0.85],
        }}
        transition={{ duration: reaction === 'surprised' ? 0.5 : 1.6, repeat: Infinity, ease: 'easeInOut' }}
      />

      {/* Ears */}
      <motion.g
        animate={{ scale: [1, 1.08, 1] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
        style={{ transformOrigin: '8px 33px', transformBox: 'fill-box' as any }}
      >
        <rect x="4" y="26" width="6" height="14" rx="2" fill="currentColor" opacity="0.22" />
        <rect x="4" y="26" width="6" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <motion.circle cx="7" cy="33" r="1.4" fill="currentColor"
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }} />
      </motion.g>
      <motion.g
        animate={{ scale: [1, 1.08, 1] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut', delay: 0.3 }}
        style={{ transformOrigin: '56px 33px', transformBox: 'fill-box' as any }}
      >
        <rect x="54" y="26" width="6" height="14" rx="2" fill="currentColor" opacity="0.22" />
        <rect x="54" y="26" width="6" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <motion.circle cx="57" cy="33" r="1.4" fill="currentColor"
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut', delay: 0.3 }} />
      </motion.g>

      {/* Head */}
      <rect x="10" y="14" width="44" height="38" rx="11" fill="currentColor" opacity="0.18" />
      <rect x="10" y="14" width="44" height="38" rx="11" fill="none" stroke="currentColor" strokeWidth="2.4" />

      {/* Cheek glow — brighter on happy */}
      <motion.circle cx="17" cy="38" r="3" fill="currentColor" animate={{ opacity: cheekOpacity }} transition={{ duration: 0.25 }} />
      <motion.circle cx="47" cy="38" r="3" fill="currentColor" animate={{ opacity: cheekOpacity }} transition={{ duration: 0.25 }} />

      {/* Eyes — blink unless reacting; reactions override shape */}
      <motion.g
        animate={
          reaction === 'idle'
            ? { scaleY: [1, 1, 0.08, 1, 1, 1, 0.08, 1], scaleX: 1 }
            : { scaleY: eyeScaleY, scaleX: eyeScaleX }
        }
        transition={
          reaction === 'idle'
            ? { duration: 4.2, repeat: Infinity, times: [0, 0.34, 0.38, 0.42, 0.6, 0.78, 0.82, 1], ease: 'easeInOut' }
            : { type: 'spring', stiffness: 240, damping: 16 }
        }
        style={{ transformOrigin: '32px 30px', transformBox: 'fill-box' as any }}
      >
        <ellipse cx="22" cy="30" rx="5.2" ry="6" fill="currentColor" />
        <ellipse cx="42" cy="30" rx="5.2" ry="6" fill="currentColor" />
      </motion.g>

      {/* Pupils — follow tap; idle wander when no tap yet */}
      <motion.g
        animate={look
          ? { x: pupilX, y: pupilY }
          : { x: [0, -2.2, 0, 2.2, 0, 0], y: 0 }
        }
        transition={look
          ? { type: 'spring', stiffness: 220, damping: 18 }
          : { duration: 5.5, repeat: Infinity, times: [0, 0.18, 0.36, 0.54, 0.72, 1], ease: 'easeInOut' }
        }
      >
        <circle cx="22" cy="30.5" r="1.9" fill="hsl(var(--background))" />
        <circle cx="42" cy="30.5" r="1.9" fill="hsl(var(--background))" />
        <circle cx="23" cy="29.4" r="0.7" fill="currentColor" opacity="0.9" />
        <circle cx="43" cy="29.4" r="0.7" fill="currentColor" opacity="0.9" />
      </motion.g>

      {/* Mouth — morphs with reaction */}
      <motion.path
        d={smilePath}
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        fill="none"
        animate={{ pathLength: reaction === 'idle' ? [0.85, 1, 0.85] : 1 }}
        transition={{ duration: reaction === 'idle' ? 3 : 0.3, repeat: reaction === 'idle' ? Infinity : 0, ease: 'easeInOut' }}
      />
    </motion.svg>
  );
}
