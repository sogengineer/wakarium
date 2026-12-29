import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { timeline } from "../src/parts/timeline.ts";

export const FPS = 30;
/** 計算より1コマか2コマ長いだけの場面で、声を作り直させない */
export const SCENE_SEC = { least: 3, most: 8.1 };
export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export const stop = (why, code = 2) => {
  console.error(why);
  process.exit(code);
};

export const paths = (film) => {
  const src = join(root, "src/films", film);
  const voice = join(root, "public/voice", film);
  return {
    src,
    voice,
    design: join(src, "design.json"),
    entry: join(src, "entry.tsx"),
    progress: join(src, "progress.json"),
    manifest: join(voice, "manifest.json"),
    still: join(root, "out", `${film}-title.png`),
    mp4: join(root, "out", `${film}.mp4`),
    poster: join(root, "out", `${film}.jpg`),
    made: join(root, "out", `${film}.json`),
  };
};

export const readJson = (path) => {
  if (!existsSync(path)) stop(`${path} が無い`);
  return JSON.parse(readFileSync(path, "utf8"));
};

export const filesIn = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name))
        .sort()
    : [];

export const scenesOf = (film) => timeline(readJson(paths(film).design), readJson(paths(film).manifest), FPS);
