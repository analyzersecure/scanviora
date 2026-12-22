/** Lightweight BlurText-style entrance powered by Motion, inspired by React Bits. */
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

interface BlurRevealProps {
  children: ReactNode;
  className?: string;
  delay?: number;
}

export default function BlurReveal({ children, className, delay = 0 }: BlurRevealProps) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 17, filter: "blur(10px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={reduce ? { duration: 0 } : { delay, duration: .65, ease: [.22, 1, .36, 1] }}
    >
      {children}
    </motion.div>
  );
}
