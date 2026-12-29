import { type CSSProperties, createContext, useContext } from "react";
import { Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { TimedScene } from "./timeline";

const Clock = createContext<TimedScene | null>(null);
export const SceneClock = Clock.Provider;

export const useScene = () => {
  const scene = useContext(Clock);
  if (!scene) throw new Error("場面の外では使えない");
  return scene;
};

export const EASE = {
  out: Easing.bezier(0.22, 0.75, 0.2, 1),
  move: Easing.bezier(0.6, 0, 0.2, 1),
  bounce: Easing.out(Easing.back(1.7)),
  even: Easing.linear,
};

type When = {
  at?: number;
  after?: number;
  dur?: number;
  ease?: (t: number) => number;
};

export const useCue = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const scene = useScene();
  const progress = (start: number, dur: number, ease = EASE.out) =>
    interpolate(frame, [start, start + Math.max(1, dur * fps)], [0, 1], {
      easing: ease,
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  return {
    line: (index: number, { at = 0, after = 0, dur = 0.5, ease }: When = {}) => {
      const l = scene.lines[index];
      if (!l) throw new Error(`場面${scene.id} に ${index + 1} つ目の文が無い`);
      return progress(l.from + (l.to - l.from) * at + after * fps, dur, ease);
    },
    start: ({ after = 0, dur = 0.4, ease }: Omit<When, "at"> = {}) => progress(after * fps, dur, ease),
  };
};

export const mix = (p: number, from: number, to: number) => from + (to - from) * p;
export const fade = (p: number): CSSProperties => ({ opacity: p });
export const rise = (p: number, by = 28): CSSProperties => ({ opacity: p, translate: `0 ${(1 - p) * by}px` });
export const pop = (p: number): CSSProperties => ({ opacity: Math.min(1, p * 2), scale: String(0.6 + 0.4 * p) });
export const slide = (p: number, dx: number, dy: number): CSSProperties => ({ translate: `${dx * p}px ${dy * p}px` });
export const nudge = (p: number, by = 0.07): CSSProperties => ({ scale: String(1 + Math.sin(Math.PI * p) * by) });
