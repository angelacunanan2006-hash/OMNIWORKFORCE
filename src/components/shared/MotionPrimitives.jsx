import { useEffect, useState } from "react";
import { animate, motion, useReducedMotion } from "motion/react";

export const EASE_OUT = [0.16, 1, 0.3, 1];

export const SPRING_SNAPPY = {
  type: "spring",
  stiffness: 460,
  damping: 34,
  mass: 0.85,
};

export const SPRING_GENTLE = {
  type: "spring",
  stiffness: 320,
  damping: 28,
  mass: 0.9,
};

export const pageVariants = {
  initial: { opacity: 0, y: 10 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.22, ease: EASE_OUT },
  },
  exit: {
    opacity: 0,
    y: -6,
    transition: { duration: 0.14, ease: EASE_OUT },
  },
};

export const staggerContainer = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.045,
      delayChildren: 0.02,
    },
  },
};

export const staggerItem = {
  hidden: { opacity: 0, y: 12 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.26, ease: EASE_OUT },
  },
};

export function AnimatedNumber({ value, suffix = "", duration = 0.55 }) {
  const prefersReduced = useReducedMotion();
  const numericValue = Number(value);
  const isNumber = Number.isFinite(numericValue);
  const [display, setDisplay] = useState(() => (isNumber ? numericValue : 0));

  useEffect(() => {
    if (!isNumber) return undefined;
    if (prefersReduced) {
      setDisplay(numericValue);
      return undefined;
    }
    const controls = animate(0, numericValue, {
      duration,
      ease: EASE_OUT,
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    });
    return () => controls.stop();
  }, [numericValue, isNumber, prefersReduced, duration]);

  if (!isNumber) return <>{value}</>;
  return (
    <>
      {display}
      {suffix}
    </>
  );
}

export function AnimatedBarFill({ className = "", percent = 0, delay = 0.08, title }) {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  return (
    <motion.div
      className={className}
      title={title}
      style={{ width: `${clamped}%`, transformOrigin: "left center" }}
      initial={{ scaleX: 0 }}
      animate={{ scaleX: 1 }}
      transition={{ duration: 0.52, delay, ease: EASE_OUT }}
    />
  );
}
