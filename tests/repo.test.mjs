import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { BEATS_PER_SEC, beats } from "../plugins/wakarium/template/scripts/beats.ts";
import * as rules from "../plugins/wakarium/template/scripts/rules.ts";
import { GAP_SEC, LEAD_SEC, SCENE_SEC, TAIL_SEC } from "../plugins/wakarium/template/src/parts/timeline.ts";
import { name, plugin, repo } from "./plugin.mjs";

const SKIPPED = new Set([".git", "node_modules", "out", "voice"]);
const files = readdirSync(repo, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name))
  .filter(
    (path) =>
      !relative(repo, path)
        .split("/")
        .some((part) => SKIPPED.has(part)),
  );
const read = (path) => readFileSync(path, "utf8");
const skill = join(plugin, "skills", name, "SKILL.md");

test("名前と版が、どの登録でも同じ", () => {
  const market = JSON.parse(read(join(repo, ".claude-plugin/marketplace.json")));
  const manifest = JSON.parse(read(join(plugin, ".claude-plugin/plugin.json")));
  assert.deepEqual([market.name, market.plugins[0].name, market.plugins[0].source, manifest.name], [name, name, `./plugins/${name}`, name]);
  assert.equal(market.plugins[0].version, manifest.version);
  assert.match(read(skill), new RegExp(`^---\\nname: ${name}\\n`));
});

test("README と AGENTS.md の名前が、フォルダと同じ", () => {
  for (const file of ["README.md", "README.ja.md"]) {
    const text = read(join(repo, file));
    assert.ok(text.startsWith(`# ${name}\n`), file);
    assert.ok(text.includes(`claude plugin marketplace add sogengineer/${name}\nclaude plugin install ${name}@${name}\n`), file);
  }
  for (const file of files.filter((f) => f.endsWith(".md"))) for (const [, used] of read(file).matchAll(/(?:plugins|skills)\/([a-z][\w-]*)/g)) assert.equal(used, name, relative(repo, file));
  assert.ok(JSON.parse(read(join(plugin, ".claude-plugin/plugin.json"))).repository.endsWith(`/${name}`));
});

