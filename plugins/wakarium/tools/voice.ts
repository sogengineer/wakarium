import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { beats, paceOf } from "../template/scripts/beats.ts";
import type { Design, Manifest, ManifestLine, SpokenVoice } from "../template/scripts/design.ts";
import { DEFAULT_URL, EngineDown, engineAt, RATE, SAMPLE_TEXT, wavSeconds } from "../template/scripts/engine.ts";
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
  const { wav } = await say(SAMPLE_TEXT, { speaker: found.speaker, speed });
  writeFileSync(opt.out, wav);
  console.log(JSON.stringify({ ok: true, file: opt.out, seconds: Number(wavSeconds(wav).toFixed(2)), text: SAMPLE_TEXT, speaker: found.speaker, name: found.name, speed, engine: await engine.name() }));
};

/** 識別子を縮めると、残りの字だけが違うエンジンを表示で見分けられない */
const engineLabel = ({ engine: name, engine_uuid }: Pick<SpokenVoice, "engine" | "engine_uuid">) => `${name}${engine_uuid ? `（識別子 ${engine_uuid}）` : ""}`;

/** 名にエンジンが無いと、別のエンジンの同じ番号・速さの声が、前の音と記録を上書きする */
const sampleName = ({ speaker, speed, engine: name, engine_uuid }: SpokenVoice) => {
  const readable = [...name.replace(/[^\p{L}\p{N}._]+/gu, "-")].slice(0, 40).join("");
  /** 読める字だけでは、空白と - の違いや、大文字を分けないディスクで、別のエンジンが同じ名になる */
  const mark = createHash("sha256")
    .update(`${name}\0${engine_uuid ?? ""}`)
    .digest("hex")
    .slice(0, 8);
  return `voice-${speaker}-x${speed}-${readable}-${mark}.wav`;
};

const tryVoices = async () => {
  if (!opt.speaker || !opt.out || !opt.design || !opt.line) stop(USAGE);
  const line = readDesign(opt.design)
    .scenes.flatMap((s) => s.lines)
    .find((l) => l.line_id === opt.line);
  if (!line) stop(`${opt.line} は設計図に無い`);
  const identity = await engine.identity();
  mkdirSync(opt.out, { recursive: true });
  for (const speaker of opt.speaker.split(",")) {
    const voice = { speaker, speed, ...identity };
    const { wav, kana } = await say(line.speech, voice);
    const file = join(opt.out, sampleName(voice));
    writeFileSync(file, wav);
    writeFileSync(`${file}.json`, JSON.stringify(voice));
    console.log(`${file} エンジン: ${engineLabel(voice)} 声: ${speaker} 速さ${speed} ${wavSeconds(wav).toFixed(1)}秒 読み: ${kana}`);
  }
};

const fingerprint = (buf: Buffer) => createHash("sha256").update(buf).update("\0").digest("hex");
const readDesign = (path: string): Design => JSON.parse(readFileSync(path, "utf8"));
const readManifest = (dir: string): Manifest => JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

