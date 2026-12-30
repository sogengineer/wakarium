import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { beats, paceOf } from "../template/scripts/beats.ts";
import type { Design, Manifest, ManifestLine, SpokenVoice } from "../template/scripts/design.ts";

const USAGE = `使い方（声のエンジンは先に起こしておく。口は VOICEVOX と同じ形の HTTP）:
  node voice.ts list
  node voice.ts try  --design <設計図> --line <聞き比べる line_id> --speaker <番号,番号,…> [--speed 1.0] --out <フォルダ>
  node voice.ts pace --design <設計図> --picked <try が作った中で、利用者が選んだ WAV>   速さを測り、選んだ声を設計図に書く
  node voice.ts make --design <設計図> --out <フォルダ> [--only <作り直す line_id を , で>]   設計図に書いた声で作る
  node voice.ts make --silent --design <設計図> --out <フォルダ>   エンジン無しで、同じ長さの無音を作る
  node voice.ts readings --design <設計図> --out <フォルダ>   文と読みを並べ、読みの分かれる字を知らせる
  エンジンの場所は --url か環境変数 TTS_URL（ふだんは http://127.0.0.1:10101）`;

const stop: (why: string, code?: number) => never = (why, code = 2) => {
  console.error(why);
  process.exit(code);
};

const RATE = 44100;
/** 土台の src/parts/timeline.ts と同じ数え方（コマの数）。違うと、ここで通った声が書き出しの前で止まる */
const FPS = 30;
const [LEAD, GAP, TAIL] = [9, 8, 12];
const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string", default: process.env.TTS_URL ?? "http://127.0.0.1:10101" },
    speaker: { type: "string" },
    out: { type: "string" },
    line: { type: "string" },
    picked: { type: "string" },
    design: { type: "string" },
    only: { type: "string" },
    speed: { type: "string", default: "1" },
    silent: { type: "boolean", default: false },
  },
});
const speed = Number(opt.speed);
if (!(speed > 0)) stop(`--speed が数でない「${opt.speed}」`);

