import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

/**
 * AlgoBot face: robotic LED-style square pupils that scan in all directions,
 * and a "birth / power-on" boot sequence on first mount — head materializes,
 * antenna ignites, eyes flicker online, then the bot settles into idle.
 */
type Phase = 'birth' | 'boot' | 'awake';

export default function AlgoBotFace({ size = 28 }: { size?: number }) {
  const [phase, setPhase] = useState<Phase>('birth');

  useEffect(() => {
    const t1 = setTimeout(() => setPhase('boot'), 700);   // chassis materialized
    const t2 = setTimeout(() => setPhase('awake'), 1900); // eyes online, fully alive
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  const awake = phase === 'awake';
  const booting = phase === 'boot';
  const birthing = phase === 'birth';

  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      // Birth: spawn from a tiny dot. Awake: gentle idle bob.
      initial={{ scale: 0, opacity: 0, rotate: -20 }}
      animate={
        awake
          ? { scale: 1, opacity: 1, rotate: [0, -3, 0, 3, 0], y: [0, -1.5, 0, 1, 0] }
          : booting
            ? { scale: [1.08, 0.96, 1.02, 1], opacity: 1, rotate: 0 }
            : { scale: [0, 0.4, 1.15, 1], opacity: [0, 0.4, 1, 1], rotate: [-20, 10, -4, 0] }
      }
      transition={
        awake
          ? { duration: 4, repeat: Infinity, ease: 'easeInOut' }
          : { duration: birthing ? 0.7 : 1.2, ease: 'easeOut' }
      }
      style={{ filter: 'drop-shadow(0 1px 3px hsl(var(--primary) / 0.45))' }}
    >
      <defs>
        <linearGradient id="bot-screen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="hsl(var(--background))" stopOpacity="0.95" />
          <stop offset="100%" stopColor="hsl(var(--background))" stopOpacity="0.7" />
        </linearGradient>
        <radialGradient id="bot-pupil-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="currentColor" stopOpacity="1" />
          <stop offset="60%" stopColor="currentColor" stopOpacity="0.9" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Antenna */}
      <line x1="32" y1="6" x2="32" y2="14" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity="0.95" />
      <motion.circle
        cx="32" cy="5" r="2.6"
        fill="currentColor"
        animate={
          awake
            ? { opacity: [0.5, 1, 0.5], scale: [0.85, 1.2, 0.85] }
            : booting
              ? { opacity: [0, 1, 0.3, 1, 0.6, 1], scale: [0.6, 1.3, 0.9, 1.2, 1, 1.1] } // ignition flicker
              : { opacity: 0, scale: 0.4 }
        }
        transition={awake ? { duration: 1.5, repeat: Infinity, ease: 'easeInOut' } : { duration: 1.2 }}
      />

      {/* Head chassis */}
      <rect x="10" y="14" width="44" height="38" rx="11" fill="currentColor" opacity="0.18" />
      <rect x="10" y="14" width="44" height="38" rx="11" fill="none" stroke="currentColor" strokeWidth="2.4" />

      {/* Bolts on the side — robotic detail */}
      <circle cx="11" cy="22" r="1" fill="currentColor" opacity="0.55" />
      <circle cx="11" cy="44" r="1" fill="currentColor" opacity="0.55" />
      <circle cx="53" cy="22" r="1" fill="currentColor" opacity="0.55" />
      <circle cx="53" cy="44" r="1" fill="currentColor" opacity="0.55" />

      {/* Eye SCREENS (rounded rects = mini displays) */}
      <rect x="16" y="25" width="13" height="11" rx="2.5" fill="url(#bot-screen)" stroke="currentColor" strokeWidth="1.2" />
      <rect x="35" y="25" width="13" height="11" rx="2.5" fill="url(#bot-screen)" stroke="currentColor" strokeWidth="1.2" />

      {/* Boot scanline sweep across each eye screen — only during boot */}
      {booting && (
        <>
          <motion.rect
            x="16" y="25" width="13" height="1.5" fill="currentColor" opacity="0.85"
            initial={{ y: 25 }}
            animate={{ y: [25, 36, 25] }}
            transition={{ duration: 0.8, repeat: 1, ease: 'linear' }}
          />
          <motion.rect
            x="35" y="25" width="13" height="1.5" fill="currentColor" opacity="0.85"
            initial={{ y: 25 }}
            animate={{ y: [25, 36, 25] }}
            transition={{ duration: 0.8, repeat: 1, ease: 'linear' }}
          />
        </>
      )}

      {/* PUPILS — square LED blocks with glow halo */}
      <motion.g
        animate={
          awake
            ? {
                // 8-direction patrol
                x: [0, -2.5, -1.8, 0, 1.8, 2.5, 1.8, 0, -1.8, 0],
                y: [0, 0, -1.5, -2, -1.5, 0, 1.5, 2, 1.5, 0],
              }
            : { x: 0, y: 0 }
        }
        transition={
          awake
            ? { duration: 7, repeat: Infinity, ease: 'easeInOut', times: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1] }
            : { duration: 0.4 }
        }
      >
        {/* glow halos */}
        <motion.circle
          cx="22.5" cy="30.5" r="3.2" fill="url(#bot-pupil-glow)"
          animate={awake ? { opacity: [0.5, 0.9, 0.5] } : booting ? { opacity: [0, 0.8, 0.2, 0.9] } : { opacity: 0 }}
          transition={awake ? { duration: 2, repeat: Infinity, ease: 'easeInOut' } : { duration: 1.2 }}
        />
        <motion.circle
          cx="41.5" cy="30.5" r="3.2" fill="url(#bot-pupil-glow)"
          animate={awake ? { opacity: [0.5, 0.9, 0.5] } : booting ? { opacity: [0, 0.8, 0.2, 0.9] } : { opacity: 0 }}
          transition={awake ? { duration: 2, repeat: Infinity, ease: 'easeInOut' } : { duration: 1.2 }}
        />
        {/* square LED pupils */}
        <motion.rect
          x="21" y="29" width="3" height="3" rx="0.6" fill="currentColor"
          animate={
            awake
              ? { opacity: [1, 1, 0.05, 1, 1, 1, 0.05, 1] }
              : booting
                ? { opacity: [0, 1, 0.1, 1, 0.4, 1] } // CRT-style boot flicker
                : { opacity: 0 }
          }
          transition={
            awake
              ? { duration: 4.2, repeat: Infinity, times: [0, 0.34, 0.38, 0.42, 0.6, 0.78, 0.82, 1] }
              : { duration: 1.2 }
          }
        />
        <motion.rect
          x="40" y="29" width="3" height="3" rx="0.6" fill="currentColor"
          animate={
            awake
              ? { opacity: [1, 1, 0.05, 1, 1, 1, 0.05, 1] }
              : booting
                ? { opacity: [0, 1, 0.1, 1, 0.4, 1] }
                : { opacity: 0 }
          }
          transition={
            awake
              ? { duration: 4.2, repeat: Infinity, times: [0, 0.34, 0.38, 0.42, 0.6, 0.78, 0.82, 1] }
              : { duration: 1.2 }
          }
        />
      </motion.g>

      {/* Mouth — flat speaker grill while booting, gentle smile when awake */}
      {!awake ? (
        <motion.g
          animate={booting ? { opacity: [0, 0.8, 1] } : { opacity: 0 }}
          transition={{ duration: 1.2 }}
        >
          <line x1="26" y1="43" x2="38" y2="43" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
          <line x1="26" y1="46" x2="38" y2="46" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.5" />
        </motion.g>
      ) : (
        <motion.path
          d="M24 42 Q32 47 40 42"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          fill="none"
          initial={{ pathLength: 0.4, opacity: 0.6 }}
          animate={{ pathLength: [0.85, 1, 0.85], opacity: 1 }}
          transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}
    </motion.svg>
  );
}
