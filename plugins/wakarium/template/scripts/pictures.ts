/** scene-sha.ts の値はコードの字を読むので、書き方しだいで絵の変化を見落とす。書き出した絵でも比べる */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FPS, LEAD_SEC, type TimedScene, timeline, totalFrames } from "../src/parts/timeline.ts";
import type { Design, Manifest } from "./design.ts";
import { filesIn, paths, readJson, root, stop, writeEntry } from "./film.ts";
import { sha } from "./gate.ts";
import type { Fix } from "./order.ts";
import { pointedBy } from "./scene-sha.ts";

type Run = (cmd: string, args: string[]) => unknown;

/** 場面の初めは、前の場面の絵と、見出しの出る動きが重なる。前の場面を直したら、そこは比べない */
const OVERLAP = Math.ceil(Math.max(LEAD_SEC, 0.45) * FPS);

const scenesIn = (film: string, base: string) => timeline(readJson<Design>(paths(film, base).design), readJson<Manifest>(paths(film, base).manifest), FPS);

/** 1ページで順に描く。1コマずつ撮ると毎回新しいページになり、場面が共有の値を書き換えた跡が残らない */
const framesOf = (film: string, base: string, out: string, browser: string, run: Run) => {
  writeEntry(film, base);
  const how = ["--sequence", "--image-format=png", "--concurrency=1", "--scale=0.5", "--bundle-cache=false", "--log=error"];
  run(join(root, "node_modules/.bin/remotion"), ["render", paths(film, base).entry, "Film", out, ...how, `--public-dir=${join(base, "public")}`, `--browser-executable=${browser}`]);
  const frames = filesIn(out).map((f) => sha(readFileSync(f)));
  const wanted = totalFrames(scenesIn(film, base));
  /** 足りないまま比べると、両方に無いコマが「同じ」になる */
  if (frames.length !== wanted) stop(`見比べる絵が ${frames.length}コマしか書き出せない（${wanted}コマ要る）`, 1);
  return frames;
};

const before = (scenes: TimedScene[], id: number) => scenes[scenes.findIndex((s) => s.id === id) - 1]?.id;

/** 指していない場面のうち、絵が元と違う場面の番号。元の作業フォルダは読むだけで、写した物を描く */
export const movedPictures = (film: string, dir: string, fixes: Fix[], browser: string, run: Run) => {
  const copy = join(root, ".film", "base");
  const scratch = mkdtempSync(join(tmpdir(), "film-frames-"));
  const clean = () => {
    for (const d of [copy, scratch]) rmSync(d, { recursive: true, force: true });
  };
  rmSync(copy, { recursive: true, force: true });
  process.on("exit", clean);
  for (const d of ["src", `public/voice/${film}`, `public/images/${film}`]) if (existsSync(join(dir, d))) cpSync(join(dir, d), join(copy, d), { recursive: true });
  const [old, now] = [scenesIn(film, copy), scenesIn(film, root)];
  const [was, is] = [framesOf(film, copy, join(scratch, "before"), browser, run), framesOf(film, root, join(scratch, "after"), browser, run)];
  const pointed = pointedBy(
    fixes,
    now.map((s) => s.id),
  );
  const ids = [...new Set([...old, ...now].map((s) => s.id))].filter((id) => !pointed.has(id));
  const moved = ids.filter((id) => {
    const [a, b] = [old.find((s) => s.id === id), now.find((s) => s.id === id)];
    if (!a || !b || a.length !== b.length) return true;
    const previous = before(now, id);
    const skip = previous !== before(old, id) || (previous !== undefined && pointed.has(previous)) ? OVERLAP : 0;
    return Array.from({ length: a.length - skip }, (_, i) => i + skip).some((k) => was[a.from + k] !== is[b.from + k]);
  });
  clean();
  return moved.sort((x, y) => x - y);
};
