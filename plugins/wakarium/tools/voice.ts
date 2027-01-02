import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { beats, paceOf } from "../template/scripts/beats.ts";
import type { Design, Manifest, ManifestLine, Progress, SpokenVoice } from "../template/scripts/design.ts";
import { DEFAULT_URL, EngineDown, engineAt, RATE, SAMPLE_TEXT, wavSeconds } from "../template/scripts/engine.ts";
import { paths, writeWhole } from "../template/scripts/film.ts";
import { refuseBaseWrite } from "../template/scripts/order.ts";
import { FPS, layScene, outsideScene, SCENE_SEC } from "../template/src/parts/timeline.ts";

const USAGE = `使い方（声のエンジンは先に起こしておく。口は VOICEVOX と同じ形の HTTP）:
  node voice.ts list [--json]
  node voice.ts sample --speaker <番号> [--speed 1.0] --out <出すWAV>   決まった1文を読ませ、結果を JSON で返す（設計図は要らない）
  node voice.ts try  --design <設計図> --line <聞き比べる line_id> --speaker <番号,番号,…> [--speed 1.0] --out <フォルダ>
  node voice.ts pace --design <設計図> --picked <try が作った中で、利用者が選んだ WAV>   速さを測り、選んだ声を設計図に書く
  node voice.ts make --design <設計図> --out <フォルダ> [--only <作り直す line_id を , で>]   設計図に書いた声で作る
  node voice.ts make --silent --design <設計図> --out <フォルダ>   エンジン無しで、同じ長さの無音を作る
  node voice.ts readings --design <設計図> --out <フォルダ>   文と読みを並べ、読みの分かれる字を知らせる
  エンジンの場所は --url か環境変数 TTS_URL（ふだんは http://127.0.0.1:10101）`;

/** sample と --json は、プログラムが読むので、止まる理由も JSON で返す */
const machine = () => process.argv.includes("--json") || process.argv[2] === "sample";
const stop: (why: string, code?: number, kind?: string) => never = (why, code = 2, kind = "internal") => {
  if (machine()) console.log(JSON.stringify({ ok: false, error: { kind, field: null, message: why } }));
  else console.error(why);
  process.exit(code);
};
/** 引数の読み違いや思わぬ失敗も、JSON で返す */
process.on("uncaughtException", (e) => {
  if (e instanceof EngineDown) stop(e.message, 2, "voice_engine_down");
  if (machine()) stop(e.message, 1);
  console.error(e);
  process.exit(1);
});

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string", default: process.env.TTS_URL ?? DEFAULT_URL },
    speaker: { type: "string" },
    out: { type: "string" },
    line: { type: "string" },
    picked: { type: "string" },
    design: { type: "string" },
    only: { type: "string" },
    speed: { type: "string", default: "1" },
    silent: { type: "boolean", default: false },
    json: { type: "boolean", default: false },
  },
});
const speed = Number(opt.speed);
if (!(speed > 0)) stop(`--speed が数でない「${opt.speed}」`);

const engine = engineAt(opt.url);
const say = engine.say;

const silence = (sec: number) => {
  const size = Math.round(sec * RATE) * 2;
  const buf = Buffer.alloc(44 + size);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + size, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(size, 40);
  return buf;
};

const sameVoice = (a?: SpokenVoice | null, b?: SpokenVoice | null) => a?.speaker === b?.speaker && a?.speed === b?.speed && a?.engine === b?.engine;

const list = async () => {
  const voices = await engine.voices();
  if (!opt.json) {
    for (const v of voices) console.log(`${v.speaker}\t${v.name}`);
    return;
  }
  const license = await engine.licenses();
  console.log(JSON.stringify({ ok: true, engine: await engine.name(), voices: voices.map((v) => ({ speaker: v.speaker, name: v.name, license: license(v) })) }));
};

