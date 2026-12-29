import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const USAGE = `使い方（声のエンジンは先に起こしておく。口は VOICEVOX と同じ形の HTTP）:
  node voice.mjs list
  node voice.mjs try  --speaker <番号,番号,…> --out <フォルダ> --text <聞き比べる文>
  node voice.mjs pace --speaker <番号> --design <設計図> [--speed 1.0]   選んだ声の速さを測り、設計図に書く
  node voice.mjs make --speaker <番号> --design <設計図> --out <フォルダ> [--speed 1.0] [--only <作り直す line_id を , で>]
  node voice.mjs make --silent --design <設計図> --out <フォルダ>   エンジン無しで、同じ長さの無音を作る
  node voice.mjs readings --design <設計図> --out <フォルダ>   文と読みを並べ、読みの分かれる字を知らせる
  エンジンの場所は --url か環境変数 TTS_URL（ふだんは http://127.0.0.1:10101）`;

const stop = (why, code = 2) => {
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
    text: { type: "string" },
    design: { type: "string" },
    only: { type: "string" },
    speed: { type: "string", default: "1" },
    silent: { type: "boolean", default: false },
  },
});
const speed = Number(opt.speed);
if (!(speed > 0)) stop(`--speed が数でない「${opt.speed}」`);

const ask = async (path, params = {}, init = {}) => {
  const url = `${opt.url}${path}?${new URLSearchParams(params)}`;
  const res = await fetch(url, init).catch((e) => stop(`声のエンジンにつながらない（${opt.url}）: ${e.cause?.message ?? e.message}`));
  if (!res.ok) throw new Error(`${path} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res;
};
const post = (path, params, body) => ask(path, params, { method: "POST", headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });

const wavSeconds = (buf) => {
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

const silence = (sec) => {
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

const say = async (text, speaker) => {
  const query = await (await post("/audio_query", { speaker, text })).json();
  Object.assign(query, { speedScale: speed, prePhonemeLength: 0.05, postPhonemeLength: 0.05, outputSamplingRate: RATE, outputStereo: false });
  const kana = query.accent_phrases.map((p) => p.moras.map((m) => m.text).join("") + (p.pause_mora ? "、" : "")).join("");
  return { wav: Buffer.from(await (await post("/synthesis", { speaker }, query)).arrayBuffer()), kana };
};

const list = async () => {
  for (const s of await (await ask("/speakers")).json()) for (const style of s.styles) console.log(`${style.id}\t${s.name}（${style.name}）`);
};

const tryVoices = async () => {
  if (!opt.speaker || !opt.out || !opt.text) stop(USAGE);
  mkdirSync(opt.out, { recursive: true });
  for (const speaker of opt.speaker.split(",")) {
    const { wav, kana } = await say(opt.text, speaker);
    const file = join(opt.out, `voice-${speaker}.wav`);
    writeFileSync(file, wav);
    console.log(`${file} 速さ${speed} ${wavSeconds(wav).toFixed(1)}秒 読み: ${kana}`);
  }
};

const fingerprint = (buf) => createHash("sha256").update(buf).update("\0").digest("hex");
const readDesign = () => JSON.parse(readFileSync(opt.design, "utf8"));

const pace = async () => {
  if (!opt.design || !opt.speaker) stop(USAGE);
  const d = readDesign();
  const longest = d.scenes
    .flatMap((s) => s.lines)
    .sort((a, b) => b.caption.length - a.caption.length)
    .slice(0, 4);
  let chars = 0;
  let sec = 0;
  for (const l of longest) {
    chars += [...l.caption].length;
    sec += wavSeconds((await say(l.speech, opt.speaker)).wav);
  }
  d.meta.voice = { speaker: opt.speaker, speed, chars_per_sec: Number((chars / sec).toFixed(2)) };
  writeFileSync(opt.design, `${JSON.stringify(d, null, 2)}\n`);
  console.log(`1秒に ${d.meta.voice.chars_per_sec}字（${longest.length}文で測った）→ ${opt.design}\n次: check-design.mjs --fill で秒を計算し直し、外れた場面の文を短くしてから make`);
};

const DOUBTFUL = /[外中間方上下生行何辛開止触角側額縁床市場]|(?<!真)空(?!気)|今日|明日|昨日|一日|人気|上手|下手|大人|最中|一時|十分|分別|目下|工夫|表[がをにはの]/g;
const readings = () => {
  if (!opt.design || !opt.out) stop(USAGE);
  const made = new Map(JSON.parse(readFileSync(join(opt.out, "manifest.json"), "utf8")).lines.map((l) => [l.line_id, l]));
  let doubtful = 0;
  for (const l of readDesign().scenes.flatMap((s) => s.lines)) {
    const marks = [...new Set([...l.speech.matchAll(DOUBTFUL)].map(([w]) => w))];
    if (marks.length) doubtful++;
    console.log(`${l.line_id} ${l.speech}\n  読み: ${made.get(l.line_id)?.kana ?? "（無し）"}${marks.length ? `\n  読みが分かれる字: ${marks.join("・")}` : ""}`);
  }
  console.log(`読みが分かれる字のある文 ${doubtful}つ。違っていたら speech をかなで書き、make --only で作り直す`);
};

const make = async () => {
  if (!opt.design || !opt.out || (!opt.speaker && !opt.silent)) stop(USAGE);
  const { scenes, meta } = readDesign();
  if (!opt.silent && (meta.voice?.speaker !== opt.speaker || meta.voice?.speed !== speed)) stop(`止めた: 声 ${opt.speaker}（速さ ${speed}）で話す長さを、まだ測っていない\n次: voice.mjs pace --speaker ${opt.speaker} --speed ${speed} --design ${opt.design}`);
  mkdirSync(opt.out, { recursive: true });
  const lines = scenes.flatMap((s) => s.lines);
  const kept = new Map(opt.only ? JSON.parse(readFileSync(join(opt.out, "manifest.json"), "utf8")).lines.map((l) => [l.line_id, l]) : []);
  for (const id of opt.only?.split(",") ?? [])
    if (!lines.some((l) => l.line_id === id)) stop(`${id} は設計図に無い`);
    else kept.delete(id);
  const stale = lines.filter((l) => opt.only && !opt.only.split(",").includes(l.line_id) && (kept.get(l.line_id)?.speech !== l.speech || kept.get(l.line_id)?.caption !== l.caption));
  if (stale.length) stop(`文が設計図と違うのに、作り直す物に入っていない: ${stale.map((l) => l.line_id).join(",")}`);
  const made = lines.map((l) => kept.get(l.line_id));
  let next = 0;
  const worker = async () => {
    while (next < lines.length) {
      const at = next++;
      if (made[at]) continue;
      const l = lines[at];
      const { wav, kana } = opt.silent ? { wav: silence([...l.caption].length / (meta.voice?.chars_per_sec ?? 6)), kana: null } : await say(l.speech, opt.speaker);
      const file = `${l.line_id}.wav`;
      writeFileSync(join(opt.out, file), wav);
      made[at] = { line_id: l.line_id, file, duration_sec: Number(wavSeconds(wav).toFixed(3)), caption: l.caption, speech: l.speech, kana, sha: fingerprint(wav) };
    }
  };
  await Promise.all([worker(), worker()]);
  writeFileSync(join(opt.out, "manifest.json"), `${JSON.stringify({ speaker: opt.silent ? null : opt.speaker, speed, lines: made }, null, 1)}\n`);
  const sec = made.reduce((sum, l) => sum + l.duration_sec, 0);
  console.log(`${made.length}文 声の合計 ${sec.toFixed(1)}秒${opt.silent ? "（無音）" : ""} → ${opt.out}`);
  const spoken = new Map(made.map((l) => [l.line_id, l.duration_sec]));
  let total = 0;
  let outside = 0;
  for (const s of scenes) {
    const long = (LEAD + s.lines.reduce((sum, l) => sum + Math.ceil(spoken.get(l.line_id) * FPS), 0) + GAP * (s.lines.length - 1) + TAIL) / FPS;
    total += long;
    if (long >= 3 && long <= 8.1) continue;
    outside++;
    console.log(`場面${s.scene_id} は ${long.toFixed(1)}秒（3〜8秒の外）: ${s.lines.map((l) => l.line_id).join(",")}`);
  }
  const [least, most] = meta.target_sec ?? [0, Number.POSITIVE_INFINITY];
  console.log(`動画の長さは ${total.toFixed(1)}秒${total < least || total > most ? `（頼まれた ${least}〜${most}秒の外）` : ""}`);
  if (outside || total < least || total > most) stop("絵を描く前に、文を短くするか直し、変えた文だけ make --only で作り直す", 1);
  if (!opt.silent) console.log("次: voice.mjs readings で、全部の読みを確かめる");
};

const run = { list, try: tryVoices, pace, make, readings }[positionals[0]];
if (!run) stop(USAGE);
await run();
