"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";

const OFFSETS = {
  up: { y: 28 },
  left: { x: -36 },
  right: { x: 36 },
} as const;

/** Fades a block in from one side the first time it scrolls into view. */
export function Reveal({
  children,
  from = "up",
  delay = 0,
  className,
}: {
  children: ReactNode;
  from?: keyof typeof OFFSETS;
  delay?: number;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduceMotion ? false : { opacity: 0, ...OFFSETS[from] }}
      whileInView={{ opacity: 1, x: 0, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -12% 0px" }}
      transition={{ duration: 0.7, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}
