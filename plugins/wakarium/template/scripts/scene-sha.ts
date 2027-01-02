/** 場面ごとの、中身が前と同じかを見比べる値。inputsOf は1本で1つの値で、変わった場面を言えないので別に作る */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TimedScene } from "../src/parts/timeline.ts";
import { paths } from "./film.ts";
import { sha } from "./gate.ts";
import type { Fix } from "./order.ts";
import { type Alone, draw, movedScenes } from "./pictures.ts";

/** 始まる時刻と声のファイル名は入れない。前の場面の長さや直しの声の名付けで、変わったと言わないため */
const shown = (film: string, base: string, { titleLines, length, lines, headline, subtext, images }: TimedScene) => {
  const { voice } = paths(film, base);
  return {
    titleLines,
    length,
    headline,
    subtext,
    lines: lines.map(({ caption, file, from, to }) => ({ caption, from, to, voice: sha(readFileSync(join(voice, file))) })),
    images: images.map(({ id, shows, file, license, credit }) => ({ id, shows, file, license, credit, bytes: sha(readFileSync(join(base, "public", file))) })),
  };
};

/** 絵と道しるべは、書き方を読まず、場面を単独で描いたコマから取る */
export const sceneShas = (film: string, base: string, { scenes, alone }: Alone) => new Map(scenes.map((s) => [s.id, sha(JSON.stringify([shown(film, base, s), alone.slice(s.from, s.from + s.length)]))]));

/** 外すと頼まれて残った場面は、指していない場面と同じで、変えてはいけない */
export const pointedBy = (fixes: Fix[], left: number[]) => new Set(fixes.filter((f) => f.how !== "remove" || !left.includes(f.scene_id)).map((f) => f.scene_id));

/** 元の結果の値は使わず、両方を今の道具とブラウザで描く。描く環境が変わっても、比べられる */
export const compared = (film: string, before: string, after: string, fixes: Fix[], browser: string) => {
  const [old, now] = [draw(film, before, browser), draw(film, after, browser)];
  const [was, is] = [sceneShas(film, before, old), sceneShas(film, after, now)];
  const pointed = pointedBy(fixes, [...is.keys()]);
  const moved = new Set(movedScenes(old, now, pointed));
  const changed = [...new Set([...was.keys(), ...is.keys()])].filter((id) => !pointed.has(id) && (moved.has(id) || was.get(id) !== is.get(id))).sort((a, b) => a - b);
  /** 指した場面の絵も声も字も元と同じなら、コードの書き方だけを変えても、直したことにしない */
  return { changed, still: [...pointed].filter((id) => is.has(id) && was.get(id) === is.get(id)), shas: is };
};
