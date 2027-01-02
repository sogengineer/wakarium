/** コードを読んで絵の違いを当てると、書き方しだいで見落とすので、書き出した絵そのものを使う */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FPS, type TimedScene, timeline, totalFrames } from "../src/parts/timeline.ts";
import type { Design, Manifest } from "./design.ts";
import { filesIn, paths, readJson, root, writeEntry } from "./film.ts";
import { sha } from "./gate.ts";

/** alone は場面を1つずつ描いたコマ。本番のとおりのコマは frames */
export type Alone = { scenes: TimedScene[]; alone: string[] };
export type Drawing = Alone & { frames: string[] };

/** 書き出しと見比べが、途中で直されても同じ中身を描くように、別の場所に写して固める */
export const frozen = (film: string, from: string, name: string) => {
  const to = join(root, ".film", name);
  rmSync(to, { recursive: true, force: true });
  process.on("exit", () => rmSync(to, { recursive: true, force: true }));
  for (const d of ["src", `public/voice/${film}`, `public/images/${film}`, "package.json", "pnpm-lock.yaml"]) if (existsSync(join(from, d))) cpSync(join(from, d), join(to, d), { recursive: true });
  writeEntry(film, to);
  return to;
};

/** 注文の MP4 と見比べる絵は、この同じ条件で描く。ページの数や倍率が違うと、同じコードでも絵が変わる */
export const conditions = (from: string, browser: string) => [`--public-dir=${join(from, "public")}`, "--bundle-cache=false", "--concurrency=1", "--log=error", `--browser-executable=${browser}`];

/** 場面の中では0コマ目から数える。始まる時刻がずれただけで、絵の値が変わらないように */
const aloneEntry = (film: string, base: string) => {
  const entry = join(base, ".film", `${film}.alone.tsx`);
  writeFileSync(
    entry,
    `import { AbsoluteFill, Composition, registerRoot, Sequence, useCurrentFrame } from "remotion";
import voice from "../public/voice/${film}/manifest.json";
import script from "../src/films/${film}/design.json";
import * as drawn from "../src/films/${film}/figures";
import { Film } from "../src/parts/Film";
import { Roadmap } from "../src/parts/Roadmap";
import { C, FONT } from "../src/parts/theme";
import { FPS, timeline, totalFrames } from "../src/parts/timeline";

const { figures, roadmap }: any = drawn;
const scenes = timeline(script, voice, FPS);
const Alone = () => {
  const frame = useCurrentFrame();
  const now = scenes.find((s) => frame < s.from + s.length) ?? scenes[scenes.length - 1];
  /** 前の場面の道しるべは、動き終えた状態にする */
  const around = scenes.map((s) => ({ ...s, from: s.from - now.from - (s.from < now.from ? 1e6 : 0) }));
  return (
    <Sequence key={now.id} from={now.from}>
      <Film scenes={[{ ...now, from: 0 }]} figures={figures} voiceDir="voice/${film}" />
      {roadmap && (
        <AbsoluteFill style={{ color: C.ink, fontFamily: FONT, fontFeatureSettings: '"palt"', lineHeight: 1.4 }}>
          <Roadmap plan={roadmap} scenes={around} />
        </AbsoluteFill>
      )}
    </Sequence>
  );
};
registerRoot(() => <Composition id="Film" component={Alone} width={1920} height={1080} fps={FPS} durationInFrames={totalFrames(scenes)} />);
`,
  );
  return entry;
};

/** 1ページで順に描く。1コマずつ撮ると毎回新しいページになり、場面が共有の値を書き換えた跡が残らない */
const shoot = (entry: string, base: string, browser: string, total: number) => {
  const out = mkdtempSync(join(tmpdir(), "film-frames-"));
  try {
    const args = ["render", entry, "Film", out, "--sequence", "--image-format=png", ...conditions(base, browser)];
    const r = spawnSync(join(root, "node_modules/.bin/remotion"), args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
    if (r.status !== 0) throw new Error(`見比べる絵を書き出せない\n${(r.error?.message || r.stderr || r.stdout).slice(-1500)}`);
    const frames = filesIn(out).map((f) => sha(readFileSync(f)));
    /** 足りないまま比べると、両方に無いコマが「同じ」になる */
    if (frames.length !== total) throw new Error(`見比べる絵が ${frames.length}コマしか書き出せない（${total}コマ要る）`);
    return frames;
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
};

export const drawAlone = (film: string, base: string, browser: string): Alone => {
  writeEntry(film, base);
  const scenes = timeline(readJson<Design>(paths(film, base).design), readJson<Manifest>(paths(film, base).manifest), FPS);
  return { scenes, alone: shoot(aloneEntry(film, base), base, browser, totalFrames(scenes)) };
};
export const draw = (film: string, base: string, browser: string): Drawing => {
  const drawn = drawAlone(film, base, browser);
  return { ...drawn, frames: shoot(paths(film, base).entry, base, browser, totalFrames(drawn.scenes)) };
};

/** 道しるべの点の移動は、前の場面の終わりに始まると、次の場面の初めにこの秒まで残る */
const LINGER_SEC = 0.8;

/** except の外で、絵が元と違う場面の番号 */
export const movedScenes = (old: Drawing, now: Drawing, except: Set<number>) => {
  const ids = [...new Set([...old.scenes, ...now.scenes].map((s) => s.id))].filter((id) => !except.has(id));
  const moved = ids.filter((id) => {
    const [i, j] = [old.scenes.findIndex((s) => s.id === id), now.scenes.findIndex((s) => s.id === id)];
    const [a, b] = [old.scenes[i], now.scenes[j]];
    if (!a || !b || a.length !== b.length) return true;
    const [p, q] = [old.scenes[i - 1]?.id, now.scenes[j - 1]?.id];
    /** 前の場面を直すか外すと、重なる間の本番の絵は違って当たり前 */
    const covered = p !== q || except.has(p) ? Math.ceil(LINGER_SEC * FPS) : 0;
    const differs = (x: string[], y: string[], k: number) => x[a.from + k] !== y[b.from + k];
    return Array.from({ length: a.length }, (_, k) => k).some((k) => differs(old.alone, now.alone, k) || (k >= covered && differs(old.frames, now.frames, k)));
  });
  return moved.sort((x, y) => x - y);
};
