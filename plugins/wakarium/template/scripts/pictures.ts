/** scene-sha.ts の値はコードの字を読むので、書き方しだいで絵の変化を見落とす。書き出した絵でも比べる */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FPS, type TimedScene, timeline, totalFrames } from "../src/parts/timeline.ts";
import type { Design, Manifest } from "./design.ts";
import { filesIn, paths, readJson, root, writeEntry } from "./film.ts";
import { sha } from "./gate.ts";

export type Drawing = { scenes: TimedScene[]; frames: string[] };

/** 書き出しと見比べが、途中で直されても同じ中身を描くように、別の場所に写して固める */
export const frozen = (film: string, from: string, name: string) => {
  const to = join(root, ".film", name);
  rmSync(to, { recursive: true, force: true });
  process.on("exit", () => rmSync(to, { recursive: true, force: true }));
  /** 場面を見比べる値も、この写しから作る。部品の版の控えが欠けると、全場面が違うと出る */
  for (const d of ["src", `public/voice/${film}`, `public/images/${film}`, "package.json", "pnpm-lock.yaml"]) if (existsSync(join(from, d))) cpSync(join(from, d), join(to, d), { recursive: true });
  writeEntry(film, to);
  return to;
};

/** 本番の入口で描くと、前の場面の絵が重なる所は比べられない。道しるべだけは全場面の続きで描く */
const aloneEntry = (film: string, base: string) => {
  const entry = join(base, ".film", `${film}.alone.tsx`);
  writeFileSync(
    entry,
    `import { AbsoluteFill, Composition, registerRoot, useCurrentFrame } from "remotion";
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
  return (
    <>
      <Film key={now.id} scenes={[now]} figures={figures} voiceDir="voice/${film}" />
      {roadmap && (
        <AbsoluteFill style={{ color: C.ink, fontFamily: FONT, fontFeatureSettings: '"palt"', lineHeight: 1.4 }}>
          <Roadmap plan={roadmap} scenes={scenes} />
        </AbsoluteFill>
      )}
    </>
  );
};
registerRoot(() => <Composition id="Film" component={Alone} width={1920} height={1080} fps={FPS} durationInFrames={totalFrames(scenes)} />);
`,
  );
  return entry;
};

/** 1ページで順に描く。1コマずつ撮ると毎回新しいページになり、場面が共有の値を書き換えた跡が残らない */
export const draw = (film: string, base: string, browser: string): Drawing => {
  const out = mkdtempSync(join(tmpdir(), "film-frames-"));
  try {
    writeEntry(film, base);
    const how = ["--sequence", "--image-format=png", "--concurrency=1", "--scale=0.5", "--bundle-cache=false", "--log=error"];
    const args = ["render", aloneEntry(film, base), "Film", out, ...how, `--public-dir=${join(base, "public")}`, `--browser-executable=${browser}`];
    const r = spawnSync(join(root, "node_modules/.bin/remotion"), args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
    if (r.status !== 0) throw new Error(`見比べる絵を書き出せない\n${(r.error?.message || r.stderr || r.stdout).slice(-1500)}`);
    const frames = filesIn(out).map((f) => sha(readFileSync(f)));
    const scenes = timeline(readJson<Design>(paths(film, base).design), readJson<Manifest>(paths(film, base).manifest), FPS);
    /** 足りないまま比べると、両方に無いコマが「同じ」になる */
    if (frames.length !== totalFrames(scenes)) throw new Error(`見比べる絵が ${frames.length}コマしか書き出せない（${totalFrames(scenes)}コマ要る）`);
    return { scenes, frames };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
};

/** except の外で、絵が元と違う場面の番号 */
export const movedScenes = (old: Drawing, now: Drawing, except: Set<number>) => {
  const ids = [...new Set([...old.scenes, ...now.scenes].map((s) => s.id))].filter((id) => !except.has(id));
  const moved = ids.filter((id) => {
    const [a, b] = [old.scenes.find((s) => s.id === id), now.scenes.find((s) => s.id === id)];
    if (!a || !b || a.length !== b.length) return true;
    return Array.from({ length: a.length }, (_, k) => k).some((k) => old.frames[a.from + k] !== now.frames[b.from + k]);
  });
  return moved.sort((x, y) => x - y);
};
