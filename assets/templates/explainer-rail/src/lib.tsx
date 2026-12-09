import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import tl from "./timeline.json";

export type Ch = (typeof tl.chapters)[number];
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const easeOut = Easing.bezier(0.16, 1, 0.3, 1);
export const easeInOut = Easing.bezier(0.65, 0, 0.35, 1);

/** seconds of the global timeline */
export const useT = () => { const f = useCurrentFrame(); const { fps } = useVideoConfig(); return f / fps; };

/** time (s) of the n-th occurrence of a word inside a chapter; falls back to chapter start */
export const wordAt = (chId: string, word: string | string[], nth = 0): number => {
  const ci = tl.chapters.findIndex((c) => c.id === chId);
  if (ci === -1) return 0;
  const targets = (Array.isArray(word) ? word : [word]).map((w) => w.toLowerCase().replace(/[^a-zа-яё0-9]/gi, ""));
  const hits = tl.words.filter((w) => w.ch === ci && targets.includes(w.w.toLowerCase().replace(/[^a-zа-яё0-9]/gi, "")));
  return hits[nth]?.s ?? tl.chapters[ci].start;
};
export const chapter = (id: string) => tl.chapters.find((c) => c.id === id) || tl.chapters[tl.chapters.length - 1];

/** 0..1 spring "pop" starting at time `at` (s) */
export const usePop = (at: number, damping = 14) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig();
  return spring({ frame: f - Math.round(at * fps), fps, config: { damping, stiffness: 170, mass: 0.7 } });
};
/** linear 0..1 progress between two times */
export const prog = (t: number, a: number, b: number, ease = easeOut) => interpolate(t, [a, b], [0, 1], { ...clamp, easing: ease });

/** Directional (motion) blur via an SVG filter. x/y are blur radii in px. */
let blurId = 0;
export const MBlur: React.FC<{ x?: number; y?: number; style?: React.CSSProperties; children: React.ReactNode }> = ({ x = 0, y = 0, style, children }) => {
  const id = React.useMemo(() => `mb${blurId++}`, []);
  const on = Math.abs(x) + Math.abs(y) > 0.4;
  return (
    <div style={{ ...style, filter: on ? `url(#${id})` : undefined }}>
      {on && (<svg width="0" height="0" style={{ position: "absolute" }}><defs><filter id={id} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation={`${Math.abs(x)} ${Math.abs(y)}`} /></filter></defs></svg>)}
      {children}
    </div>
  );
};

/**
 * Whip-in/whip-out wrapper: element enters at `inAt` sliding from `dx`, leaves at `outAt` sliding to -dx,
 * with directional blur proportional to speed. The signature transition of the format.
 */
export const Whip: React.FC<{ inAt: number; outAt?: number; dx?: number; dy?: number; dur?: number; style?: React.CSSProperties; children: React.ReactNode }> =
  ({ inAt, outAt = 1e9, dx = 260, dy = 0, dur = 0.38, style, children }) => {
    const t = useT();
    if (t < inAt - 0.01 || t > outAt + dur) return null;
    const pin = prog(t, inAt, inAt + dur, easeOut);
    const pout = prog(t, outAt, outAt + dur, Easing.bezier(0.7, 0, 0.84, 0));
    const ox = dx * (1 - pin) - dx * pout, oy = dy * (1 - pin) - dy * pout;
    const vin = (1 - pin) ** 2, vout = pout * (1 - pout) * 4;
    const k = Math.max(vin, vout);
    return (
      <MBlur x={dx ? k * 22 : 0} y={dy ? k * 22 : 0} style={{ position: "absolute", inset: 0, transform: `translate(${ox}px, ${oy}px)`, opacity: Math.min(1, pin * 1.6) * (1 - pout), ...style }}>
        {children}
      </MBlur>
    );
  };
