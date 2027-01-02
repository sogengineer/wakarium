/** コードを読んで絵の違いを当てると、書き方しだいで見落とすので、書き出した絵そのものを使う */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FPS, type TimedScene, timeline, totalFrames } from "../src/parts/timeline.ts";
import type { Design, Manifest } from "./design.ts";
import { filesIn, paths, readJson, root, writeEntry } from "./film.ts";
import { sha } from "./gate.ts";

/** alone は場面を1つずつ描いたコマ。frames は本番のとおりのコマ、sound は本番の場面ごとの音 */
export type Alone = { scenes: TimedScene[]; alone: string[]; sound: string[] };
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

/** 本番との違いは、前の場面が映らないことだけにする。時刻を数え直すと、時刻で描く部品の違いを見落とす */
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
  /** 前の場面の道しるべは、動き終えた状態にする */
  const around = scenes.map((s) => (s.from < now.from ? { ...s, from: s.from - 1e6 } : s));
  return (
    <>
      <Film key={now.id} scenes={[now]} figures={figures} voiceDir="voice/${film}" />
      {roadmap && (
        <AbsoluteFill style={{ color: C.ink, fontFamily: FONT, fontFeatureSettings: '"palt"', lineHeight: 1.4 }}>
          <Roadmap plan={roadmap} scenes={around} />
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
const rendered = <T>(entry: string, base: string, browser: string, more: (out: string) => string[], read: (out: string) => T) => {
  const out = mkdtempSync(join(tmpdir(), "film-frames-"));
  try {
    const args = ["render", entry, "Film", ...more(out), ...conditions(base, browser)];
    const r = spawnSync(join(root, "node_modules/.bin/remotion"), args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
    if (r.status !== 0) throw new Error(`見比べる絵か音を書き出せない\n${(r.error?.message || r.stderr || r.stdout).slice(-1500)}`);
    return read(out);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
};

const shoot = (entry: string, base: string, browser: string, total: number) =>
  rendered(
    entry,
    base,
    browser,
    (out) => [out, "--sequence", "--image-format=png"],
    (out) => {
      const frames = filesIn(out).map((f) => sha(readFileSync(f)));
      /** 足りないまま比べると、両方に無いコマが「同じ」になる */
      if (frames.length !== total) throw new Error(`見比べる絵が ${frames.length}コマしか書き出せない（${total}コマ要る）`);
      return frames;
    },
  );

const chunkOf = (wav: Buffer, name: string) => {
  for (let at = 12; at + 8 <= wav.length; at += 8 + wav.readUInt32LE(at + 4) + (wav.readUInt32LE(at + 4) % 2)) if (wav.toString("latin1", at, at + 4) === name) return wav.subarray(at + 8, at + 8 + wav.readUInt32LE(at + 4));
  throw new Error(`書き出した音の形が読めない（${name.trim()} が無い）`);
};
/** 鳴り方は部品しだいで変わるので、声のファイルでなく、本番の書き出しの音を場面の長さで切って見る */
const listen = (entry: string, base: string, browser: string, scenes: TimedScene[]) =>
  rendered(
    entry,
    base,
    browser,
    (out) => [join(out, "sound.wav")],
    (out) => {
      const wav = readFileSync(join(out, "sound.wav"));
      const format = chunkOf(wav, "fmt ");
      const data = chunkOf(wav, "data");
      const perFrame = (format.readUInt32LE(4) / FPS) * format.readUInt16LE(12);
      const total = totalFrames(scenes);
      if (data.length !== total * perFrame) throw new Error(`見比べる音の長さが合わない（${data.length / perFrame}コマ分。${total}コマ要る）`);
      return scenes.map((s) => sha(data.subarray(s.from * perFrame, (s.from + s.length) * perFrame)));
    },
  );

export const drawAlone = (film: string, base: string, browser: string): Alone => {
  writeEntry(film, base);
  const scenes = timeline(readJson<Design>(paths(film, base).design), readJson<Manifest>(paths(film, base).manifest), FPS);
  return { scenes, alone: shoot(aloneEntry(film, base), base, browser, totalFrames(scenes)), sound: listen(paths(film, base).entry, base, browser, scenes) };
};
export const draw = (film: string, base: string, browser: string): Drawing => {
  const drawn = drawAlone(film, base, browser);
  return { ...drawn, frames: shoot(paths(film, base).entry, base, browser, totalFrames(drawn.scenes)) };
};

/** 道しるべの点の移動は、前の場面の終わりに始まると、次の場面の初めにこの秒まで残る */
const LINGER_SEC = 0.8;

/** except の外で、絵か音が元と違う場面の番号 */
export const movedScenes = (old: Drawing, now: Drawing, except: Set<number>) => {
  const moved = new Set(old.scenes.map((s) => s.id).filter((id) => !except.has(id) && !now.scenes.some((s) => s.id === id)));
  /** 前の場面から順に見る。前の場面が変わったかで、次の場面の比べ方が決まる */
  for (const [j, b] of now.scenes.entries()) {
    const i = old.scenes.findIndex((s) => s.id === b.id);
    const a = old.scenes[i];
    if (except.has(b.id)) continue;
    if (!a || a.length !== b.length || old.sound[i] !== now.sound[j]) {
      moved.add(b.id);
      continue;
    }
    const [p, q] = [old.scenes[i - 1]?.id, now.scenes[j - 1]?.id];
    /** 前の場面が直されたか、外れたか、変わっていれば、重なる間の本番の絵は違って当たり前 */
    const covered = p !== q || except.has(q) || moved.has(q) ? Math.ceil(LINGER_SEC * FPS) : 0;
    const differs = (x: string[], y: string[], k: number) => x[a.from + k] !== y[b.from + k];
    if (Array.from({ length: a.length }, (_, k) => k).some((k) => differs(old.alone, now.alone, k) || (k >= covered && differs(old.frames, now.frames, k)))) moved.add(b.id);
  }
  return [...moved].sort((x, y) => x - y);
};