/** 別名を点で始めると、途中で止まって残っても書き出しの指紋に数えられない。job.ts の同じ形は外に出ていない */
const writeAtomic = (dir: string, name: string, data: string | Buffer) => {
  /** 決まった名前や上書きで開くと、そこに置かれたリンクをたどって、別のファイルを壊す */
  const part = join(dir, `.${name}.${randomUUID()}.part`);
  try {
    writeFileSync(part, data, { flag: "wx" });
    renameSync(part, join(dir, name));
  } catch (error) {
    rmSync(part, { force: true });
    throw error;
  }
};
const writeManifest = (dir: string, lines: ManifestLine[]) => writeAtomic(dir, "manifest.json", `${JSON.stringify({ lines }, null, 1)}\n`);
/** 名前に中身の指紋を入れると、前の一覧が指す音を別の中身で上書きせず、道具が作った音も見分けられる */
const wavName = (id: string, sha: string) => `${id}.${sha.slice(0, 16)}.wav`;
/** 無いか読めない一覧は、何も残っていないのと同じに扱う */
const previousLines = (dir: string) => {
  try {
    return readManifest(dir).lines;
  } catch (e) {
    if (e instanceof SyntaxError || (e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
};

const sameEngine = async (voice: SpokenVoice) => {
  const now = await engine.identity();
  /** 識別子は、記録といまの片方に無ければ照らさない。前の版で選んだ声が使えなくなる */
  const otherProduct = voice.engine_uuid && now.engine_uuid && voice.engine_uuid !== now.engine_uuid;
  if (voice.engine !== now.engine || otherProduct) stop(`止めた: 声を選んだときのエンジン（${engineLabel(voice)}）と、いまのエンジン（${engineLabel(now)}）が違う\n次: 元のエンジンを起こすか、voice.ts try で選び直してもらう`);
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

const make = async () => {
  if (!opt.design || !opt.out) stop(USAGE);
  const plan = readDesign(opt.design);
  const { scenes, meta } = plan;
  if (!opt.silent && !meta.voice) stop("止めた: 利用者が選んだ声が、設計図にまだ無い\n次: voice.ts try で聞き比べてもらい、選ばれた WAV を voice.ts pace --picked に渡す");
  const voice = opt.silent || !meta.voice ? null : { speaker: meta.voice.speaker, speed: meta.voice.speed, engine: meta.voice.engine };
  if (voice && meta.voice) await sameEngine(meta.voice);
  mkdirSync(opt.out, { recursive: true });
  const lines = scenes.flatMap((s) => s.lines);
  const out = opt.out;
  const only = opt.only?.split(",");
  for (const id of only ?? []) if (!lines.some((l) => l.line_id === id)) stop(`${id} は設計図に無い`);
  const before = new Map(previousLines(out).map((l): [string, ManifestLine] => [l.line_id, l]));
  /** 音まで照らさないと、途中で止まって上書きされた音を、古い行が指したまま残す */
  const usable = (l: (typeof lines)[number]) => {
    const m = before.get(l.line_id);
    if (!m || m.caption !== l.caption || m.speech !== l.speech || !sameVoice(m.voice, voice)) return undefined;
    const file = join(out, m.file);
    return existsSync(file) && fingerprint(readFileSync(file)) === m.sha ? m : undefined;
  };
  const missing = lines.some((l) => !before.has(l.line_id));
  const resume = !only && !opt.silent && missing;
  const made = lines.map((l) => (only ? (only.includes(l.line_id) ? undefined : usable(l)) : resume ? usable(l) : undefined));
  const stale = lines.filter((l, i) => only && !only.includes(l.line_id) && !made[i]);
  if (stale.length) stop(`文か声か音が合わないのに、作り直す物に入っていない: ${stale.map((l) => l.line_id).join(",")}${missing ? "\n次: --only を付けずに流すと、残りだけ作る" : ""}`);
  const save = () =>
    writeManifest(
      out,
      made.filter((l) => l !== undefined),
    );
  const failed: { line: (typeof lines)[number]; error: Error }[] = [];
  let saved = 0;
  let next = 0;
  const worker = async () => {
    while (!failed.length && next < lines.length) {
      const at = next++;
      if (made[at]) continue;
      const l = lines[at];
      try {
        const { wav, kana } = voice ? await say(l.speech, voice) : { wav: silence(beats(l.speech) / paceOf(plan)), kana: null };
        const duration_sec = Number(wavSeconds(wav).toFixed(3));
        const sha = fingerprint(wav);
        const file = wavName(l.line_id, sha);
        writeAtomic(out, file, wav);
        made[at] = { line_id: l.line_id, file, duration_sec, caption: l.caption, speech: l.speech, kana, voice, sha };
        try {
          save();
        } catch (error) {
          /** 残すと、もう片方の保存で一覧に載り、言った数と合わなくなる */
          made[at] = undefined;
          throw error;
        }
        saved++;
      } catch (error) {
        failed.push({ line: l, error: error as Error });
      }
    }
  };
  await Promise.all([worker(), worker()]);
  if (failed.length) {
    const down = failed.some((f) => f.error instanceof EngineDown);
    const why = failed.map((f) => `${f.line.line_id}「${f.line.speech}」: ${f.error.message}`).join("\n");
    const again = only && saved ? "--only を付けずに流す（残りだけ作る）" : "同じ命令をもう一度流す";
    stop(`止めた: 声を作る途中で失敗した\n${why}\nこの実行でできて残った声: ${saved}文\n次: ${again}`, down ? 2 : 1, down ? "voice_engine_down" : "internal");
  }
  const lineup = made.filter((l) => l !== undefined);
  /** 由来を確かめずに消すと、利用者が置いた音まで失う */
  const kept = new Set(lineup.map((l) => l.file));
  const listedSha = new Map([...before.values()].map((m) => [m.file, m.sha]));
  const named = (name: string) => lines.some((l) => name.startsWith(`${l.line_id}.`) && /^[0-9a-f]{16}\.wav$/.test(name.slice(l.line_id.length + 1)));
  for (const name of readdirSync(out)) {
    /** 道具が作りうる名前でない物まで開くと、利用者の物が読めないだけで作成が失敗する */
    if (kept.has(name) || !(listedSha.has(name) || named(name))) continue;
    try {
      const sha = fingerprint(readFileSync(join(out, name)));
      if (sha === listedSha.get(name) || lines.some((l) => name === wavName(l.line_id, sha))) rmSync(join(out, name));
    } catch {
      /** 声はもうそろっているので、古い音の片付けの失敗で作成を失敗にしない */
    }
  }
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
