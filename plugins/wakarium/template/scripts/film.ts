import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { FPS, timeline } from "../src/parts/timeline.ts";
import type { Design, Manifest } from "./design.ts";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** 最後に止めた理由。書き出しが、result.json に残すのに読む */
export const stopped = { why: "", kind: "" };

/** never を書いた型を付けないと、呼んだ側で型が絞られない。--json で呼ばれたら、止まる理由もプログラムが読める形で出す */
export const stop: (why: string, code?: number, kind?: string) => never = (why, code = 2, kind = "internal") => {
  Object.assign(stopped, { why, kind });
  if (process.argv.includes("--json")) console.log(JSON.stringify({ ok: false, error: { kind, field: null, message: why } }));
  else console.error(why);
  process.exit(code);
};

/**
 * そのファイルを、node に直に渡して起こしたか。import.meta.main は無い版（23.9 など）があり、本体が黙って飛ぶ。
 * symlink 越しに起こすと、渡した名と読み込んだ名が違うので、両方を解いて比べる。
 */
export const isMain = (file: string) => {
  const started = process.argv[1];
  return Boolean(started) && existsSync(started) && realpathSync(started) === realpathSync(file);
};

export const paths = (film: string, base = root) => {
  const src = join(base, "src/films", film);
  const voice = join(base, "public/voice", film);
  return {
    src,
    voice,
    images: join(base, "public/images", film),
    design: join(src, "design.json"),
    figures: join(src, "figures.tsx"),
    entry: join(base, ".film", `${film}.tsx`),
    tsconfig: join(base, ".film", `${film}.json`),
    progress: join(src, "progress.json"),
    decisions: join(src, "decisions.json"),
    manifest: join(voice, "manifest.json"),
    still: join(base, "out", `${film}-title.png`),
    mp4: join(base, "out", `${film}.mp4`),
    poster: join(base, "out", `${film}.jpg`),
    made: join(base, "out", `${film}.json`),
  };
};

/** リンクをたどった実体で、path が dir と同じか中にあるかを見る */
export const within = (dir: string, path: string) => {
  const to = relative(realpathSync(dir), realpathSync(path));
  return !to.startsWith("..") && !isAbsolute(to);
};

/** 書きかけで道具が止まると、始め直しが読めないので、別名で書いて改名する。点の名は filesIn が数えない */
export const writeWhole = (path: string, data: string | Buffer) => {
  /** 決まった名前や上書きで開くと、そこに置かれたリンクをたどって、別のファイルを壊す */
  const part = join(dirname(path), `.${basename(path)}.${randomUUID()}.part`);
  try {
    writeFileSync(part, data, { flag: "wx" });
    renameSync(part, path);
  } catch (error) {
    rmSync(part, { force: true });
    throw error;
  }
};

export const readJson = <T>(path: string): T => {
  if (!existsSync(path)) stop(`${path} が無い`);
  return JSON.parse(readFileSync(path, "utf8"));
};

/** 点で始まるのは、Finder などが勝手に作るファイル。数えると、何も変えていないのに止まる */
export const filesIn = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile() && !e.name.startsWith("."))
        .map((e) => join(e.parentPath, e.name))
        .sort()
    : [];

/** 場面どうしで共有するファイル。src/films の外の全部を、base からの相対で並べる */
export const sharedIn = (base: string) =>
  filesIn(join(base, "src"))
    .filter((f) => relative(join(base, "src"), f).split(sep)[0] !== "films")
    .map((f) => relative(base, f));

export const scenesOf = (film: string, base = root) => timeline(readJson<Design>(paths(film, base).design), readJson<Manifest>(paths(film, base).manifest), FPS);

/** 入口は動画の名だけから作る。人が書くと、写した元の声や設計図を指したままになる */
export const writeEntry = (film: string, base = root) => {
  const { entry, tsconfig } = paths(film, base);
  mkdirSync(dirname(entry), { recursive: true });
  writeFileSync(
    entry,
    `import { registerRoot } from "remotion";
import voice from "../public/voice/${film}/manifest.json";
import script from "../src/films/${film}/design.json";
import * as drawn from "../src/films/${film}/figures";
import { type Drawn, filmRoot } from "../src/parts/FilmRoot";

const { figures, roadmap }: Drawn = drawn;
registerRoot(filmRoot({ script, voice, voiceDir: "voice/${film}", figures, roadmap }));
`,
  );
  writeFileSync(tsconfig, JSON.stringify({ extends: "../tsconfig.json", include: [`${film}.tsx`] }));
};