const ask = async (path: string, params: Record<string, string> = {}, init: RequestInit = {}) => {
  const url = `${opt.url}${path}?${new URLSearchParams(params)}`;
  const res = await fetch(url, init).catch((e: Error & { cause?: Error }) => stop(`声のエンジンにつながらない（${opt.url}）: ${e.cause?.message ?? e.message}`));
  if (!res.ok) throw new Error(`${path} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res;
};
const post = (path: string, params: Record<string, string>, body?: object) => ask(path, params, { method: "POST", headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });

const wavSeconds = (buf: Buffer) => {
  let at = 12;
  let rate = 0;
  let align = 0;
  while (at + 8 <= buf.length) {
    const id = buf.toString("ascii", at, at + 4);
    const size = buf.readUInt32LE(at + 4);
    if (id === "fmt ") {
      rate = buf.readUInt32LE(at + 12);
      align = buf.readUInt16LE(at + 20);
    }
    if (id === "data") return Math.min(size, buf.length - at - 8) / align / rate;
    at += 8 + size + (size % 2);
  }
  throw new Error("WAV の長さを読めない");
};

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

/** 番号は、エンジンや版が違えば別の声を指す */
const engineName = async () => {
  const { brand_name, name }: { brand_name?: string; name: string } = await (await ask("/engine_manifest")).json();
  return `${brand_name ?? name} ${await (await ask("/version")).json()}`;
};
const sameVoice = (a?: SpokenVoice | null, b?: SpokenVoice | null) => a?.speaker === b?.speaker && a?.speed === b?.speed && a?.engine === b?.engine;

type Query = { accent_phrases: { moras: { text: string }[]; pause_mora: object | null }[] };
const say = async (text: string, { speaker, speed }: { speaker: string; speed: number }) => {
  const query: Query = await (await post("/audio_query", { speaker, text })).json();
  Object.assign(query, { speedScale: speed, prePhonemeLength: 0.05, postPhonemeLength: 0.05, outputSamplingRate: RATE, outputStereo: false });
  const kana = query.accent_phrases.map((p) => p.moras.map((m) => m.text).join("") + (p.pause_mora ? "、" : "")).join("");
  return { wav: Buffer.from(await (await post("/synthesis", { speaker }, query)).arrayBuffer()), kana };
};

const list = async () => {
  const speakers: { name: string; styles: { id: number; name: string }[] }[] = await (await ask("/speakers")).json();
  for (const s of speakers) for (const style of s.styles) console.log(`${style.id}\t${s.name}（${style.name}）`);
};

const tryVoices = async () => {
  if (!opt.speaker || !opt.out || !opt.design || !opt.line) stop(USAGE);
  const line = readDesign(opt.design)
    .scenes.flatMap((s) => s.lines)
    .find((l) => l.line_id === opt.line);
  if (!line) stop(`${opt.line} は設計図に無い`);
  const engine = await engineName();
  mkdirSync(opt.out, { recursive: true });
  for (const speaker of opt.speaker.split(",")) {
    const voice = { speaker, speed, engine };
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
  const now = await engineName();
  if (voice.engine !== now) stop(`止めた: 声を選んだときのエンジン（${voice.engine}）と、いまのエンジン（${now}）が違う\n次: 元のエンジンを起こすか、voice.ts try で選び直してもらう`);
};

const pace = async () => {
  if (!opt.design || !opt.picked) stop(USAGE);
  if (!existsSync(`${opt.picked}.json`)) stop(`${opt.picked} は、try が作った声でない`);
  const voice: SpokenVoice = JSON.parse(readFileSync(`${opt.picked}.json`, "utf8"));
  await sameEngine(voice);
  const d = readDesign(opt.design);
  const longest = d.scenes
    .flatMap((s) => s.lines)
    .sort((a, b) => beats(b.speech) - beats(a.speech))
    .slice(0, 4);
  let said = 0;
  let sec = 0;
  for (const l of longest) {
    said += beats(l.speech);
    sec += wavSeconds((await say(l.speech, voice)).wav);
  }
  d.meta.voice = { ...voice, beats_per_sec: Number((said / sec).toFixed(2)) };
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

const make = async () => {
  if (!opt.design || !opt.out) stop(USAGE);
  const plan = readDesign(opt.design);
  const { scenes, meta } = plan;
  if (!opt.silent && !meta.voice) stop("止めた: 利用者が選んだ声が、設計図にまだ無い\n次: voice.ts try で聞き比べてもらい、選ばれた WAV を voice.ts pace --picked に渡す");
  const voice = opt.silent || !meta.voice ? null : { speaker: meta.voice.speaker, speed: meta.voice.speed, engine: meta.voice.engine };
  if (voice) await sameEngine(voice);
  mkdirSync(opt.out, { recursive: true });
  const lines = scenes.flatMap((s) => s.lines);
  const out = opt.out;
  const kept = new Map(opt.only ? readManifest(out).lines.map((l): [string, ManifestLine] => [l.line_id, l]) : []);
  for (const id of opt.only?.split(",") ?? [])
    if (!lines.some((l) => l.line_id === id)) stop(`${id} は設計図に無い`);
    else kept.delete(id);
  const stale = lines.filter((l) => opt.only && !opt.only.split(",").includes(l.line_id) && (kept.get(l.line_id)?.speech !== l.speech || kept.get(l.line_id)?.caption !== l.caption || !sameVoice(kept.get(l.line_id)?.voice, voice)));
  if (stale.length) stop(`文か声が設計図と違うのに、作り直す物に入っていない: ${stale.map((l) => l.line_id).join(",")}`);
  const made = lines.map((l) => kept.get(l.line_id));
  let next = 0;
  const worker = async () => {
    while (next < lines.length) {
      const at = next++;
      if (made[at]) continue;
      const l = lines[at];
      const { wav, kana } = voice ? await say(l.speech, voice) : { wav: silence(beats(l.speech) / paceOf(plan)), kana: null };
      const file = `${l.line_id}.wav`;
      writeFileSync(join(out, file), wav);
      made[at] = { line_id: l.line_id, file, duration_sec: Number(wavSeconds(wav).toFixed(3)), caption: l.caption, speech: l.speech, kana, voice, sha: fingerprint(wav) };
    }
  };
  await Promise.all([worker(), worker()]);
  const lineup = made.filter((l) => l !== undefined);
  writeFileSync(join(opt.out, "manifest.json"), `${JSON.stringify({ lines: made }, null, 1)}\n`);
  const sec = lineup.reduce((sum, l) => sum + l.duration_sec, 0);
  console.log(`${lineup.length}文 声の合計 ${sec.toFixed(1)}秒${opt.silent ? "（無音）" : ""} → ${opt.out}`);
  const spoken = new Map(lineup.map((l) => [l.line_id, l.duration_sec]));
  let total = 0;
  let outside = 0;
  for (const s of scenes) {
    const long = (LEAD + s.lines.reduce((sum, l) => sum + Math.ceil((spoken.get(l.line_id) ?? Number.NaN) * FPS), 0) + GAP * (s.lines.length - 1) + TAIL) / FPS;
    total += long;
    if (long >= 3 && long <= 8.1) continue;
    outside++;
    console.log(`場面${s.scene_id} は ${long.toFixed(1)}秒で${long < 3 ? "短い" : "長い"}（3〜8秒の外）: ${s.lines.map((l) => l.line_id).join(",")}`);
  }
  const [least, most] = meta.target_sec ?? [0, Number.POSITIVE_INFINITY];
  console.log(`動画の長さは ${total.toFixed(1)}秒${total < least || total > most ? `で${total < least ? "短い" : "長い"}（頼まれた ${least}〜${most}秒の外）` : ""}`);
  if (outside || total < least || total > most) stop("次: 絵を描く前に、文の長さを直し（SKILL.md の手順7）、変えた文だけ make --only で作り直す", 1);
  if (!opt.silent) console.log("次: voice.ts readings で、全部の読みを確かめる");
};

const COMMANDS: Record<string, () => unknown> = { list, try: tryVoices, pace, make, readings };
const run = COMMANDS[positionals[0]];
if (!run) stop(USAGE);
await run();
