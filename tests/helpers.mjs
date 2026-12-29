import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { promisify } from "node:util";
import { plugin } from "./plugin.mjs";

export const tools = join(plugin, "tools");
export const checker = join(plugin, "template/scripts/check-design.mjs");
export const sample = join(plugin, "template/src/films/sample");
export const work = mkdtempSync(join(tmpdir(), "wakarium-test-"));
after(() => rmSync(work, { recursive: true, force: true }));

export const node = async (path, ...args) => {
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [path, ...args]);
    return { code: 0, out: stdout };
  } catch (e) {
    return { code: e.code, out: `${e.stdout}${e.stderr}` };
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
    const caption = "取り置きを頼んだ本は、ほかの人には貸し出されません。";
    const link = i <= 2 ? null : i % 2 ? "だから" : "でも";
    const point = { about: "導入", overview: "導入", example: "1", summary: "まとめ" }[role];
    const visual_spec = { ...s.visual_spec, cues: [{ line_id, change: "矢印が伸びる" }] };
    return { ...s, scene_id: i + 1, role, link, point, narration: caption, duration_sec: 5, lines: [{ line_id, caption, speech: caption }], visual_spec, fact_ids: role === "example" ? ["例"] : ["A1"] };
  });
  d.meta.total_duration_sec = Math.round(d.scenes.reduce((sum, s) => sum + s.duration_sec, 0) * 10) / 10;
  d.meta.target_sec = [50, 60];
  return d;
};

/** 1秒に pace 字で話す、にせのエンジン */
export const engine = async (use, pace = 6) => {
  const asked = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    asked.push(`${req.method} ${url.pathname} ${url.searchParams.get("speaker") ?? ""}`.trim());
    if (url.pathname === "/speakers") return res.end(JSON.stringify([{ name: "声A", styles: [{ id: 7, name: "ふつう" }] }]));
    if (url.pathname === "/audio_query") return res.end(JSON.stringify({ accent_phrases: [{ moras: [...url.searchParams.get("text")].map((text) => ({ text })), pause_mora: null }] }));
    const body = [];
    for await (const part of req) body.push(part);
    const { accent_phrases, speedScale } = JSON.parse(Buffer.concat(body));
    const size = Math.round((accent_phrases[0].moras.length / pace / speedScale) * 44100) * 2;
    const wav = Buffer.alloc(44 + size);
    wav.write("RIFF", 0);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(44100, 24);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(size, 40);
    return res.end(wav);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    await use(`http://127.0.0.1:${server.address().port}`, asked);
  } finally {
    server.close();
  }
};
