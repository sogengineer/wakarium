import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FPS, totalFrames } from "../src/parts/timeline.ts";
import type { Design, Made, Manifest } from "./design.ts";
import { paths, readJson, root, scenesOf, stop } from "./film.ts";
import { inputsOf, orderSha, pass, readProgress, shaOf, typecheck } from "./gate.ts";
import { type Failure, failure, hold, release, writeStatus } from "./job.ts";
import { readOrder } from "./order.ts";
import { madeResult } from "./result.ts";
import { PRIVATE } from "./rules.ts";
import { browserPath } from "./stage.ts";
import { takeTitle } from "./title.ts";

const [film] = process.argv.slice(2);
if (!film) stop("使い方: node scripts/render.ts <動画の名前>");
pass(film, "render");
const order = readOrder();
if (order) hold();
writeStatus(film, "rendering");
/** 注文で作るときは、書き出しで止まった理由も result.json に残す */
const fail: (kind: Failure, why: string, code?: number) => never = (kind, why, code = 2) => {
  if (order) failure(kind, why);
  return stop(why, code);
};
typecheck(film);

const { entry, manifest, still, made, mp4: out, poster } = paths(film);
const inputs = inputsOf(film);
const scenes = scenesOf(film);
const browser = browserPath();
const image = await takeTitle(film);
const { title } = readProgress(film);
if (title && title.image !== image) stop(`止めた: 題の1枚が、利用者の了承した絵と違う\n次: ${still} を利用者に見せ、node scripts/step.ts ${film} approve title <利用者の言葉を書いたファイル>`);

mkdirSync(join(root, "out"), { recursive: true });
/** out/ に置くと、ほかの動画の MP4 と名がぶつかる */
const scratch = mkdtempSync(join(tmpdir(), "film-"));
process.on("exit", () => rmSync(scratch, { recursive: true, force: true }));
const raw = join(scratch, "raw.mp4");

const run = (cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.status !== 0) fail("internal", `${cmd} が失敗した\n${(r.error?.message || r.stderr || r.stdout).slice(-1500)}`, 1);
  return r;
};

run(join(root, "node_modules/.bin/remotion"), ["render", entry, "Film", raw, "--log=error", `--browser-executable=${browser}`]);

const goal = "I=-16:TP=-1.5:LRA=11";
// biome-ignore lint/style/noNonNullAssertion: ffmpeg が成功すれば、測った値の JSON は必ず出る
const heard = JSON.parse(run("ffmpeg", ["-hide_banner", "-i", raw, "-af", `loudnorm=${goal}:print_format=json`, "-f", "null", "-"]).stderr.match(/\{[^{}]*"input_i"[^{}]*\}/)![0]);
const silent = !Number.isFinite(Number(heard.input_i));
const known = `measured_I=${heard.input_i}:measured_TP=${heard.input_tp}:measured_LRA=${heard.input_lra}:measured_thresh=${heard.input_thresh}:offset=${heard.target_offset}:linear=true`;
const level = silent ? [] : ["-af", `loudnorm=${goal}:${known}`];
run("ffmpeg", ["-v", "error", "-y", "-i", raw, "-c:v", "copy", ...level, "-ar", "48000", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out]);

/** 大きさの上限は、注文にあるときだけ。声は変えず、絵のビットレートを長さから割り出して2回で詰める */
const limit = order?.max_bytes ?? Number.POSITIVE_INFINITY;
const before = statSync(out).size;
if (before > limit) {
  const sec = totalFrames(scenes) / FPS;
  const rate = Math.floor((limit * 0.95 * 8) / sec - 165_000);
  if (rate < 100_000) fail("too_large", `${(limit / 1e6).toFixed(1)} MB には、字が読める画質で収まらない（${sec.toFixed(0)}秒）\n次: 動画を短くするか、上限を上げる`);
  const small = join(scratch, "small.mp4");
  const pass2 = ["-c:v", "libx264", "-preset", "slow", "-tune", "animation", "-b:v", String(rate), "-pix_fmt", "yuv420p", "-passlogfile", join(scratch, "pass")];
  run("ffmpeg", ["-v", "error", "-y", "-i", out, ...pass2, "-pass", "1", "-an", "-f", "null", "-"]);
  run("ffmpeg", ["-v", "error", "-y", "-i", out, ...pass2, "-pass", "2", "-c:a", "copy", "-movflags", "+faststart", small]);
  copyFileSync(small, out);
  console.log(`${(before / 1e6).toFixed(1)} MB を ${(statSync(out).size / 1e6).toFixed(1)} MB に詰めた`);
}

type Probed = { streams: { codec_type: string; width?: number; height?: number; avg_frame_rate?: string }[]; format: { duration: string } };
const { streams, format }: Probed = JSON.parse(run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", out]).stdout);
const v = streams.find((s) => s.codec_type === "video");
const a = streams.find((s) => s.codec_type === "audio");
const want = totalFrames(scenes) / FPS;
const checks: [string, boolean][] = [
  ["1920×1080", v?.width === 1920 && v?.height === 1080],
  [`${FPS}fps`, v?.avg_frame_rate === `${FPS}/1`],
  ["音声あり", Boolean(a)],
  [`長さ ${Number(format.duration).toFixed(2)}秒（予定 ${want.toFixed(2)}秒）`, Math.abs(Number(format.duration) - want) <= 0.2],
  ...(Number.isFinite(limit) ? [[`大きさ ${(limit / 1e6).toFixed(1)} MB 以内`, statSync(out).size <= limit] satisfies [string, boolean]] : []),
];
run("ffmpeg", ["-v", "error", "-y", "-ss", String((scenes[0].length - 2) / FPS), "-i", out, "-frames:v", "1", "-q:v", "2", poster]);

for (const [what, ok] of checks) console.log(`${ok ? "○" : "×"} ${what}`);
if (silent) console.log("声は無音のまま。渡す前に、本物の声で作り直す");
const inside = (readJson<Design>(paths(film).design).images ?? []).filter((p) => PRIVATE.test(p.license));
if (inside.length) console.log(`公開の許可が無い画像がある: ${inside.map((p) => p.id).join("、")}。自分用や内部向けなら、このままでよい。公開するなら、替えて書き出し直す`);
console.log(`${(statSync(out).size / 1e6).toFixed(1)} MB → ${out}`);
console.log(`最初の1枚 → ${poster}`);
if (!checks.every(([, ok]) => ok)) {
  /** 上限を超える MP4 を残すと、頼んだ側が受け取ってしまう */
  if (statSync(out).size > limit) {
    rmSync(out);
    fail("too_large", `詰めても ${(limit / 1e6).toFixed(1)} MB に収まらない`, 1);
  }
  fail(
    "internal",
    `書き出した MP4 が検査に通らない: ${checks
      .filter(([, ok]) => !ok)
      .map(([what]) => what)
      .join("、")}`,
    1,
  );
}
if (inputsOf(film) !== inputs) {
  rmSync(out);
  stop("書き出している間に中身が変わったので、MP4 を消した。もう一度流す", 1);
}
const { voice } = readJson<Manifest>(manifest).lines[0];
const record: Made = { inputs, mp4: shaOf(out), title: readJson<Design>(paths(film).design).meta.title, voice, at: new Date().toISOString(), order: orderSha() };
writeFileSync(made, `${JSON.stringify(record, null, 2)}\n`);
console.log(`使った物の指紋 → ${made}`);
if (order) {
  madeResult(film, order, Number(format.duration), run);
  writeStatus(film);
  release();
}
