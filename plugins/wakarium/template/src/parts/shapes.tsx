import type { CSSProperties, FC, ReactNode } from "react";
import { arrowHead } from "./geometry";
import { type Crop, Photo } from "./Photo";
import { C, SHADOW, SIZE } from "./theme";

type Placed = { style?: CSSProperties };
type Centered = Placed & { cx: number; cy: number; size?: number; name?: string };
type Boxed = Placed & { x: number; y: number; w?: number; h?: number };

const Round: FC<Centered & { size: number; children: ReactNode }> = ({ cx, cy, size, name, style, children }) => (
  <div style={{ position: "absolute", left: cx - size / 2, top: cy - size / 2, width: size, height: size, ...style }}>
    {children}
    {name && <div style={{ position: "absolute", left: -200, right: -200, top: size + 10, textAlign: "center", fontSize: SIZE.figure, fontWeight: 700, lineHeight: "50px", whiteSpace: "nowrap" }}>{name}</div>}
  </div>
);

export const Text: FC<Boxed & { size?: number; bold?: boolean; color?: string; align?: "left" | "center" | "right"; children: ReactNode }> = ({ x, y, w, h, size = SIZE.figure, bold = false, color, align = "left", style, children }) => (
  <div style={{ position: "absolute", left: x, top: y, width: w, height: h, fontSize: size, fontWeight: bold ? 700 : 500, lineHeight: 1.4, color, textAlign: align, whiteSpace: "pre", ...style }}>{children}</div>
);

export const Card: FC<Boxed & { children?: ReactNode; pad?: number; edge?: string }> = ({ x, y, w, h, pad = 28, edge = C.line, style, children }) => (
  <div data-box="" style={{ position: "absolute", left: x, top: y, width: w, height: h, padding: pad, background: C.card, border: `3px solid ${edge}`, borderRadius: 22, boxShadow: SHADOW, fontSize: SIZE.figure, fontWeight: 700, lineHeight: 1.4, whiteSpace: "pre", boxSizing: "border-box", ...style }}>
    {children}
  </div>
);

export const Tag: FC<{ kind: "person" | "main" | "bad" | "other" | "plain"; children: ReactNode }> = ({ kind, children }) => {
  const look = {
    person: { background: C.person, color: C.ink },
    main: { background: C.pale, color: C.main },
    bad: { background: C.bad, color: "#fff" },
    other: { background: C.other, color: "#fff" },
    plain: { background: "#fff", color: C.soft, boxShadow: `inset 0 0 0 3px ${C.line}` },
  }[kind];
  return <span style={{ display: "inline-block", fontSize: SIZE.figure, fontWeight: 700, lineHeight: "52px", borderRadius: 12, padding: "0 18px", whiteSpace: "nowrap", ...look }}>{children}</span>;
};

/** photo を渡すと、印の代わりに、その人の画像を丸く出す。同じ人は、出るたびに同じ画像にする */
export const Person: FC<Centered & { color?: string; photo?: { id: string; crop: Crop } }> = ({ size = 168, name, color = C.person, photo, ...rest }) => (
  <Round size={size} name={name} {...rest}>
    {photo ? (
      <Photo id={photo.id} x={0} y={0} w={size} h={size} crop={photo.crop} round />
    ) : (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <circle cx={12} cy={12} r={12} fill={color} />
        <circle cx={12} cy={9.2} r={3.7} fill={C.ink} />
        <path d="M4.9 19.4a7.4 7.4 0 0 1 14.2 0 12 12 0 0 1-14.2 0z" fill={C.ink} />
      </svg>
    )}
  </Round>
);

export const Mark: FC<Centered & { ok: boolean; draw?: number }> = ({ ok, size = 56, draw = 1, ...rest }) => (
  <Round size={size} {...rest}>
    <svg width={size} height={size} viewBox="0 0 24 24">
      <circle cx={12} cy={12} r={12} fill={ok ? C.main : C.bad} />
      <path d={ok ? "M6.5 12.6 10.4 16.4 17.6 8.4" : "M8 8 16 16M16 8 8 16"} fill="none" stroke="#fff" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1 2" strokeDashoffset={1 - draw} />
    </svg>
  </Round>
);

