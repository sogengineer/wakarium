import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FPS, totalFrames } from "../src/parts/timeline.ts";
import type { Design, Made, Manifest } from "./design.ts";
import { paths, readJson, root, scenesOf, stop, stopped } from "./film.ts";
import { checkKept, comparePictures, inputsOf, notesOf, orderSha, partsOf, pass, RESULT, readProgress, shaOf, typecheck } from "./gate.ts";
import { FAILURES, type Failure, failure, hold, release, writeResult, writeStatus } from "./job.ts";
import { orderChanged, orderText, readOrder } from "./order.ts";
import { conditions, drawAlone, frozen } from "./pictures.ts";
import { madeResult } from "./result.ts";
import { PRIVATE } from "./rules.ts";
import { sceneShas } from "./scene-sha.ts";
import { browserPath } from "./stage.ts";
import { takeTitle } from "./title.ts";

const [film] = process.argv.slice(2);
if (!film) stop("使い方: node scripts/render.ts <動画の名前>");
/**
 * 注文で作るときは、書き出しがどこで止まっても、失敗を result.json に残して lock を放す。
 * 手順が欠けて断るときだけは、エージェントが直して続けるので、lock も前の結果もそのままにする。
 */
let refused = false;
if (orderText() !== null) {
  hold();
  let thrown = "";
  process.on("uncaughtExceptionMonitor", (e) => {
    thrown = e.message;
  });
  process.on("exit", (code) => {
    if (code !== 0 && !refused) failure(Object.hasOwn(FAILURES, stopped.kind) ? (stopped.kind as Failure) : "internal", thrown || stopped.why || "書き出しが途中で止まった");
  });
}
const order = readOrder();
pass(film, "render", () => {
  refused = true;
});
writeStatus(film, "rendering");
typecheck(film);

const { manifest, still, made, mp4: out, poster } = paths(film);
const inputs = inputsOf(film);
const parts = partsOf(root);
const notes = notesOf(film);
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
  if (r.status !== 0) stop(`${cmd} が失敗した\n${(r.error?.message || r.stderr || r.stdout).slice(-1500)}`, 1);
  return r;
};

/** 注文の動画は、固めた写しから書き出し、場面を見比べる値も同じ写しから描く */
const revised = order?.revise;
const source = order ? frozen(film, root, "now") : root;
if (order && inputsOf(film, source) !== inputs) stop("書き出している間に中身が変わった。もう一度流す", 1);
/** 元も1度だけ写して固める。元を読み直すと、途中の書き換えで照らしと結果が食い違う */
const original = revised ? frozen(film, revised.project_dir, "base") : null;
/** 注文の動画は、直しの元になる。後で描き直した絵と同じになるように、同じ条件で書き出す */
const how = order ? conditions(source, browser) : ["--log=error", `--browser-executable=${browser}`];

/** ここから MP4 を作り直すので、前の made を消す。残すと、途中で強制終了された後に読まれる */
if (order) rmSync(RESULT, { force: true });
run(join(root, "node_modules/.bin/remotion"), ["render", paths(film, source).entry, "Film", raw, ...how]);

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
  if (rate < 100_000) {
    /** 上限を超える MP4 を残すと、頼んだ側が受け取ってしまう */
    rmSync(out);
    stop(`${(limit / 1e6).toFixed(1)} MB には、字が読める画質で収まらない（${sec.toFixed(0)}秒）\n次: 動画を短くするか、上限を上げる`, 2, "too_large");
  }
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
    stop(`詰めても ${(limit / 1e6).toFixed(1)} MB に収まらない`, 1, "too_large");
  }
  stop(
    `書き出した MP4 が検査に通らない: ${checks
      .filter(([, ok]) => !ok)
      .map(([what]) => what)
      .join("、")}`,
    1,
  );
}
const unchanged = () => {
  if (inputsOf(film) === inputs && partsOf(root) === parts && notesOf(film) === notes) return;
  rmSync(out);
  stop("書き出している間に中身が変わったので、MP4 を消した。もう一度流す", 1);
};
let shas = new Map<number, string>();
if (original && revised) {
  /** 直しは、結果を書く直前に、指していない場面が元のままかを、描いた絵で比べ直す */
  shas = comparePictures(film, source, original, revised.fixes);
} else if (order) {
  /** 値が作れないだけなら、書き出せた動画を失敗にしない */
  try {
    shas = sceneShas(film, source, drawAlone(film, source, browser));
  } catch (e) {
    console.error(`場面を見比べる値を作れない: ${(e as Error).message}`);
  }
}
const moved = original ? checkKept(film, false, source, original) : null;
if (moved) {
  for (const f of [out, poster]) rmSync(f, { force: true });
  stop(moved, 1, "check_failed");
}
const result = order ? madeResult(film, order, Number(format.duration), run, shas, source) : null;
/** 見比べも結果の組み立ても長いので、その間の書き換えを全部の後で照らす */
unchanged();
/** 別の注文に差し替わっていれば、できた物はその注文の動画ではない */
if (orderChanged()) {
  for (const f of [out, poster]) rmSync(f, { force: true });
  stop("書き出している間に注文が変わったので、MP4 を消した\n次: node scripts/job.ts start からやり直す", 1);
}
const { voice } = readJson<Manifest>(manifest).lines[0];
const record: Made = { inputs, parts, mp4: shaOf(out), title: readJson<Design>(paths(film).design).meta.title, voice, at: new Date().toISOString(), order: orderSha(), notes, ...(order ? { one_page: true } : {}) };
writeFileSync(made, `${JSON.stringify(record, null, 2)}\n`);
console.log(`使った物の指紋 → ${made}`);
if (result) {
  writeResult(result);
  writeStatus(film);
  release();
}
