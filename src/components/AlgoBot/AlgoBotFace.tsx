import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

/**
 * Animated AlgoBot face: blinking eyes, pupils that look in all directions,
 * smile pulse, antenna glow. Plays a "wake-up from deep sleep" intro on mount.
 */
export default function AlgoBotFace({ size = 28 }: { size?: number }) {
  const [awake, setAwake] = useState(false);

  // Wake-up sequence: closed eyes → big yawn-stretch → settled awake
  useEffect(() => {
    const t = setTimeout(() => setAwake(true), 1700);
    return () => clearTimeout(t);
  }, []);

  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      // Wake-up: head droops, then a big stretch, then a gentle settle bob.
      initial={{ rotate: 18, y: 4, scale: 0.92 }}
      animate={
        awake
          ? { rotate: [0, -3, 0, 3, 0], y: [0, -1.5, 0, 1, 0], scale: 1 }
          : { rotate: [18, 18, -10, 0], y: [4, 4, -2, 0], scale: [0.92, 0.92, 1.08, 1] }
      }
      transition={
        awake
          ? { duration: 4, repeat: Infinity, ease: 'easeInOut' }
          : { duration: 1.7, times: [0, 0.55, 0.8, 1], ease: 'easeOut' }
      }
      style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.25))' }}
    >
      {/* Antenna */}
      <line x1="32" y1="6" x2="32" y2="14" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity="0.95" />
      <motion.circle
        cx="32" cy="5" r="2.6"
        fill="currentColor"
        initial={{ opacity: 0.2, scale: 0.6 }}
        animate={awake ? { opacity: [0.5, 1, 0.5], scale: [0.85, 1.15, 0.85] } : { opacity: [0.2, 0.2, 1], scale: [0.6, 0.6, 1.3, 1] }}
        transition={awake ? { duration: 1.6, repeat: Infinity, ease: 'easeInOut' } : { duration: 1.7, ease: 'easeOut' }}
      />

      {/* Head */}
      <rect x="10" y="14" width="44" height="38" rx="11" fill="currentColor" opacity="0.18" />
      <rect x="10" y="14" width="44" height="38" rx="11" fill="none" stroke="currentColor" strokeWidth="2.4" />

      {/* Cheek glow */}
      <circle cx="17" cy="38" r="3" fill="currentColor" opacity="0.22" />
      <circle cx="47" cy="38" r="3" fill="currentColor" opacity="0.22" />

      {/* Eye whites — blink (and start fully shut while sleeping) */}
      <motion.g
        initial={{ scaleY: 0.06 }}
        animate={
          awake
            ? { scaleY: [1, 1, 0.08, 1, 1, 1, 0.08, 1] }
            : { scaleY: [0.06, 0.06, 0.4, 1] }
        }
        transition={
          awake
            ? { duration: 4.2, repeat: Infinity, times: [0, 0.34, 0.38, 0.42, 0.6, 0.78, 0.82, 1], ease: 'easeInOut' }
            : { duration: 1.7, times: [0, 0.5, 0.75, 1], ease: 'easeOut' }
        }
        style={{ transformOrigin: '32px 30px', transformBox: 'fill-box' as any }}
      >
        <ellipse cx="22" cy="30" rx="5.2" ry="6" fill="currentColor" />
        <ellipse cx="42" cy="30" rx="5.2" ry="6" fill="currentColor" />
      </motion.g>

      {/* Pupils — small, dart in 8 directions like looking around */}
      <motion.g
        initial={{ x: 0, y: 0 }}
        animate={
          awake
            ? {
                x: [0, -2.4, -1.7, 0, 1.7, 2.4, 1.7, 0, -1.7, 0],
                y: [0, 0, -1.7, -2.4, -1.7, 0, 1.7, 2.4, 1.7, 0],
              }
            : { x: 0, y: 0 }
        }
        transition={
          awake
            ? { duration: 7, repeat: Infinity, ease: 'easeInOut', times: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1] }
            : { duration: 0.4 }
        }
      >
        <circle cx="22" cy="30.5" r="1.2" fill="hsl(var(--background))" />
        <circle cx="42" cy="30.5" r="1.2" fill="hsl(var(--background))" />
        {/* Tiny sparkle */}
        <circle cx="22.5" cy="30" r="0.4" fill="currentColor" opacity="0.85" />
        <circle cx="42.5" cy="30" r="0.4" fill="currentColor" opacity="0.85" />
      </motion.g>

      {/* Smile — flat while sleeping, gentle pulse once awake */}
      <motion.path
        d="M24 42 Q32 47 40 42"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        fill="none"
        initial={{ pathLength: 0.4, opacity: 0.5 }}
        animate={awake ? { pathLength: [0.85, 1, 0.85], opacity: 1 } : { pathLength: [0.4, 0.5, 1], opacity: [0.5, 0.7, 1] }}
        transition={awake ? { duration: 3, repeat: Infinity, ease: 'easeInOut' } : { duration: 1.7, ease: 'easeOut' }}
      />
    </motion.svg>
  );
}
