import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { totalFrames } from "../src/parts/timeline.ts";
import { FPS, openFilm, root, sayLongScenes } from "./film.mjs";

const [film] = process.argv.slice(2);
if (!film) {
  console.error("使い方: node scripts/render.mjs <動画の名前>");
  process.exit(2);
}

const { entry, scenes } = openFilm(film);
mkdirSync(join(root, "out"), { recursive: true });
const raw = join(root, "out", `${film}-raw.mp4`);
const out = join(root, "out", `${film}.mp4`);
const poster = join(root, "out", `${film}.jpg`);

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.status !== 0) {
    console.error(`${cmd} が失敗した\n${(r.error?.message || r.stderr || r.stdout).slice(-1500)}`);
    process.exit(1);
  }
  return r;
};

run(join(root, "node_modules/.bin/remotion"), ["render", entry, "Film", raw, "--log=error"]);

const goal = "I=-16:TP=-1.5:LRA=11";
const heard = JSON.parse(run("ffmpeg", ["-hide_banner", "-i", raw, "-af", `loudnorm=${goal}:print_format=json`, "-f", "null", "-"]).stderr.match(/\{[^{}]*"input_i"[^{}]*\}/)[0]);
const silent = !Number.isFinite(Number(heard.input_i));
const known = `measured_I=${heard.input_i}:measured_TP=${heard.input_tp}:measured_LRA=${heard.input_lra}:measured_thresh=${heard.input_thresh}:offset=${heard.target_offset}:linear=true`;
const level = silent ? [] : ["-af", `loudnorm=${goal}:${known}`];
run("ffmpeg", ["-v", "error", "-y", "-i", raw, "-c:v", "copy", ...level, "-ar", "48000", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out]);
rmSync(raw);

const { streams, format } = JSON.parse(run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", out]).stdout);
const v = streams.find((s) => s.codec_type === "video");
const a = streams.find((s) => s.codec_type === "audio");
const want = totalFrames(scenes) / FPS;
const checks = [
  ["1920×1080", v?.width === 1920 && v?.height === 1080],
  [`${FPS}fps`, v?.avg_frame_rate === `${FPS}/1`],
  ["音声あり", Boolean(a)],
  [`長さ ${Number(format.duration).toFixed(2)}秒（予定 ${want.toFixed(2)}秒）`, Math.abs(Number(format.duration) - want) <= 0.2],
];
run("ffmpeg", ["-v", "error", "-y", "-ss", String((scenes[0].length - 2) / FPS), "-i", out, "-frames:v", "1", "-q:v", "2", poster]);

for (const [what, ok] of checks) console.log(`${ok ? "○" : "×"} ${what}`);
if (silent) console.log("声は無音のまま。渡す前に、本物の声で作り直す");
console.log(`${(statSync(out).size / 1e6).toFixed(1)} MB → ${out}`);
console.log(`最初の1枚 → ${poster}`);
sayLongScenes(scenes);
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
