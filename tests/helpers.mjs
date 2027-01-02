import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { beats, secondsOf } from "../plugins/wakarium/template/scripts/beats.ts";
import { plugin } from "./plugin.mjs";

/** 注文で作る実行の中から試験を流すと、道具が全部「注文あり」で動いて落ちる。試験が自分で渡すときだけ持つ */
delete process.env.WAKARIUM_ORDER;

export const tools = join(plugin, "tools");
export const checker = join(plugin, "template/scripts/check-design.ts");
export const sample = join(plugin, "template/src/films/sample");
export const work = mkdtempSync(join(tmpdir(), "wakarium-test-"));
after(() => rmSync(work, { recursive: true, force: true }));

export const extra = { env: process.env };
export const node = async (path, ...args) => {
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [path, ...args], { cwd: extra.cwd, env: extra.env });
    return { code: 0, out: stdout };
  } catch (e) {
    return { code: e.code, signal: e.signal, out: `${e.stdout}${e.stderr}` };
  }
};
export const run = (tool, ...args) => node(join(tools, tool), ...args);
export const design = () => JSON.parse(readFileSync(join(sample, "design.json"), "utf8"));

const SHAPE = ["title", "about", "overview", "overview", "overview", "overview", "overview", "example", "example", "summary", "summary"];
export const whole = () => {
  const d = design();
  const [title, second] = d.scenes;
  d.scenes = SHAPE.map((role, i) => {
    if (role === "title") return title;
    const s = structuredClone(second);
    const line_id = `s${String(i + 1).padStart(2, "0")}-1`;
    const caption = i > 2 && i % 2 === 0 ? "だから取り置きを頼んだ本は、ほかの人には貸し出されません。" : "取り置きを頼んだ本は、ほかの人には貸し出されません。";
    const lines = [{ line_id, caption, speech: caption }];
    const link = i <= 2 ? null : i % 2 ? "だから" : "でも";
    const point = { about: "導入", overview: "導入", example: "1", summary: "まとめ" }[role];
    const visual_spec = { ...s.visual_spec, cues: [{ line_id, change: "矢印が伸びる" }] };
    return { ...s, scene_id: i + 1, role, link, point, narration: caption, duration_sec: secondsOf(lines, 8), lines, visual_spec, fact_ids: role === "example" ? ["例"] : ["A1"] };
  });
  d.meta.total_duration_sec = Math.round(d.scenes.reduce((sum, s) => sum + s.duration_sec, 0) * 10) / 10;
  d.meta.target_sec = [50, 60];
  d.audit.conclusion = { answer: "取り置きを頼めば、着く前に借りられない", scene_id: 3 };
  return d;
};

/** 試験のために作った、架空の画像の控え */
export const picture = (more = {}) => ({ id: "hall", name: "架空の図書館", shows: "架空の図書館の入口", kind: "場所", file: "images/demo/hall.png", bytes: 5, page: "https://example.org/hall", author: "見本の作者", license: "CC BY 4.0", credit: "「入口」見本の作者 / CC BY 4.0", scene_ids: [4], ...more });

/** 聞き比べのフォルダの記録から、番号・速さ・エンジンの合う WAV を探す。ファイルの名の作り方は試験に写さない */
export const triedWav = (dir, { speaker, speed = 1, engine }) => {
  const found = readdirSync(dir).filter((file) => {
    if (!file.endsWith(".wav.json")) return false;
    const voice = JSON.parse(readFileSync(join(dir, file), "utf8"));
    return voice.speaker === speaker && voice.speed === speed && voice.engine === engine;
  });
  assert.equal(found.length, 1, `合う声が1つでない: ${found.join(",")}`);
  return join(dir, found[0].slice(0, -".json".length));
};

/** 1秒に pace 拍で話す、にせのエンジン */
export const engine = async (use, { pace = 8, version = () => "1.0", brand = "にせ", uuid, fail = () => null } = {}) => {
  const asked = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    asked.push(`${req.method} ${url.pathname} ${url.searchParams.get("speaker") ?? ""}`.trim());
    if (url.pathname === "/speakers") return res.end(JSON.stringify([{ name: "声A", speaker_uuid: "u-a", styles: [{ id: 7, name: "ふつう" }] }]));
    if (url.pathname === "/aivm_models") return res.end(JSON.stringify({ m: { manifest: { license: "# 架空の利用条件 1.0\n本文", speakers: [{ uuid: "u-a" }] } } }));
    if (url.pathname === "/engine_manifest") return res.end(JSON.stringify({ name: "engine", brand_name: brand, uuid }));
    if (url.pathname === "/version") return res.end(JSON.stringify(version()));
    const failure = url.pathname === "/audio_query" && fail(url.searchParams.get("text"));
    if (failure === "cut") return req.socket.destroy();
    if (failure === "refuse") {
      res.statusCode = 422;
      return res.end("読めない文");
    }
    if (url.pathname === "/audio_query") return res.end(JSON.stringify({ accent_phrases: [{ moras: [...url.searchParams.get("text")].map((text) => ({ text })), pause_mora: null }], drop: failure === "drop", short: failure === "short", mute: failure === "mute" }));
    const body = [];
    for await (const part of req) body.push(part);
    const { accent_phrases, speedScale, drop, short, mute } = JSON.parse(Buffer.concat(body));
    const size = Math.round((beats(accent_phrases[0].moras.map((m) => m.text).join("")) / pace / speedScale) * 44100) * 2;
    const wav = Buffer.alloc(44 + size);
    wav.write("RIFF", 0);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(mute ? 0 : 44100, 24);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(size, 40);
    if (drop) {
      res.writeHead(200, { "Content-Length": wav.length });
      return res.write(wav.subarray(0, 22), () => req.socket.destroy());
    }
    return res.end(short ? wav.subarray(0, 46) : wav);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    await use(`http://127.0.0.1:${server.address().port}`, asked);
  } finally {
    server.close();
  }
};

