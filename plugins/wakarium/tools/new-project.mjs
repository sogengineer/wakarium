import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [target] = process.argv.slice(2);
if (!target) {
  console.error("使い方: node new-project.mjs <新しいフォルダ>");
  process.exit(2);
}
const from = join(dirname(fileURLToPath(import.meta.url)), "../template");
const to = resolve(target);
if (existsSync(to) && readdirSync(to).length > 0) {
  console.error(`${to} は空でない。別の場所を選ぶ`);
  process.exit(1);
}
const skipped = new Set(["node_modules", "out", "voice"]);
cpSync(from, to, { recursive: true, filter: (path) => !relative(from, path) || !skipped.has(basename(path)) });
const sample = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "voice.mjs"), "make", "--silent", "--design", join(to, "src/films/sample/design.json"), "--out", join(to, "public/voice/sample")], { encoding: "utf8" });
if (sample.status !== 0) {
  console.error(`見本の無音の声を作れない\n${sample.stderr}`);
  process.exit(1);
}
console.log(`${to} を作った。npm install は、絵を描き始めるときでよい`);
