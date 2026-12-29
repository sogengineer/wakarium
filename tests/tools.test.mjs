import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { promisify } from "node:util";
import { plugin } from "./plugin.mjs";

const tools = join(plugin, "tools");
const sample = join(plugin, "template/src/films/sample");
const work = mkdtempSync(join(tmpdir(), "explainer-test-"));
after(() => rmSync(work, { recursive: true, force: true }));

const run = async (tool, ...args) => {
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [join(tools, tool), ...args]);
    return { code: 0, out: stdout };
  } catch (e) {
    return { code: e.code, out: `${e.stdout}${e.stderr}` };
  }
};
const design = () => JSON.parse(readFileSync(join(sample, "design.json"), "utf8"));
const check = async (d, ...more) => {
  const path = join(mkdtempSync(join(work, "design-")), "design.json");
  writeFileSync(path, JSON.stringify(d));
  return run("check-design.mjs", "--facts", join(sample, "facts.md"), ...more, path);
};

const SHAPE = ["title", "about", "overview", "overview", "overview", "overview", "overview", "example", "example", "summary", "summary"];
const whole = () => {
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
  return d;
};

test("見本の設計図は、短い物として通る", async () => {
  const { code, out } = await check(design(), "--short");
  assert.equal(code, 0, out);
});

test("役のそろった設計図は通る", async () => {
  const { code, out } = await check(whole());
  assert.equal(code, 0, out);
});

const BROKEN = {
  題の場面が無い: [(d) => (d.scenes[0].role = "about"), "タイトルの1枚が0場面"],
  題が1行: [(d) => (d.scenes[0].title_lines = [d.meta.title]), "題が1行"],
  題が長い: [(d) => (d.meta.title = "あ".repeat(25)), "題が25字"],
  "題と meta.title が違う": [(d) => (d.meta.title = "行ったのに本が無いのはなぜ？"), "見出しが meta.title と違う"],
  添え書きが無い: [(d) => (d.scenes[0].on_screen_text.subtext = null), "添え書き（subtext）が無い"],
  題の案が少ない: [(d) => d.audit.title_options.pop(), "題の案が4つ"],
  何の動画かが無い: [(d) => (d.scenes[1].role = "overview"), "何の動画かが0場面"],
  概要が短い: [(d) => (d.scenes[5].role = d.scenes[6].role = "example"), "概要が合わせて15秒"],
  概要で具体例を出す: [(d) => (d.scenes[3].fact_ids = ["例"]), "具体例が、概要より前か途中に出ている"],
  具体例から始まる: [(d) => (d.scenes[1].role = "example"), "順番が戻った"],
  まとめが無い: [(d) => (d.scenes[9].role = d.scenes[10].role = "example"), "まとめが0場面"],
  最後の2場面で新しい言葉: [(d) => (d.audit.terms[0].scene_id = 11), "最後の2場面に出る"],
  見出しが長い: [(d) => (d.scenes[1].on_screen_text.headline = "あ".repeat(16)), "見出し16字"],
  補足が長い: [(d) => (d.scenes[1].on_screen_text.subtext = "あ".repeat(26)), "補足26字"],
  "narration が字幕と違う": [(d) => (d.scenes[1].narration = "違う文です。"), "narration と字幕の連結が違う"],
  読みに英字: [(d) => (d.scenes[1].lines[0].speech = "PR を出します。"), "読みに英字が残る"],
  "cues が無い": [(d) => (d.scenes[1].visual_spec.cues = []), "cues が無い"],
  部品が多い: [(d) => (d.scenes[1].visual_spec.elements = Array(7).fill("カード")), "部品が7つ"],
  秒が式と違う: [(d) => (d.scenes[1].duration_sec = 6), "式では"],
  合計が違う: [(d) => (d.meta.total_duration_sec = 90), "合計が 90"],
  表に無い事実: [(d) => (d.scenes[1].fact_ids = ["Z9"]), "事実の番号 Z9 が表に無い"],
  要点が4つ: [(d) => (d.meta.key_points = ["一", "二", "三", "四"]), "要点が4つ"],
  要点に場面が無い: [(d) => d.meta.key_points.push("場面の無い要点"), "要点2 と、その場面"],
  答える場面の無い問い: [(d) => (d.audit.questions[0].scene_ids = [99]), "答える場面が無い"],
  つなぎの言葉が違う: [(d) => (d.scenes[4].link = "そして"), "link「そして」"],
  "audit が無い": [(d) => delete d.audit, "audit.terms が無い"],
};
for (const [name, [spoil, want]] of Object.entries(BROKEN)) {
  test(`壊した設計図は落ちる: ${name}`, async () => {
    const d = whole();
    spoil(d);
    const { code, out } = await check(d);
    assert.equal(code, 1, out);
    assert.ok(out.includes(want), out);
  });
}

