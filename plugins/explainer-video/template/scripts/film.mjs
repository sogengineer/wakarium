import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { timeline } from "../src/parts/timeline.ts";

export const FPS = 30;
export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const read = (path) => {
  if (!existsSync(path)) {
    console.error(`${path} が無い`);
    process.exit(2);
  }
  return JSON.parse(readFileSync(path, "utf8"));
};

export const openFilm = (name) => ({
  entry: join(root, "src/films", name, "entry.tsx"),
  scenes: timeline(read(join(root, "src/films", name, "design.json")), read(join(root, "public/voice", name, "manifest.json")), FPS),
});

export const sayLongScenes = (scenes) => {
  for (const s of scenes) {
    const sec = s.length / FPS;
    if (sec < 3 || sec > 8) console.log(`場面${s.id} は ${sec.toFixed(1)}秒（3〜8秒の外）`);
  }
};
