import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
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
    for (const project of [template, tools]) {
      const tsc = spawnSync(process.execPath, [join(modules, "typescript/bin/tsc"), "-p", project], { encoding: "utf8" });
      assert.equal(tsc.status, 0, tsc.stdout);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