test("文書のリンク先がある", () => {
  for (const path of files.filter((f) => f.endsWith(".md"))) {
    for (const [, link] of read(path).matchAll(/\]\((?!https?:)([^)#]+)[^)]*\)/g)) assert.ok(existsSync(join(dirname(path), link)), `${relative(repo, path)} → ${link}`);
  }
});

test("SKILL.md の担当の名前とモデルが、agents/ の定義と同じ", () => {
  const defined = readdirSync(join(plugin, "agents")).map((file) => {
    const head = read(join(plugin, "agents", file)).split("---")[1];
    const [, agent] = head.match(/^name: (.+)$/m);
    assert.equal(`${agent}.md`, file);
    return `${name}:${agent} ${head.match(/^model: (.+)$/m)[1]}`;
  });
  const table = [...read(skill).matchAll(/^\| .+? \| `(\w+:\w+)` \| (.+?) \|/gm)].map(([, agent, model]) => `${agent} ${model === "the model of this session" ? "inherit" : model.replaceAll("`", "")}`);
  assert.deepEqual(table.sort(), defined.sort());
});

test("道具の構文が正しい", () => {
  for (const path of files.filter((f) => f.endsWith(".mjs"))) {
    const r = spawnSync(process.execPath, ["--check", path], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  }
  /** node --check は型を消さずに読むので、.ts には使えない。動かすときと同じく、型を消してから確かめる */
  for (const path of files.filter((f) => /\/(scripts|tools)\/[^/]+\.ts$/.test(f))) {
    const r = spawnSync(process.execPath, ["--input-type=module", "--check"], { input: stripTypeScriptTypes(read(path)), encoding: "utf8" });
    assert.equal(r.status, 0, `${path}\n${r.stderr}`);
  }
});

test("手元の場所・メールアドレス・音や動画のファイルを入れない", () => {
  for (const path of files) {
    assert.doesNotMatch(path, /\.(wav|mp3|mp4|ttf|otf|woff2?|aivmx?)$/);
    if (path === import.meta.filename) continue;
    const text = read(path);
    assert.doesNotMatch(text, /\/Users\/|\/home\/\w|\/private\/tmp/, path);
    assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.(com|jp|net|org)\b/, path);
  }
});

const modules = process.env.TEMPLATE_NODE_MODULES ?? join(plugin, "template/node_modules");
const uninstalled = !existsSync(join(modules, "typescript")) && "土台の pnpm install をしていない";
test("土台と道具の型が正しい", { skip: uninstalled }, () => {
  const work = mkdtempSync(join(tmpdir(), "wakarium-types-"));
  try {
    /** 道具は部品を持たず、隣の土台の部品の型を借りるので、同じ並びで写す */
    const [template, tools] = [join(work, "template"), join(work, "tools")];
    cpSync(join(plugin, "template"), template, { recursive: true, filter: (path) => !path.split("/").includes("node_modules") });
    cpSync(join(plugin, "tools"), tools, { recursive: true });
    symlinkSync(modules, join(template, "node_modules"));
    const voice = spawnSync(process.execPath, [join(plugin, "tools/voice.ts"), "make", "--silent", "--design", join(template, "src/films/sample/design.json"), "--out", join(template, "public/voice/sample")], { encoding: "utf8" });
    assert.equal(voice.status, 0, voice.stderr);
    for (const project of [template, join(template, "scripts"), tools]) {
      const tsc = spawnSync(process.execPath, [join(modules, "typescript/bin/tsc"), "-p", project], { encoding: "utf8" });
      assert.equal(tsc.status, 0, tsc.stdout);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

/** order.ts は読み込むだけで、直しの元を指す引数を断る。読み込まない道具は、元を書き換えうる */
const READS_ONLY = new Set(["film.ts", "print-design.ts"]);
test("引数を受ける道具は、直しの元を指す引数を断る order.ts を読み込む", () => {
  const order = join(plugin, "template/scripts/order.ts");
  const reaches = (file, seen = new Set()) => {
    if (file === order) return true;
    seen.add(file);
    return [...read(file).matchAll(/^import (?!type )(?:[^"\n]*from )?"(\.[^"]+\.ts)";/gm)].some(([, to]) => !seen.has(join(dirname(file), to)) && reaches(join(dirname(file), to), seen));
  };
  const tools = files.filter((f) => [join(plugin, "template/scripts"), join(plugin, "tools")].includes(dirname(f)) && f.endsWith(".ts") && /process\.argv|parseArgs/.test(read(f)));
  assert.ok(tools.length > READS_ONLY.size);
  for (const tool of tools.filter((f) => !READS_ONLY.has(f.split("/").at(-1)))) assert.ok(reaches(tool), `${relative(repo, tool)} に import "…/order.ts" を足す。引数を読むだけで何も書かないなら、READS_ONLY に足す`);
});

const references = join(plugin, "skills", name, "references");
const numbersIn = (text) => (text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
/** 上限が無い（Infinity）・下限と同じ、の範囲は、文書では数を1つだけ書く */
const span = ([least, most]) => (least === most || most === Infinity ? [least] : [least, most]);
const role = (id) => rules.ROLES.find((r) => r.role === id);
/** 「| a | b |」の行を、欄の並びにする */
const cellsOf = (line) =>
  line
    .split("|")
    .slice(1, -1)
    .map((c) => c.trim());

test("design-format.md の「機械が照らす決まり」の数が、検査の値と同じ", () => {
  const { TITLE, SCENE_CHARS, SCENE_LINES, KEY_POINTS, CLOSING_SCENES } = rules;
  const [title, about, overview, example, summary] = rules.ROLES;
  /** 行ごとに、書いてある数を、出る順に並べる。数の無い行も、行が増えたら気づくように並べる */
  const want = {
    "`role`": [...[title, about, overview].flatMap((r) => [...span(r.scenes), ...span(r.sec)]), ...span(example.scenes), ...span(summary.scenes), ...span(summary.sec), CLOSING_SCENES],
    題: [TITLE.min, TITLE.max, TITLE.lines, 1, TITLE.line],
    "`title_options`": [TITLE.options, 1],
    具体例の位置: [],
    "`point`": [...Array.from({ length: KEY_POINTS.max }, (_, i) => i + 1), 1, KEY_POINTS.max],
    "`link`": [1],
    つなぎの言葉: [rules.UNLINKED_SCENES],
    声: [1, ...span([SCENE_LINES.min, SCENE_LINES.max]), SCENE_CHARS.min, SCENE_CHARS.max, 1, rules.CAPTION_CHARS],
    "見出し・補足": [rules.HEADLINE_CHARS, rules.SUBTEXT_CHARS],
    "`speech`": [],
    耳で聞く文: [rules.LONG_NUMBER_DIGITS, rules.NUMBER_ROW_SIZE.digits, rules.NUMBER_ROW_SIZE.count],
    "`meta.audience`": [],
    "`images`": [1, rules.CREDIT_CHARS],
    "`audit.names`": [],
    "`line_id`": [2, 1],
    "`elements`": [rules.ELEMENTS],
    "`target_sec`": [rules.GUESS * 100],
    "`meta.voice`": [1],
    指す先: [],
    /** 拍の重みは、数え方そのものに1字ずつ数えさせる */
    "`duration_sec`": [1, BEATS_PER_SEC, GAP_SEC, 1, Number((LEAD_SEC + TAIL_SEC).toFixed(2)), 1, beats("漢"), beats("。"), beats("1"), beats("「"), beats("あ"), SCENE_SEC.least, SCENE_SEC.most],
    "`total_duration_sec`": [rules.LONGEST_SEC],
    "`fact_ids`": [],
    "`conclusion`": [],
    "`audit`": [rules.TERMS, CLOSING_SCENES],
    "注文（`WAKARIUM_ORDER` があるとき）": [rules.ORDERED_SCENE_AIM],
  };
  const table = read(join(references, "design-format.md"))
    .split("\n## 機械が照らす決まり\n")[1]
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .slice(2)
    .map(cellsOf);
  /** 「ISO 27001」のような書き方の例と、CC0 の 0 は、決まりの数でない */
  const found = Object.fromEntries(table.map(([item, rule]) => [item, numbersIn(rule.replace(/「[^」]*」|CC0/g, ""))]));
  assert.deepEqual(found, want);
});

test("design-prompt.md の「動画の順番」の長さと場面の数が、検査の値と同じ", () => {
  const section = read(join(references, "design-prompt.md")).split("\n# 動画の順番")[1].split("\n# ")[0];
  const rows = section
    .split("\n")
    .filter((line) => /^\| \d /.test(line))
    .map(cellsOf);
  const found = rows.map(([, id, , length, scenes]) => [id.replaceAll("`", ""), numbersIn(length), numbersIn(scenes)]);
  /** example は、長さも場面の数も「残り」と書く */
  const want = rules.ROLES.map(({ role: id }) => (id === "example" ? [id, [], []] : [id, span(role(id).sec), span(role(id).scenes)]));
  assert.deepEqual(found, want);
});

test("プロンプトの文に書いた上限と下限が、検査の値と同じ", () => {
  const { TITLE, SCENE_CHARS, SCENE_LINES, KEY_POINTS } = rules;
  /** 数の前後の短い言葉だけで探す。見つからない書き方に変えたら、ここの形も直す */
  const written = {
    "design-prompt.md": [
      [/題は(\d+)〜(\d+)文字/g, [TITLE.min, TITLE.max]],
      [/1行は(\d+)文字/g, [TITLE.line]],
      [/(\d+)行に分け/g, [TITLE.lines]],
      [/`subtext`）は(\d+)文字/g, [rules.SUBTEXT_CHARS]],
      [/案[をが](\d+)つ以上/g, [TITLE.options]],
      [/要点は(\d+)つまで/g, [KEY_POINTS.max]],
      [/(\d+)つ以内/g, [KEY_POINTS.max]],
      [/1場面は(\d+)〜(\d+)秒/g, [SCENE_SEC.least, SCENE_SEC.most]],
      [/声は(\d+)〜(\d+)文/g, [SCENE_LINES.min, SCENE_LINES.max]],
      [/含めて(\d+)〜(\d+)文字/g, [SCENE_CHARS.min, SCENE_CHARS.max]],
      [/1文は(\d+)文字/g, [rules.CAPTION_CHARS]],
      [/描く部品は(\d+)つまで/g, [rules.ELEMENTS]],
      [/見出しは(\d+)文字、補足は(\d+)文字/g, [rules.HEADLINE_CHARS, rules.SUBTEXT_CHARS]],
      [/続けて(\d+)場面まで/g, [rules.UNLINKED_SCENES]],
      [/1本で合わせて(\d+)つまで/g, [rules.TERMS]],
      [/最後の(\d+)場面/g, [rules.CLOSING_SCENES]],
      [/(\d+)秒まで/g, [rules.LONGEST_SEC]],
    ],
    "polish-prompt.md": [
      [/1つ(\d+)字まで/g, [rules.CAPTION_CHARS]],
      [/合わせて(\d+)〜(\d+)字/g, [SCENE_CHARS.min, SCENE_CHARS.max]],
    ],
  };
  for (const [file, forms] of Object.entries(written)) {
    const text = read(join(references, file));
    for (const [form, want] of forms) {
      const found = [...text.matchAll(form)];
      assert.ok(found.length, `${file} に ${form} が無い`);
      for (const [all, ...values] of found) assert.deepEqual(values.map(Number), want, `${file}: ${all}`);
    }
  }
});

test("README.md と README.ja.md は、見出しの段の並びと、コードの枠の中身が同じ", () => {
  const shapeOf = (file) => {
    const blocks = [];
    const prose = read(join(repo, file)).replace(/^```(\w*)\n([\s\S]*?)^```$/gm, (_, lang, body) => {
      /** 図の札の文は訳すので、引用符の中を空にする。日本語の注釈の行と、行の末の注釈は比べない */
      const code = lang === "mermaid" ? body.replace(/"[^"]*"/g, '""') : body.replace(/(^|\s+)#\s.*[぀-ヿ一-鿿].*$/gm, "");
      blocks.push([lang, code]);
      return "";
    });
    return { headings: [...prose.matchAll(/^(#+) /gm)].map(([, marks]) => marks.length), blocks };
  };
  assert.deepEqual(shapeOf("README.ja.md"), shapeOf("README.md"));
});