/** 頼む前に声を聞くための1本。取っておくのは呼んだ側 */
const sample = async () => {
  if (!opt.speaker || !opt.out) stop(USAGE);
  const found = (await engine.voices()).find((v) => v.speaker === opt.speaker);
  if (!found) stop(`声の番号 ${opt.speaker} は、エンジンの一覧に無い`, 2, "voice_unavailable");
  refuseBaseWrite(opt.out);
  const { wav } = await say(SAMPLE_TEXT, { speaker: found.speaker, speed });
  writeFileSync(opt.out, wav);
  console.log(JSON.stringify({ ok: true, file: opt.out, seconds: Number(wavSeconds(wav).toFixed(2)), text: SAMPLE_TEXT, speaker: found.speaker, name: found.name, speed, engine: await engine.name() }));
};

const tryVoices = async () => {
  if (!opt.speaker || !opt.out || !opt.design || !opt.line) stop(USAGE);
  const line = readDesign(opt.design)
    .scenes.flatMap((s) => s.lines)
    .find((l) => l.line_id === opt.line);
  if (!line) stop(`${opt.line} は設計図に無い`);
  const name = await engine.name();
  refuseBaseWrite(opt.out);
  mkdirSync(opt.out, { recursive: true });
  for (const speaker of opt.speaker.split(",")) {
    const voice = { speaker, speed, engine: name };
    const { wav, kana } = await say(line.speech, voice);
    const file = join(opt.out, `voice-${speaker}-x${speed}.wav`);
    writeFileSync(file, wav);
    writeFileSync(`${file}.json`, JSON.stringify(voice));
    console.log(`${file} 速さ${speed} ${wavSeconds(wav).toFixed(1)}秒 読み: ${kana}`);
  }
};

const fingerprint = (buf: Buffer) => createHash("sha256").update(buf).update("\0").digest("hex");
const readDesign = (path: string): Design => JSON.parse(readFileSync(path, "utf8"));
const readManifest = (dir: string): Manifest => JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

const sameEngine = async (voice: SpokenVoice) => {
  const now = await engine.name();
  if (voice.engine !== now) stop(`止めた: 声を選んだときのエンジン（${voice.engine}）と、いまのエンジン（${now}）が違う\n次: 元のエンジンを起こすか、voice.ts try で選び直してもらう`);
};

const pace = async () => {
  if (!opt.design || !opt.picked) stop(USAGE);
  if (!existsSync(`${opt.picked}.json`)) stop(`${opt.picked} は、try が作った声でない`);
  const voice: SpokenVoice = JSON.parse(readFileSync(`${opt.picked}.json`, "utf8"));
  pointedScenes(opt.design);
  refuseBaseWrite(opt.design);
  await sameEngine(voice);
  const d = readDesign(opt.design);
  const longest = d.scenes
    .flatMap((s) => s.lines)
    .sort((a, b) => beats(b.speech) - beats(a.speech))
    .slice(0, 4);
  d.meta.voice = {
    ...voice,
    beats_per_sec: await engine.pace(
      voice,
      longest.map((l) => l.speech),
    ),
  };
  writeFileSync(opt.design, `${JSON.stringify(d, null, 2)}\n`);
  console.log(`1秒に ${d.meta.voice.beats_per_sec}拍（${longest.length}文で測った）→ ${opt.design}\n次: check-design.ts --fill で秒を計算し直し、外れた場面の文の長さを直してから make`);
};

const DOUBTFUL = /[外中間方上下生行何辛開止触角側額縁床市場]|(?<!真)空(?!気)|今日|明日|昨日|一日|人気|上手|下手|大人|最中|一時|十分|分別|目下|工夫|表[がをにはの]/g;
const readings = () => {
  if (!opt.design || !opt.out) stop(USAGE);
  const made = new Map(readManifest(opt.out).lines.map((l) => [l.line_id, l]));
  let doubtful = 0;
  for (const l of readDesign(opt.design).scenes.flatMap((s) => s.lines)) {
    const marks = [...new Set([...l.speech.matchAll(DOUBTFUL)].map(([w]) => w))];
    if (marks.length) doubtful++;
    console.log(`${l.line_id} ${l.speech}\n  読み: ${made.get(l.line_id)?.kana ?? "（無し）"}${marks.length ? `\n  読みが分かれる字: ${marks.join("・")}` : ""}`);
  }
  console.log(`読みが分かれる字のある文 ${doubtful}つ。違っていたら speech をかなで書き、check-design.ts --fill の後に make --only で作り直す`);
};

