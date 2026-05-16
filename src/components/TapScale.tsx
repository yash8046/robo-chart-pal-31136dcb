import { motion, type HTMLMotionProps } from "framer-motion";
import { forwardRef } from "react";

/**
 * Native-feeling "sticky" touch feedback.
 * Wrap any interactive element (card, list row, chat bubble, custom button)
 * to get an instant press-in + spring release that mimics iOS/Android.
 *
 * Usage:
 *   <TapScale onClick={...} className="rounded-xl bg-card p-4">...</TapScale>
 *   <TapScale as="button" type="submit">Save</TapScale>
 */
type TapScaleProps = HTMLMotionProps<"div"> & {
  as?: "div" | "button" | "a" | "li";
  disabled?: boolean;
};

const TapScale = forwardRef<HTMLDivElement, TapScaleProps>(
  ({ as = "div", disabled, style, ...props }, ref) => {
    const Comp = motion[as] as typeof motion.div;
    return (
      <Comp
        ref={ref as never}
        whileTap={disabled ? undefined : { scale: 0.96, opacity: 0.85 }}
        transition={{ type: "spring", stiffness: 400, damping: 25, mass: 0.6 }}
        style={{ WebkitTapHighlightColor: "transparent", touchAction: "manipulation", ...style }}
        {...props}
      />
    );
  },
);
TapScale.displayName = "TapScale";

export default TapScale;