export const Dot: FC<{ ok?: boolean; size?: number; style?: CSSProperties }> = ({ ok, size = 48, style }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" style={{ flex: "none", ...style }}>
    {ok === undefined ? (
      <circle cx={12} cy={12} r={10.6} fill="#fff" stroke={C.line} strokeWidth={2.4} />
    ) : (
      <>
        <circle cx={12} cy={12} r={12} fill={ok ? C.main : C.bad} />
        <path d={ok ? "M6.5 12.6 10.4 16.4 17.6 8.4" : "M8 8 16 16M16 8 8 16"} fill="none" stroke="#fff" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
      </>
    )}
  </svg>
);

type Point = readonly [number, number];
const between = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export const Arrow: FC<Placed & { from: Point; to: Point; draw?: number; bend?: number; color?: string; width?: number; dashed?: boolean }> = ({ from, to, draw = 1, bend = 0, color = C.main, width = 9, dashed = false, style }) => {
  if (draw <= 0.01) return null;
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const mid = between(from, to, 0.5);
  const ctrl: Point = [mid[0] + ((to[1] - from[1]) / len) * bend * 2, mid[1] - ((to[0] - from[0]) / len) * bend * 2];
  const c = between(from, ctrl, draw);
  const tip = between(c, between(ctrl, to, draw), draw);
  const dir = Math.atan2(tip[1] - c[1], tip[0] - c[0]);
  const head = arrowHead(width, Math.hypot(tip[0] - from[0], tip[1] - from[1]));
  const neck: Point = [tip[0] - Math.cos(dir) * head * 0.8, tip[1] - Math.sin(dir) * head * 0.8];
  const wing = (side: number): Point => [tip[0] - Math.cos(dir + side * 0.52) * head, tip[1] - Math.sin(dir + side * 0.52) * head];
  const [l, r] = [wing(1), wing(-1)];
  return (
    <svg style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 1080, overflow: "visible", ...style }}>
      <path d={`M${from.join(" ")}Q${c.join(" ")} ${neck.join(" ")}`} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeDasharray={dashed ? `${width * 1.6} ${width * 1.9}` : undefined} />
      <path d={`M${tip.join(" ")}L${l.join(" ")}L${r.join(" ")}Z`} fill={color} stroke={color} strokeWidth={width * 0.4} strokeLinejoin="round" />
    </svg>
  );
};

export const ListCard: FC<Boxed & { title: string; rows: { text: string; note?: string; ok?: boolean; show?: number }[]; lines?: number; rowH?: number }> = ({ x, y, w = 560, title, rows, lines = 4, rowH = 84, style }) => (
  <Card x={x} y={y} w={w} h={74 + lines * rowH} pad={0} style={{ borderRadius: 14, ...style }}>
    <div style={{ height: 68, lineHeight: "68px", padding: "0 26px", background: C.pale, borderRadius: "11px 11px 0 0" }}>{title}</div>
    {Array.from({ length: lines }, (_, i) => {
      const row = rows[i];
      const show = row ? (row.show ?? 1) : 0;
      return (
        <div key={i} style={{ height: rowH, borderBottom: i < lines - 1 ? `3px solid ${C.pale}` : undefined, boxSizing: "border-box", padding: "0 26px", display: "flex", alignItems: "center", gap: 18 }}>
          {row && show > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 18, opacity: show, translate: `${(1 - show) * 24}px 0` }}>
              {row.ok !== undefined && <Dot ok={row.ok} size={44} />}
              <span>{row.text}</span>
              {row.note && <span style={{ color: C.soft, fontWeight: 500 }}>{row.note}</span>}
            </div>
          )}
        </div>
      );
    })}
  </Card>
);

export const Row: FC<{ ok?: boolean; children: ReactNode; style?: CSSProperties }> = ({ ok, children, style }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 20, minHeight: 64, ...style }}>
    <Dot ok={ok} />
    <span>{children}</span>
  </div>
);
