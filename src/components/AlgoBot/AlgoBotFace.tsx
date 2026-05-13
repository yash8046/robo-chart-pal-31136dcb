import { motion } from 'framer-motion';

/**
 * Animated AlgoBot face (v1 design, exact): blinking oval eyes, darting pupils,
 * smile pulse, antenna glow, cheek glow — plus animated side ears (speakers).
 * Pure SVG + framer-motion, no asset downloads.
 */
export default function AlgoBotFace({ size = 28 }: { size?: number }) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      animate={{ y: [0, -1.5, 0, 1, 0], rotate: [0, -3, 0, 3, 0] }}
      transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
      style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.25))' }}
    >
      {/* Antenna */}
      <line x1="32" y1="6" x2="32" y2="14" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity="0.95" />
      <motion.circle
        cx="32" cy="5" r="2.6"
        fill="currentColor"
        animate={{ opacity: [0.5, 1, 0.5], scale: [0.85, 1.15, 0.85] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
      />

      {/* Ears (side speakers) — pulse with subtle inner ring */}
      <motion.g
        animate={{ scale: [1, 1.08, 1] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
        style={{ transformOrigin: '8px 33px', transformBox: 'fill-box' as any }}
      >
        <rect x="4" y="26" width="6" height="14" rx="2" fill="currentColor" opacity="0.22" />
        <rect x="4" y="26" width="6" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <motion.circle
          cx="7" cy="33" r="1.4" fill="currentColor"
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
        />
      </motion.g>
      <motion.g
        animate={{ scale: [1, 1.08, 1] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut', delay: 0.3 }}
        style={{ transformOrigin: '56px 33px', transformBox: 'fill-box' as any }}
      >
        <rect x="54" y="26" width="6" height="14" rx="2" fill="currentColor" opacity="0.22" />
        <rect x="54" y="26" width="6" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <motion.circle
          cx="57" cy="33" r="1.4" fill="currentColor"
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut', delay: 0.3 }}
        />
      </motion.g>

      {/* Head */}
      <rect x="10" y="14" width="44" height="38" rx="11" fill="currentColor" opacity="0.18" />
      <rect x="10" y="14" width="44" height="38" rx="11" fill="none" stroke="currentColor" strokeWidth="2.4" />

      {/* Cheek glow */}
      <circle cx="17" cy="38" r="3" fill="currentColor" opacity="0.22" />
      <circle cx="47" cy="38" r="3" fill="currentColor" opacity="0.22" />

      {/* Eyes — blink via scaleY */}
      <motion.g
        animate={{ scaleY: [1, 1, 0.08, 1, 1, 1, 0.08, 1] }}
        transition={{ duration: 4.2, repeat: Infinity, times: [0, 0.34, 0.38, 0.42, 0.6, 0.78, 0.82, 1], ease: 'easeInOut' }}
        style={{ transformOrigin: '32px 30px', transformBox: 'fill-box' as any }}
      >
        <ellipse cx="22" cy="30" rx="5.2" ry="6" fill="currentColor" />
        <ellipse cx="42" cy="30" rx="5.2" ry="6" fill="currentColor" />
      </motion.g>

      {/* Pupils — dart left/right/center */}
      <motion.g
        animate={{ x: [0, -2.2, 0, 2.2, 0, 0] }}
        transition={{ duration: 5.5, repeat: Infinity, times: [0, 0.18, 0.36, 0.54, 0.72, 1], ease: 'easeInOut' }}
      >
        <circle cx="22" cy="30.5" r="1.9" fill="hsl(var(--background))" />
        <circle cx="42" cy="30.5" r="1.9" fill="hsl(var(--background))" />
        <circle cx="23" cy="29.4" r="0.7" fill="currentColor" opacity="0.9" />
        <circle cx="43" cy="29.4" r="0.7" fill="currentColor" opacity="0.9" />
      </motion.g>

      {/* Smile — gentle width pulse */}
      <motion.path
        d="M24 42 Q32 47 40 42"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        fill="none"
        animate={{ pathLength: [0.85, 1, 0.85] }}
        transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
      />
    </motion.svg>
  );
}
