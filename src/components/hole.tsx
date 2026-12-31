"use client";

import { useId } from "react";
import { motion, useReducedMotion } from "motion/react";
import { PALETTE } from "@/components/palette";

interface HoleProps {
  label: string;
  /** Number of the matching slip, printed small inside the hole. */
  n: number;
  /** Play the punch. Off for saved runs, so loading a run does not replay it. */
  animate: boolean;
  onOpen: () => void;
}

const SIZE = 44;
const CENTRE = SIZE / 2;
const RADIUS = 19;

/** Fixed offsets, so the torn edge is the same on the server and the client. */
const JITTER = [0.4, 1.5, 0.2, 1.1, 0.7, 1.7, 0.1, 0.9, 1.4, 0.3, 1.2, 0.6, 1.6, 0.2, 1.0, 0.5, 1.8, 0.3, 1.3, 0.8, 0.1, 1.5, 0.6, 1.1, 0.2, 1.7, 0.9, 0.4, 1.4, 0.7, 1.2, 0.3];

function tornEdge(radius: number, outward: boolean): string {
  const points = JITTER.map((j, i) => {
    const angle = (i / JITTER.length) * Math.PI * 2;
    const r = outward ? radius + j * 0.6 : radius - j;
    return `${(CENTRE + r * Math.cos(angle)).toFixed(2)} ${(CENTRE + r * Math.sin(angle)).toFixed(2)}`;
  });
  return `M${points.join("L")}Z`;
}

const HOLE_EDGE = tornEdge(RADIUS, false);
const DISC_EDGE = tornEdge(RADIUS - 1.5, true);
/** Ink at 60% on white, so the cut edge has 3:1 contrast against the sheet. */
const EDGE_STROKE = "rgba(27,42,128,0.6)";
/** Shade on the far wall of the cut, where the paper's thickness shows. */
const WALL = "#9FB0BB";

/** 34 px on phones and 44 px from the small breakpoint up. Negative margins keep the line height steady. */
const BUTTON =
  "relative mx-1 inline-block size-[34px] shrink-0 cursor-pointer rounded-full align-middle -my-1.5 sm:size-11 sm:-my-2.5 " +
  "focus-visible:outline-offset-1";

function HoleShape({ fill, number }: { fill: "desk" | "pink"; number: number }) {
  // useId can contain characters that break url(#...), so keep only safe ones.
  const clipId = `hole-${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
      <defs>
        <clipPath id={clipId}>
          <path d={HOLE_EDGE} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect width={SIZE} height={SIZE} fill={fill === "desk" ? WALL : PALETTE.pink} />
        {/* The desk seen through the hole, offset so a sliver of cut wall shows at the top. */}
        <circle cx={CENTRE} cy={CENTRE + 2.5} r={RADIUS} fill={fill === "desk" ? PALETTE.desk : PALETTE.pink} />
      </g>
      <path d={HOLE_EDGE} fill="none" stroke={EDGE_STROKE} strokeWidth="1.25" strokeLinejoin="round" />
      <text
        x={CENTRE}
        y={CENTRE + 1}
        textAnchor="middle"
        dominantBaseline="middle"
        fill={PALETTE.ink}
        fontSize="13"
        fontWeight="700"
      >
        {number}
      </text>
    </svg>
  );
}

/** The punched-out circle of paper, falling away from the sheet. */
function FallingDisc() {
  return (
    <motion.svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 size-full overflow-visible"
      initial={{ opacity: 1, x: 0, y: 0, rotate: 0, scale: 1 }}
      animate={{ opacity: [1, 1, 0], x: 10, y: 64, rotate: 110, scale: 0.86 }}
      transition={{ duration: 0.9, ease: [0.5, 0, 0.9, 0.6], times: [0, 0.7, 1] }}
    >
      <path d={DISC_EDGE} fill={PALETTE.sheet} stroke={EDGE_STROKE} strokeWidth="1" strokeLinejoin="round" />
      <path d={tornEdge(RADIUS - 5, true)} fill="none" stroke={PALETTE.desk} strokeWidth="1" />
    </motion.svg>
  );
}

/** A round hole punched through the sheet, with the desk showing through and a torn inner edge. */
export function Hole({ label, n, animate, onOpen }: HoleProps) {
  const reduce = useReducedMotion();
  const play = animate && !reduce;
  return (
    <motion.button
      type="button"
      aria-label={label}
      title={label}
      onClick={onOpen}
      className={BUTTON}
      initial={play ? { scale: 0.7 } : false}
      animate={{ scale: 1 }}
      transition={{ type: "spring", stiffness: 900, damping: 18 }}
    >
      <HoleShape fill="desk" number={n} />
      {play && <FallingDisc />}
    </motion.button>
  );
}

/** The same hole once a pink strip has been pasted over it. */
export function CoveredHole({ label, n, animate, onOpen }: HoleProps) {
  const reduce = useReducedMotion();
  const play = animate && !reduce;
  return (
    <button type="button" aria-label={label} title={label} onClick={onOpen} className={BUTTON}>
      <HoleShape fill="desk" number={n} />
      <motion.span
        aria-hidden="true"
        className="absolute inset-0"
        initial={play ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.35, delay: 0.25, ease: "easeOut" }}
      >
        <HoleShape fill="pink" number={n} />
      </motion.span>
    </button>
  );
}
