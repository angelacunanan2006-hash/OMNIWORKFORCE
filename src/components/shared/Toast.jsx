import { AnimatePresence, motion } from "motion/react";
import { EASE_OUT, SPRING_SNAPPY } from "./MotionPrimitives";

export default function Toast({ toasts }) {
  return (
    <div className="toast-container" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            className="toast-bubble"
            initial={{ opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95, transition: { duration: 0.16, ease: EASE_OUT } }}
            transition={SPRING_SNAPPY}
          >
            <span>✓</span>
            <span>{toast.message}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
