"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { PALETTE } from "@/components/palette";

interface StripProps {
  children: ReactNode;
  animate: boolean;
}

/** Pink strip pasted over a clause. Inline so it wraps with the text, one strip per line. */
export function Strip({ children, animate }: StripProps) {
  const reduce = useReducedMotion();
  const play = animate && !reduce;
  return (
    <motion.ins
      className="px-1 py-0.5 no-underline [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
      style={{
        backgroundImage: `linear-gradient(${PALETTE.pink}, ${PALETTE.pink})`,
        backgroundRepeat: "no-repeat",
        backgroundPosition: "left center",
      }}
      initial={play ? { backgroundSize: "0% 100%" } : false}
      animate={{ backgroundSize: "100% 100%" }}
      transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}
    >
      {children}
    </motion.ins>
  );
}