const kindOf = (text: string) => {
  try {
    return (JSON.parse(text) as { kind?: unknown }).kind;
  } catch {
    return null;
  }
};
/** 直しの注文があるときは、その注文で直しを始めたフォルダにだけ書く。ほかは元の動画かもしれない */
const ordered = (job: Progress["job"]) => {
  const path = process.env.WAKARIUM_ORDER;
  if (!path) return;
  if (!existsSync(path)) stop(`止めた: 注文のファイルが無い: ${path}`);
  const text = readFileSync(path, "utf8");
  if (kindOf(text) !== "new" && job?.sha !== createHash("sha256").update(text).digest("hex")) stop("止めた: この作業フォルダは、この直しの注文で始めた物でない\n次: 直しを始めた作業フォルダの設計図と声を指す。まだなら node scripts/job.ts start");
};

/** 直しで声を作ってよい場面と、作り直さない文。job.ts start の記録を見る。注文が渡されないことがある */
const pointedScenes = (design: string) => {
  const progress = join(dirname(design), "progress.json");
  const { job } = existsSync(progress) ? (JSON.parse(readFileSync(progress, "utf8")) as Progress) : ({} as Progress);
  if (job?.pointed && !job.sha) stop("止めた: 直しの始めの手順が終わっていない\n次: node scripts/job.ts start からやり直す");
  ordered(job);
  if (!job?.pointed) return null;
  return { scenes: new Set(job.pointed), locked: new Set(job.locked) };
};

/** 出し先を取り違えると、元の動画の声を書き換える。直しでは、設計図と同じ作業フォルダの声だけに書く */
const ownVoice = (design: string, out: string) => {
  const src = dirname(resolve(design));
  const { voice } = paths(basename(src), realpathSync(resolve(src, "../../..")));
  if (!existsSync(out) || realpathSync(out) !== voice) stop(`止めた: 直しの声の出し先が、この作業フォルダの物でない: ${out}\n次: --out に ${voice} を指す`);
};