export const typescript = join(process.env.TEMPLATE_NODE_MODULES ?? join(plugin, "template/node_modules"), "typescript");
const tool = (path, body) => {
  writeFileSync(path, `#!${process.execPath}\n${body}`);
  chmodSync(path, 0o755);
};
/** 絵を描く部品と ffmpeg の代わり。道具が、いつ・どこへ書くかだけを確かめる */
export const fakeRenderer = (project) => {
  const lib = join(project, "node_modules");
  for (const [name, body] of [
    ["bundler", "const { mkdtempSync, writeFileSync } = require('node:fs');exports.bundle = async ({ outDir }) => { const to = outDir ?? mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'bundle-')); writeFileSync(to + '/index.html', ''); return to; };"],
    [
      "renderer",
      "const { appendFileSync, writeFileSync } = require('node:fs');exports.openBrowser = async () => ({ close: async () => {} });exports.selectComposition = async () => ({});exports.renderStill = async ({ output, onBrowserLog }) => { if (process.env.FAKE_THROW) throw new Error(process.env.FAKE_THROW); if (process.env.FAKE_SWAP) { const [from, to] = process.env.FAKE_SWAP.split('\\n'); writeFileSync(to, require('node:fs').readFileSync(from)); } writeFileSync(output, 'still'); if (process.env.FAKE_TOUCH) appendFileSync(process.env.FAKE_TOUCH, '\\n'); if (process.env.FAKE_FOUND) onBrowserLog?.({ type: 'log', text: 'PROBE ' + JSON.stringify({ found: [process.env.FAKE_FOUND] }) }); };",
    ],
  ]) {
    mkdirSync(join(lib, "@remotion", name), { recursive: true });
    writeFileSync(join(lib, "@remotion", name, "index.js"), body);
    writeFileSync(join(lib, "@remotion", name, "package.json"), JSON.stringify({ name: `@remotion/${name}`, main: "index.js" }));
  }
  mkdirSync(join(lib, "typescript/bin"), { recursive: true });
  writeFileSync(join(lib, "typescript/bin/tsc"), "");
  /** 絵の文を読むのには、本物の構文解析が要る。土台に入っていれば借りる */
  if (existsSync(typescript)) writeFileSync(join(lib, "typescript/index.js"), `module.exports = require(${JSON.stringify(typescript)});`);
  mkdirSync(join(lib, ".bin"), { recursive: true });
  /** --sequence と .wav の書き出しは、部品を実際に動かす。ほかは MP4 の代わりの中身を置くだけ */
  tool(
    join(lib, ".bin/remotion"),
    `const args = process.argv.slice(2);
const fs = process.getBuiltinModule("fs");
if (process.env.FAKE_ARGS) fs.appendFileSync(process.env.FAKE_ARGS, JSON.stringify(args) + "\\n");
const out = args[3];
if (args.includes("--sequence") || out.endsWith(".wav"))
  import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, "fake-render.mjs")).href)})
    .then((m) => m.draw(args, ${JSON.stringify(typescript)}))
    .catch((e) => { console.error("Error: " + e.message); process.exit(1); });
else fs.writeFileSync(out, "raw");`,
  );
  const bin = join(project, "fake-bin");
  mkdirSync(bin, { recursive: true });
  /** FAKE_CUT は、結果の画像を切り出す間に起こる書き換え（写す元と先） */
  /** FAKE_BYTES は音量を直した後の MP4 の大きさ、FAKE_SMALL は詰め直した後の大きさ。FAKE_LOG に、渡された引数を残す */
  tool(
    join(bin, "ffmpeg"),
    `const fs = process.getBuiltinModule("fs");
const args = process.argv.slice(2);
if (args[0] === "-version") { console.log("ffmpeg version 8.0"); process.exit(0); }
if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, args.join(" ") + "\\n");
if (process.env.FAKE_CUT && args.at(-1).includes("-scenes")) fs.copyFileSync(...process.env.FAKE_CUT.split("\\n"));
const small = args.at(-1).endsWith("small.mp4");
const size = Number((small ? process.env.FAKE_SMALL : process.env.FAKE_BYTES) ?? 0);
if (args.at(-1) === "-") console.error('{"input_i":"-inf"}'); else fs.writeFileSync(args.at(-1), size ? "x".repeat(size) : "made");`,
  );
  tool(join(bin, "pnpm"), `console.log("12.0.0");`);
  tool(join(bin, "ffprobe"), `if (process.argv[2] === "-version") console.log("ffprobe version 8.0"); else console.log(JSON.stringify({ streams: [{ codec_type: "video", width: 1920, height: 1080, avg_frame_rate: "30/1" }, { codec_type: "audio" }], format: { duration: process.env.FAKE_SEC } }));`);
  const browser = join(bin, "browser");
  writeFileSync(browser, "");
  return { ...process.env, PATH: `${bin}:${process.env.PATH}`, FILM_BROWSER: browser };
};
