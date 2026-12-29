import type { FC } from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { EASE, mix } from "./motion";
import { C, SIZE } from "./theme";
import type { TimedScene } from "./timeline";

type When = { line?: number; at?: number };
type Move = number | null | ({ to: number | null } & When);
export type RoadmapPlan = {
  labels: string[];
  show: { scene: number; names?: number[] } & When;
  at: Record<number, Move>;
  dim?: number[];
  glow?: Record<number, ({ point: number } & When)[]>;
};

export const ROAD = { left: 230, right: 1690, y: 50 } as const;
export const roadX = (point: number, count: number) => ROAD.left + ((ROAD.right - ROAD.left) * point) / (count - 1);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const moveOf = (m: Move) => (m === null || typeof m === "number" ? { to: m } : m);

const startOf = (s: TimedScene, { line = 0, at = 0 }: When) => {
  const l = s.lines[line];
  if (!l) throw new Error(`道しるべ: 場面${s.id} に ${line + 1} つ目の文が無い`);
  return s.from + l.from + (l.to - l.from) * at;
};

const useRoad = (plan: RoadmapPlan, scenes: TimedScene[]) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const ramp = (start: number, dur = 0.8, easing = EASE.move) => interpolate(frame, [start, start + dur * fps], [0, 1], { ...clamp, easing });
  const first = scenes.find((s) => s.id === plan.show.scene);
  if (!first) throw new Error(`道しるべ: 場面${plan.show.scene} が無い`);
  const timed = plan.show.line === undefined && plan.show.at === undefined;
  const shown = ramp(timed ? first.from + 0.1 * fps : startOf(first, plan.show), 0.5, EASE.out);
  const names = plan.labels.map((_, i) => {
    const at = plan.show.names?.[i];
    return at === undefined ? shown : ramp(startOf(first, { ...plan.show, at }), 0.45, EASE.out);
  });

  const road = { pos: 0, card: 0, seen: 0, dim: 0 };
  let back = { from: 0, to: 0, drawn: 0, left: 0 };
  for (const s of scenes) {
    road.dim = mix(ramp(startOf(s, {}), 0.5), road.dim, plan.dim?.includes(s.id) ? 1 : 0);
    const move = plan.at[s.id];
    if (move === undefined) continue;
    const { to, ...when } = moveOf(move);
    const p = ramp(startOf(s, when));
    if (to === null) {
      road.card = mix(p, road.card, 0);
      continue;
    }
    if (road.card === 0) {
      road.pos = p > 0 ? to : road.pos;
    } else {
      if (to < road.pos && p > 0) back = { from: road.pos, to, drawn: p, left: 1 };
      else back.left *= 1 - p;
      road.pos = mix(p, road.pos, to);
    }
    road.card = mix(p, road.card, 1);
    road.seen = Math.max(road.seen, p);
  }

  const glow = plan.labels.map((_, i) => Math.max(0, ...scenes.flatMap((s) => (plan.glow?.[s.id] ?? []).filter((g) => g.point === i).map((g) => ramp(startOf(s, g), 0.45, EASE.out) * (1 - ramp(s.from + s.length, 0.3))))));
  return { ...road, shown, names, glow, back };
};

export const Roadmap: FC<{ plan: RoadmapPlan; scenes: TimedScene[] }> = ({ plan, scenes }) => {
  const { pos, card, seen, dim, shown, names, glow, back } = useRoad(plan, scenes);
  const { left, right, y } = ROAD;
  const x = (i: number) => roadX(i, plan.labels.length);
  const tip = x(mix(back.drawn, back.from, back.to)) + 38;
  const tail = x(back.from) - 20;

  return (
    <div style={{ opacity: shown * (1 - dim * 0.68) }}>
      <div style={{ position: "absolute", left, top: y - 3, width: right - left, height: 6, borderRadius: 3, background: C.line }} />
      <div style={{ position: "absolute", left, top: y - 3, width: Math.max(0, x(pos) - left) * seen, height: 6, borderRadius: 3, background: C.main }} />
      {plan.labels.map((label, i) => {
        const on = seen * interpolate(pos, [i - 0.15, i], [0, 1], clamp);
        const here = seen * (1 - Math.min(1, Math.abs(pos - i) * 2));
        const lit = glow[i] ?? 0;
        return (
          <div key={label}>
            <div style={{ position: "absolute", left: x(i) - 25, top: y - 25, width: 50, height: 50, borderRadius: 25, boxSizing: "border-box", border: `6px solid ${C.main}`, background: C.pale, opacity: lit, scale: String(0.7 + 0.3 * lit) }} />
            <div style={{ position: "absolute", left: x(i) - 13, top: y - 13, width: 26, height: 26, borderRadius: 13, boxSizing: "border-box", background: "#fff", border: `6px solid ${C.line}` }} />
            <div style={{ position: "absolute", left: x(i) - 13, top: y - 13, width: 26, height: 26, borderRadius: 13, background: C.main, opacity: Math.max(on, lit) }} />
            <div style={{ position: "absolute", left: x(i) - 200, top: y + 22, width: 400, textAlign: "center", fontSize: SIZE.path, lineHeight: "44px", fontWeight: here > 0.5 || lit > 0.5 ? 700 : 500, color: here > 0.5 || lit > 0.5 ? C.ink : C.soft, opacity: names[i] }}>{label}</div>
          </div>
        );
      })}
      {back.left > 0 && tail - tip > 30 && (
        <svg style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 120, opacity: back.left }}>
          <path d={`M${tail} ${y}H${tip + 14}`} stroke={C.bad} strokeWidth={8} strokeLinecap="round" />
          <path d={`M${tip} ${y}l24 -16v32z`} fill={C.bad} stroke={C.bad} strokeWidth={5} strokeLinejoin="round" />
        </svg>
      )}
      <div style={{ position: "absolute", left: x(pos) - 27, top: y - 20, width: 54, height: 40, borderRadius: 9, background: "#fff", border: `5px solid ${C.main}`, padding: "7px 7px", boxSizing: "border-box", opacity: card, translate: `0 ${(1 - card) * 26}px` }}>
        <div style={{ height: 5, borderRadius: 3, background: C.main }} />
        <div style={{ height: 5, borderRadius: 3, background: C.main, width: "62%", marginTop: 6 }} />
      </div>
    </div>
  );
};
