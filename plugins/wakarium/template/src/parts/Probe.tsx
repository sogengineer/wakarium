import { type FC, useLayoutEffect, useRef } from "react";
import { useCurrentFrame } from "remotion";
import { crosses, type Edges, overlaps } from "./geometry";
import { UNCREDITED } from "./timeline";

type Box = { text: string; el: Element; l: number; t: number; r: number; b: number };

const seen = (el: Element) => {
  let opacity = 1;
  for (let e: Element | null = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
  return opacity;
};

const textBoxes = (x: number, y: number): Box[] =>
  [...document.querySelectorAll("div, span")].flatMap((el) => {
    const own = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
    if (own.length === 0 || seen(el) < 0.25) return [];
    const range = document.createRange();
    range.selectNodeContents(el);
    const b = range.getBoundingClientRect();
    return [
      {
        text: own
          .map((n) => n.textContent?.trim())
          .join("")
          .slice(0, 24),
        el,
        l: b.left - x,
        t: b.top - y,
        r: b.right - x,
        b: b.bottom - y,
      },
    ];
  });

const lineOf = (el: SVGGeometryElement, x: number, y: number): [number, number][] => {
  const matrix = el.getScreenCTM();
  const long = el.getTotalLength();
  if (!matrix || long === 0) return [];
  const steps = Math.min(400, Math.ceil(long / 4));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const p = el.getPointAtLength((long * i) / steps).matrixTransform(matrix);
    return [p.x - x, p.y - y];
  });
};

const painted = (el: Element) => {
  if (el instanceof SVGGeometryElement || el instanceof HTMLImageElement) return true;
  if (!(el instanceof HTMLElement)) return false;
  const { backgroundColor, backgroundImage, borderTopWidth } = getComputedStyle(el);
  return backgroundColor !== "rgba(0, 0, 0, 0)" || backgroundImage !== "none" || Number.parseFloat(borderTopWidth) > 0;
};

/** 見出し・補足・字幕には、図の何も掛からない。図の中の文字には、線が掛からない */
const struck = (boxes: Box[], x: number, y: number) => {
  const found: string[] = [];
  const fixed = boxes.filter((b) => b.el.closest("[data-words]"));
  for (const el of document.querySelectorAll("[data-figure] *")) {
    if (!painted(el) || seen(el) < 0.25) continue;
    if (el instanceof SVGGeometryElement && getComputedStyle(el).fill === "none") {
      const line = lineOf(el, x, y);
      for (const w of boxes) if (crosses(line, w)) found.push(`線が文字の上を通る「${w.text}」`);
      continue;
    }
    const r = el.getBoundingClientRect();
    const edges: Edges = { l: r.left - x, t: r.top - y, r: r.right - x, b: r.bottom - y };
    for (const w of fixed) if (overlaps(edges, w)) found.push(`図の部品が、見出しか字幕に掛かる「${w.text}」`);
  }
  return found;
};

const uncredited = () => {
  const shown = [...document.querySelectorAll("[data-credit]")]
    .filter((el) => seen(el) >= 0.9)
    .map((el) => el.textContent)
    .join("　");
  return [...document.querySelectorAll<HTMLElement>("[data-photo]")].filter((el) => seen(el) >= 0.25 && !shown.includes(el.dataset.photo ?? "")).map((el) => `${UNCREDITED}「${el.dataset.photo}」`);
};

export const Probe: FC = () => {
  const frame = useCurrentFrame();
  const origin = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const found: string[] = [];
    const { left: x, top: y } = origin.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const boxes = textBoxes(x, y);
    for (const a of boxes) {
      const credit = a.el.matches("[data-credit]");
      if (a.l < 60 || a.r > 1860 || a.t < 20 || a.b > (credit ? 1072 : 1000)) found.push(`画面の余白に出た「${a.text}」 ${[a.l, a.t, a.r, a.b].map(Math.round)}`);
      const size = Number.parseFloat(getComputedStyle(a.el).fontSize);
      if (size < 32 && !credit) found.push(`文字が小さい（${size}px）「${a.text}」`);
      const box = a.el.closest("[data-box]")?.getBoundingClientRect();
      if (box && (a.l < box.left - x + 6 || a.r > box.right - x - 6 || a.t < box.top - y - 2 || a.b > box.bottom - y + 2)) found.push(`カードからはみ出した「${a.text}」`);
    }
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        if (overlaps(a, b)) found.push(`文字が重なった「${a.text}」と「${b.text}」`);
      }
    }
    found.push(...struck(boxes, x, y), ...uncredited());
    console.log(`PROBE ${JSON.stringify({ frame, found: [...new Set(found)] })}`);
  });
  return <div ref={origin} style={{ position: "absolute", left: 0, top: 0 }} />;
};