test("--fill は、秒・合計・narration を声の文から書き込む", async () => {
  const d = design();
  d.meta.total_duration_sec = 0;
  for (const s of d.scenes) Object.assign(s, { duration_sec: 0, narration: "" });
  const path = join(work, "fill.json");
  writeFileSync(path, JSON.stringify(d));
  const { code, out } = await run("check-design.mjs", "--fill", "--short", "--facts", join(sample, "facts.md"), path);
  assert.equal(code, 0, out);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), design());
});

test("使わない言葉があれば落ちる", async () => {
  const words = join(work, "banned.txt");
  writeFileSync(words, "取り置き\n");
  const { code, out } = await check(whole(), "--banned", words);
  assert.equal(code, 1);
  assert.match(out, /使わない言葉「取り置き」/);
});

test("見る人に渡す写しに、答えが残らない", async () => {
  const path = join(work, "seen.json");
  assert.equal((await run("viewer-copy.mjs", join(sample, "design.json"), path)).code, 0);
  const text = readFileSync(path, "utf8");
  for (const key of ["audit", "key_points", "role", "purpose", "point", "link", "message", "fact_ids"]) assert.ok(!text.includes(`"${key}"`), key);
  assert.ok(text.includes("caption"));
});

test("設計図を読みやすく出す", async () => {
  const { code, out } = await run("print-design.mjs", join(sample, "design.json"), "full");
  assert.equal(code, 0);
  assert.match(out, /取り置き/);
});

test("エンジン無しで、字数に合う長さの無音を作る", async () => {
  const out = join(work, "silent");
  assert.equal((await run("voice.mjs", "make", "--silent", "--design", join(sample, "design.json"), "--out", out)).code, 0);
  const { lines } = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  const captions = design().scenes.flatMap((s) => s.lines);
  assert.equal(lines.length, captions.length);
  for (const [i, l] of lines.entries()) {
    assert.ok(Math.abs(l.duration_sec - captions[i].caption.length / 6) < 0.01);
    assert.ok(existsSync(join(out, l.file)));
  }
});

const engine = async (use) => {
  const wav = readFileSync(join(work, "silent/s01-1.wav"));
  const asked = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    asked.push(`${req.method} ${url.pathname} ${url.searchParams.get("speaker") ?? ""}`.trim());
    if (url.pathname === "/speakers") return res.end(JSON.stringify([{ name: "声A", styles: [{ id: 7, name: "ふつう" }] }]));
    if (url.pathname === "/audio_query") return res.end(JSON.stringify({ accent_phrases: [{ moras: [{ text: "ホ" }, { text: "ン" }], pause_mora: null }] }));
    return res.end(wav);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    await use(`http://127.0.0.1:${server.address().port}`, asked);
  } finally {
    server.close();
  }
};

test("声の一覧・聞き比べ・全部の文を、エンジンに頼む", () =>
  engine(async (url, asked) => {
    assert.match((await run("voice.mjs", "list", "--url", url)).out, /7\t声A（ふつう）/);
    const tried = await run("voice.mjs", "try", "--url", url, "--speaker", "7,8", "--out", join(work, "try"), "--text", "本です。");
    assert.equal(tried.code, 0, tried.out);
    assert.ok(existsSync(join(work, "try/voice-7.wav")) && existsSync(join(work, "try/voice-8.wav")));
    const made = await run("voice.mjs", "make", "--url", url, "--speaker", "7", "--design", join(sample, "design.json"), "--out", join(work, "voice"));
    assert.equal(made.code, 0, made.out);
    assert.match(made.out, /読み: ホン/);
    assert.equal(asked.filter((a) => a === "POST /synthesis 7").length, 1 + design().scenes.length);
  }));

test("エンジンが起きていなければ、そう言って止まる", async () => {
  const { code, out } = await run("voice.mjs", "list", "--url", "http://127.0.0.1:9");
  assert.equal(code, 2);
  assert.match(out, /声のエンジンにつながらない/);
});

test("新しいフォルダを作り、中身のあるフォルダには書かない", async () => {
  const to = join(work, "project");
  assert.equal((await run("new-project.mjs", to)).code, 0);
  assert.ok(existsSync(join(to, "src/films/sample/design.json")));
  assert.ok(!existsSync(join(to, "node_modules")));
  assert.equal((await run("new-project.mjs", to)).code, 1);
});
