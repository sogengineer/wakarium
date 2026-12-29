import { type FC, useLayoutEffect, useRef } from "react";
import { useCurrentFrame } from "remotion";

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

const inkTrim = 0.16;

export const Probe: FC = () => {
  const frame = useCurrentFrame();
  const origin = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const found: string[] = [];
    const { left: x, top: y } = origin.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const boxes = textBoxes(x, y);
    for (const a of boxes) {
      if (a.l < 60 || a.r > 1860 || a.t < 20 || a.b > 1000) found.push(`画面の余白に出た「${a.text}」 ${[a.l, a.t, a.r, a.b].map(Math.round)}`);
      const size = Number.parseFloat(getComputedStyle(a.el).fontSize);
      if (size < 32) found.push(`文字が小さい（${size}px）「${a.text}」`);
      const box = a.el.closest("[data-box]")?.getBoundingClientRect();
      if (box && (a.l < box.left - x + 6 || a.r > box.right - x - 6 || a.t < box.top - y - 2 || a.b > box.bottom - y + 2)) found.push(`カードからはみ出した「${a.text}」`);
    }
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const [ha, hb] = [(a.b - a.t) * inkTrim, (b.b - b.t) * inkTrim];
        const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
        const h = Math.min(a.b - ha, b.b - hb) - Math.max(a.t + ha, b.t + hb);
        if (w > 4 && h > 4) found.push(`文字が重なった「${a.text}」と「${b.text}」`);
      }
    }
    console.log(`PROBE ${JSON.stringify({ frame, found: [...new Set(found)] })}`);
  });
  return <div ref={origin} style={{ position: "absolute", left: 0, top: 0 }} />;
};
