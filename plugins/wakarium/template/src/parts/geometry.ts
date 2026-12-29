export type Edges = { l: number; t: number; r: number; b: number };

/** 字の枠は、上下に字の無い余白を含む。その分だけ縮めて比べる */
export const INK_TRIM = 0.16;
const ink = (e: Edges): Edges => ({ ...e, t: e.t + (e.b - e.t) * INK_TRIM, b: e.b - (e.b - e.t) * INK_TRIM });

export const overlaps = (a: Edges, b: Edges, slack = 4) => {
  const [p, q] = [ink(a), ink(b)];
  return Math.min(p.r, q.r) - Math.max(p.l, q.l) > slack && Math.min(p.b, q.b) - Math.max(p.t, q.t) > slack;
};

export const crosses = (line: readonly (readonly [number, number])[], words: Edges) => {
  const { l, t, r, b } = ink(words);
  return line.some(([x, y]) => x > l + 2 && x < r - 2 && y > t && y < b);
};

/** 矢印が短い間は先も小さくする。大きさを変えないと、縮みきる前に先だけが残って見える */
export const arrowHead = (width: number, run: number) => Math.min(width * 3.1, run);
