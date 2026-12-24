import { motion, AnimatePresence } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

/**
 * Animated AlgoBot face — interactive mascot.
 *
 * Reactions are deliberately exaggerated and bouncy so taps and scrolls feel
 * *playful*: the head squashes & wobbles, eyes scale dramatically, antenna
 * pings, ears flap, sparkles burst from the bot when tapped on, and the
 * eyes/ears react to scroll direction so the bot feels alive while you read.
 */
type Reaction = 'idle' | 'surprised' | 'happy' | 'curious' | 'bounce' | 'dizzy';

/** Idle movement plays twice after appearing or reacting, then rests. Endless loops here redrew
 *  every screen at full frame rate, once per bot message in the chat. */
const IDLE_REPEATS = 1;

export default function AlgoBotFace({ size = 28 }: { size?: number }) {
  const ref = useRef<SVGSVGElement | null>(null);
  const [look, setLook] = useState<{ x: number; y: number } | null>(null);
  const [tilt, setTilt] = useState(0);
  const [reaction, setReaction] = useState<Reaction>('idle');
  // Burst counter — incrementing the key replays the sparkle burst.
  const [burst, setBurst] = useState(0);
  // Per-tap bounce key replays the squash/stretch sequence reliably.
  const [bounceKey, setBounceKey] = useState(0);
  const reactTimer = useRef<number | null>(null);
  const scrollTimer = useRef<number | null>(null);
  const lastScrollY = useRef<number>(typeof window !== 'undefined' ? window.scrollY : 0);
  const scrollDir = useRef(0);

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
      const nx = dx / dist;
      const ny = dy / dist;
      setLook({ x: nx * 2.4, y: ny * 1.8 });
      setTilt(Math.max(-10, Math.min(10, (dx / Math.max(window.innerWidth, 1)) * 18)));

      const onBot = e.clientX >= rect.left && e.clientX <= rect.right &&
                    e.clientY >= rect.top && e.clientY <= rect.bottom;

      let next: Reaction;
      if (onBot) {
        // Direct tap on the bot — alternate between bounce and happy for variety.
        next = Math.random() < 0.5 ? 'bounce' : 'happy';
        setBurst((b) => b + 1);
        setBounceKey((b) => b + 1);
      } else {
        next = (['surprised', 'curious', 'happy'] as Reaction[])[Math.floor(Math.random() * 3)];
      }
      setReaction(next);
      if (reactTimer.current) window.clearTimeout(reactTimer.current);
      reactTimer.current = window.setTimeout(() => setReaction('idle'), next === 'bounce' ? 1100 : 950);
    };
    window.addEventListener('pointerdown', handler, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handler);
      if (reactTimer.current) window.clearTimeout(reactTimer.current);
    };
  }, []);

  // Scroll reactions — eyes follow scroll direction, ears flap, brief 'curious'.
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const dy = y - lastScrollY.current;
      lastScrollY.current = y;
      if (Math.abs(dy) < 2) return;
      const dir = Math.sign(dy); // +1 down, -1 up
      if (dir !== scrollDir.current) { // not on every scroll frame
        scrollDir.current = dir;
        setLook({ x: 0, y: dir * 1.8 });
        setTilt(dir * 4);
        setReaction('curious');
      }
      if (scrollTimer.current) window.clearTimeout(scrollTimer.current);
      scrollTimer.current = window.setTimeout(() => {
        scrollDir.current = 0;
        setReaction('idle');
        setTilt(0);
        setLook(null);
      }, 380);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (scrollTimer.current) window.clearTimeout(scrollTimer.current);
    };
  }, []);

  // Expression deltas
  const eyeScaleY =
    reaction === 'surprised' ? 1.5 :
    reaction === 'happy'     ? 0.45 :
    reaction === 'bounce'    ? 0.35 :
    reaction === 'dizzy'     ? 1.1 : 1;
  const eyeScaleX =
    reaction === 'surprised' ? 1.25 :
    reaction === 'bounce'    ? 1.1 : 1;
  const smilePath =
    reaction === 'happy'     ? 'M20 40 Q32 52 44 40' :
    reaction === 'bounce'    ? 'M19 39 Q32 54 45 39' :
    reaction === 'surprised' ? 'M27 43 Q32 39 37 43 Q32 47 27 43' :
    reaction === 'curious'   ? 'M24 43 Q32 45 40 43' :
    reaction === 'dizzy'     ? 'M22 44 Q28 41 32 44 T42 44' :
                                'M24 42 Q32 47 40 42';
  const cheekOpacity = (reaction === 'happy' || reaction === 'bounce') ? 0.55 : 0.22;

  return (
    <motion.svg
      ref={ref}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      // Stack continuous float (y) with per-tap squash/stretch (scaleX/scaleY)
      // via a keyed re-mount so the bounce replays cleanly each tap.
      key={bounceKey}
      animate={{
        y: reaction === 'bounce' ? [0, -6, 2, -2, 0] : [0, -1.5, 0, 1, 0],
        rotate: reaction === 'bounce' ? [tilt, tilt - 14, tilt + 12, tilt - 6, tilt] : tilt,
        scaleX: reaction === 'bounce' ? [1, 1.18, 0.9, 1.05, 1] : 1,
        scaleY: reaction === 'bounce' ? [1, 0.82, 1.15, 0.95, 1] : 1,
      }}
      transition={{
        y: reaction === 'bounce'
          ? { duration: 0.7, ease: [0.34, 1.56, 0.64, 1] }
          : { duration: 4, repeat: IDLE_REPEATS, ease: 'easeInOut' },
        rotate: reaction === 'bounce'
          ? { duration: 0.7, ease: 'easeOut' }
          : { type: 'spring', stiffness: 140, damping: 12 },
        scaleX: { duration: 0.7, ease: [0.34, 1.56, 0.64, 1] },
        scaleY: { duration: 0.7, ease: [0.34, 1.56, 0.64, 1] },
      }}
      style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.25))', overflow: 'visible' }}
    >
      {/* Antenna */}
      <line x1="32" y1="6" x2="32" y2="14" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity="0.95" />
      <motion.circle
        cx="32" cy="5" r="2.6"
        fill="currentColor"
        animate={{
          opacity: reaction === 'surprised' || reaction === 'bounce' ? [1, 0.55, 1] : [0.5, 1, 0.5],
          scale: reaction === 'bounce' ? [1.4, 1.9, 1.2, 1.6, 1.3]
                : reaction === 'surprised' ? [1.3, 1.6, 1.3]
                : [0.85, 1.15, 0.85],
        }}
        transition={{
          duration: reaction === 'bounce' ? 0.7 : reaction === 'surprised' ? 0.5 : 1.6,
          repeat: reaction === 'bounce' ? 0 : IDLE_REPEATS,
          ease: 'easeInOut',
        }}
      />

      {/* Antenna ping ring on bounce */}
      <AnimatePresence>
        {reaction === 'bounce' && (
          <motion.circle
            key={`antring-${bounceKey}`}
            cx="32" cy="5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            initial={{ r: 2.6, opacity: 0.9 }}
            animate={{ r: 10, opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>

      {/* Ears — flap harder on bounce/surprised */}
      <motion.g
        animate={{
          scale: reaction === 'bounce' ? [1, 1.25, 0.9, 1.15, 1] : [1, 1.08, 1],
          rotate: reaction === 'bounce' ? [0, -12, 8, -4, 0] : 0,
        }}
        transition={{
          duration: reaction === 'bounce' ? 0.65 : 1.8,
          repeat: reaction === 'bounce' ? 0 : IDLE_REPEATS,
          ease: 'easeInOut',
        }}
        style={{ transformOrigin: '8px 33px', transformBox: 'fill-box' as any }}
      >
        <rect x="4" y="26" width="6" height="14" rx="2" fill="currentColor" opacity="0.22" />
        <rect x="4" y="26" width="6" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <motion.circle cx="7" cy="33" r="1.4" fill="currentColor"
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 1.4, repeat: IDLE_REPEATS, ease: 'easeInOut' }} />
      </motion.g>
      <motion.g
        animate={{
          scale: reaction === 'bounce' ? [1, 1.25, 0.9, 1.15, 1] : [1, 1.08, 1],
          rotate: reaction === 'bounce' ? [0, 12, -8, 4, 0] : 0,
        }}
        transition={{
          duration: reaction === 'bounce' ? 0.65 : 1.8,
          repeat: reaction === 'bounce' ? 0 : IDLE_REPEATS,
          ease: 'easeInOut',
          delay: reaction === 'bounce' ? 0 : 0.3,
        }}
        style={{ transformOrigin: '56px 33px', transformBox: 'fill-box' as any }}
      >
        <rect x="54" y="26" width="6" height="14" rx="2" fill="currentColor" opacity="0.22" />
        <rect x="54" y="26" width="6" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <motion.circle cx="57" cy="33" r="1.4" fill="currentColor"
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 1.4, repeat: IDLE_REPEATS, ease: 'easeInOut', delay: 0.3 }} />
      </motion.g>

      {/* Head */}
      <rect x="10" y="14" width="44" height="38" rx="11" fill="currentColor" opacity="0.18" />
      <rect x="10" y="14" width="44" height="38" rx="11" fill="none" stroke="currentColor" strokeWidth="2.4" />

      {/* Cheek glow — brighter on happy/bounce */}
      <motion.circle cx="17" cy="38" r="3.2" fill="currentColor" animate={{ opacity: cheekOpacity }} transition={{ duration: 0.25 }} />
      <motion.circle cx="47" cy="38" r="3.2" fill="currentColor" animate={{ opacity: cheekOpacity }} transition={{ duration: 0.25 }} />

      {/* Eyes — blink unless reacting; reactions override shape, look offsets the group */}
      <motion.g
        animate={
          reaction === 'idle'
            ? { scaleY: [1, 1, 0.08, 1, 1, 1, 0.08, 1], scaleX: 1, x: 0, y: 0 }
            : { scaleY: eyeScaleY, scaleX: eyeScaleX, x: (look?.x ?? 0) * 0.4, y: (look?.y ?? 0) * 0.4 }
        }
        transition={
          reaction === 'idle'
            ? { duration: 4.2, repeat: IDLE_REPEATS, times: [0, 0.34, 0.38, 0.42, 0.6, 0.78, 0.82, 1], ease: 'easeInOut' }
            : { type: 'spring', stiffness: 260, damping: 15 }
        }
        style={{ transformOrigin: '32px 30px', transformBox: 'fill-box' as any }}
      >
        <ellipse cx="22" cy="30" rx="5.2" ry="6" fill="currentColor" />
        <ellipse cx="42" cy="30" rx="5.2" ry="6" fill="currentColor" />
      </motion.g>

      {/* Mouth — morphs with reaction */}
      <motion.path
        d={smilePath}
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill={reaction === 'surprised' ? 'currentColor' : 'none'}
        animate={{ pathLength: reaction === 'idle' ? [0.85, 1, 0.85] : 1 }}
        transition={{ duration: reaction === 'idle' ? 3 : 0.3, repeat: reaction === 'idle' ? IDLE_REPEATS : 0, ease: 'easeInOut' }}
      />

      {/* Sparkle burst — replays every time `burst` increments. Eight little
          stars fly out in a ring when the bot is tapped directly. */}
      <AnimatePresence>
        {burst > 0 && (reaction === 'bounce' || reaction === 'happy') && (
          <g key={`burst-${burst}`}>
            {Array.from({ length: 8 }).map((_, i) => {
              const angle = (i / 8) * Math.PI * 2;
              const dx = Math.cos(angle) * 22;
              const dy = Math.sin(angle) * 22;
              return (
                <motion.circle
                  key={i}
                  cx={32}
                  cy={32}
                  r={1.6}
                  fill="currentColor"
                  initial={{ opacity: 0.95, x: 0, y: 0, scale: 0.6 }}
                  animate={{ opacity: 0, x: dx, y: dy, scale: 1.2 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.7, ease: 'easeOut' }}
                />
              );
            })}
          </g>
        )}
      </AnimatePresence>
    </motion.svg>
  );
}
