/** 場面ごとの、中身が前と同じかを見比べる値。inputsOf は1本で1つの値で、変わった場面を言えないので別に作る */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FPS, type TimedScene, timeline } from "../src/parts/timeline.ts";
import type { Design, Manifest } from "./design.ts";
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

/** 絵と道しるべと音は、書き方を読まず、書き出した物から取る */
export const sceneShas = (film: string, base: string, { scenes, alone, sound }: Alone) => new Map(scenes.map((s, i) => [s.id, sha(JSON.stringify([shown(film, base, s), alone.slice(s.from, s.from + s.length), sound[i]]))]));

/** 外すと頼まれて残った場面は、指していない場面と同じで、変えてはいけない */
export const pointedBy = (fixes: Fix[], left: number[]) => new Set(fixes.filter((f) => f.how !== "remove" || !left.includes(f.scene_id)).map((f) => f.scene_id));

/** 絵を描けない所で止まっても、設計図と声と画像の違いから言える番号は返す */
export const changedInData = (film: string, before: string, after: string, fixes: Fix[]) => {
  const read = (base: string) => {
    const design: Design = JSON.parse(readFileSync(paths(film, base).design, "utf8"));
    const manifest: Manifest = JSON.parse(readFileSync(paths(film, base).manifest, "utf8"));
    const dataOf = (scene: Design["scenes"][number]) => {
      try {
        return JSON.stringify(shown(film, base, timeline({ ...design, scenes: [scene] }, manifest, FPS)[0]));
      } catch {
        return null;
      }
    };
    return new Map(design.scenes.map((s) => [s.scene_id, dataOf(s)]));
  };
  const [was, is] = [read(before), read(after)];
  const pointed = pointedBy(fixes, [...is.keys()]);
  return [...new Set([...was.keys(), ...is.keys()])].filter((id) => !pointed.has(id) && was.get(id) !== is.get(id)).sort((a, b) => a - b);
};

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