const make = async () => {
  if (!opt.design || !opt.out) stop(USAGE);
  const plan = readDesign(opt.design);
  const { scenes, meta } = plan;
  if (!opt.silent && !meta.voice) stop("止めた: 利用者が選んだ声が、設計図にまだ無い\n次: voice.ts try で聞き比べてもらい、選ばれた WAV を voice.ts pace --picked に渡す");
  const voice = opt.silent || !meta.voice ? null : { speaker: meta.voice.speaker, speed: meta.voice.speed, engine: meta.voice.engine };
  const pointed = pointedScenes(opt.design);
  if (pointed && opt.silent) stop("止めた: 直しでは、無音の声を作らない");
  if (pointed) ownVoice(opt.design, opt.out);
  if (voice && !pointed) await sameEngine(voice);
  mkdirSync(opt.out, { recursive: true });
  const lines = scenes.flatMap((s) => s.lines);
  /** 声は番号ごとに1ファイルなので、重なると指していない場面の声に上書きする */
  const twice = lines.filter((l, i) => lines.findIndex((o) => o.line_id === l.line_id) !== i).map((l) => l.line_id);
  if (pointed && twice.length) stop(`止めた: 文の番号が重なっている: ${[...new Set(twice)].join(",")}\n次: check-design.ts で設計図を直す`);
  const out = opt.out;
  const kept = new Map(pointed || opt.only ? readManifest(out).lines.map((l): [string, ManifestLine] => [l.line_id, l]) : []);
  const differs = (l: Design["scenes"][number]["lines"][number]) => kept.get(l.line_id)?.speech !== l.speech || kept.get(l.line_id)?.caption !== l.caption;
  const here = pointed ? scenes.filter((s) => pointed.scenes.has(s.scene_id)).flatMap((s) => s.lines) : lines;
  /** 直しでは、--only が無くても全部は作り直さない。指した場面の、変わった文だけを作る */
  const only = opt.only?.split(",") ?? (pointed ? here.filter(differs).map((l) => l.line_id) : null);
  const mine = here.filter((l) => !pointed?.locked.has(l.line_id));
  const beyond = (only ?? []).filter((id) => lines.some((l) => l.line_id === id) && !mine.some((l) => l.line_id === id));
  if (beyond.length) stop(`止めた: 指していない場面の声は作り直さない: ${beyond.join(",")}`);
  for (const id of only ?? []) if (!lines.some((l) => l.line_id === id)) stop(`${id} は設計図に無い`);
  const stale = lines.filter((l) => only && !only.includes(l.line_id) && (differs(l) || !sameVoice(kept.get(l.line_id)?.voice, voice)));
  if (stale.length) stop(`文か声が設計図と違うのに、作り直す物に入っていない: ${stale.map((l) => l.line_id).join(",")}`);
  for (const id of only ?? []) kept.delete(id);
  /** 直しで作る物が無ければ、エンジンを呼ばない */
  if (voice && pointed && only?.length) await sameEngine(voice);
  const made = lines.map((l) => kept.get(l.line_id));
  let next = 0;
  const worker = async () => {
    while (next < lines.length) {
      const at = next++;
      if (made[at]) continue;
      const l = lines[at];
      const { wav, kana } = voice ? await say(l.speech, voice) : { wav: silence(beats(l.speech) / paceOf(plan)), kana: null };
      /** 直しでは中身から名を作る。文の番号から作ると、書き方しだいで別の文の声に上書きする */
      const file = `${pointed ? fingerprint(wav) : l.line_id}.wav`;
      writeWhole(join(out, file), wav);
      made[at] = { line_id: l.line_id, file, duration_sec: Number(wavSeconds(wav).toFixed(3)), caption: l.caption, speech: l.speech, kana, voice, sha: fingerprint(wav) };
    }
  };
  await Promise.all([worker(), worker()]);
  const lineup = made.filter((l) => l !== undefined);
  writeWhole(join(opt.out, "manifest.json"), `${JSON.stringify({ lines: made }, null, 1)}\n`);
  const sec = lineup.reduce((sum, l) => sum + l.duration_sec, 0);
  console.log(`${lineup.length}文 声の合計 ${sec.toFixed(1)}秒${opt.silent ? "（無音）" : ""} → ${opt.out}`);
  const spoken = new Map(lineup.map((l) => [l.line_id, l.duration_sec]));
  let total = 0;
  let outside = 0;
  for (const s of scenes) {
    const { length } = layScene(
      s.lines.map((l) => spoken.get(l.line_id) ?? Number.NaN),
      FPS,
    );
    total += length / FPS;
    const out = outsideScene(length);
    if (!out) continue;
    outside++;
    console.log(`場面${s.scene_id} は ${(length / FPS).toFixed(1)}秒で${out === "short" ? "短い" : "長い"}（${SCENE_SEC.least}〜${SCENE_SEC.most}秒の外）: ${s.lines.map((l) => l.line_id).join(",")}`);
  }
  const [least, most] = meta.target_sec ?? [0, Number.POSITIVE_INFINITY];
  console.log(`動画の長さは ${total.toFixed(1)}秒${total < least || total > most ? `で${total < least ? "短い" : "長い"}（頼まれた ${least}〜${most}秒の外）` : ""}`);
  if (outside || total < least || total > most) stop("次: 絵を描く前に、文の長さを直し（SKILL.md の手順7）、変えた文だけ make --only で作り直す", 1);
  if (!opt.silent) console.log("次: voice.ts readings で、全部の読みを確かめる");
};

const COMMANDS: Record<string, () => unknown> = { list, sample, try: tryVoices, pace, make, readings };
const run = COMMANDS[positionals[0]];
if (!run) stop(USAGE);
await run();
