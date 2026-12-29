import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const USAGE = `使い方（声のエンジンは先に起こしておく。口は VOICEVOX と同じ形の HTTP）:
  node voice.mjs list
  node voice.mjs try  --speaker <番号,番号,…> --out <フォルダ> --text <聞き比べる文>
  node voice.mjs make --speaker <番号> --design <設計図> --out <フォルダ> [--speed 1.0]
  node voice.mjs make --silent --design <設計図> --out <フォルダ>   エンジン無しで、同じ長さの無音を作る
  エンジンの場所は --url か環境変数 TTS_URL（ふだんは http://127.0.0.1:10101）`;

const stop = (why) => {
  console.error(why);
  process.exit(2);
};

const RATE = 44100;
const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string", default: process.env.TTS_URL ?? "http://127.0.0.1:10101" },
    speaker: { type: "string" },
    out: { type: "string" },
    text: { type: "string" },
    design: { type: "string" },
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
    console.log(`${file} ${wavSeconds(wav).toFixed(1)}秒 読み: ${kana}`);
  }
};

const make = async () => {
  if (!opt.design || !opt.out || (!opt.speaker && !opt.silent)) stop(USAGE);
  const { scenes } = JSON.parse(readFileSync(opt.design, "utf8"));
  mkdirSync(opt.out, { recursive: true });
  const lines = scenes.flatMap((s) => s.lines);
  const made = new Array(lines.length);
  let next = 0;
  const worker = async () => {
    while (next < lines.length) {
      const at = next++;
      const l = lines[at];
      const { wav, kana } = opt.silent ? { wav: silence([...l.caption].length / 6), kana: null } : await say(l.speech, opt.speaker);
      const file = `${l.line_id}.wav`;
      writeFileSync(join(opt.out, file), wav);
      made[at] = { line_id: l.line_id, file, duration_sec: Number(wavSeconds(wav).toFixed(3)), speech: l.speech, kana };
    }
  };
  await Promise.all([worker(), worker()]);
  writeFileSync(join(opt.out, "manifest.json"), `${JSON.stringify({ speaker: opt.silent ? null : opt.speaker, speed, lines: made }, null, 1)}\n`);
  const sec = made.reduce((sum, l) => sum + l.duration_sec, 0);
  console.log(`${made.length}文 声の合計 ${sec.toFixed(1)}秒${opt.silent ? "（無音）" : ""} → ${opt.out}`);
  if (!opt.silent) for (const l of made) console.log(`${l.line_id} ${l.speech}\n  読み: ${l.kana}`);
};

const run = { list, try: tryVoices, make }[positionals[0]];
if (!run) stop(USAGE);
await run();
