import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { within } from "../template/scripts/film.ts";
import { baseDir } from "../template/scripts/order.ts";

const [target] = process.argv.slice(2);
if (!target) {
  console.error("使い方: node new-project.ts <新しいフォルダ>");
  process.exit(2);
}
const from = join(dirname(fileURLToPath(import.meta.url)), "../template");
const to = resolve(target);
if (existsSync(to) && readdirSync(to).length > 0) {
  console.error(`${to} は空でない。別の場所を選ぶ`);
  process.exit(1);
}
/** 直しの元の中に作ると、断る前に元が書き換わり、元の絵のコードまで増える */
const base = baseDir();
let there = to;
while (!existsSync(there)) there = dirname(there);
if (base && within(base, there)) {
  console.error(`${to} は、直しの元の作業フォルダの中にある。別の場所を選ぶ`);
  process.exit(1);
}
const skipped = new Set(["node_modules", "out", "voice"]);
cpSync(from, to, { recursive: true, filter: (path) => !relative(from, path) || !skipped.has(basename(path)) });
/** 配ったままの部品を後で見分ける。注文の触れないことは、足したか変えた部品を照らす（gate.ts） */
const parts = readdirSync(join(to, "src/parts")).sort();
writeFileSync(
  join(to, "scripts/shipped.json"),
  `${JSON.stringify(
    Object.fromEntries(
      parts.map((f) => [
        `src/parts/${f}`,
        createHash("sha256")
          .update(readFileSync(join(to, "src/parts", f)))
          .digest("hex"),
      ]),
    ),
    null,
    2,
  )}\n`,
);
const sample = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "voice.ts"), "make", "--silent", "--design", join(to, "src/films/sample/design.json"), "--out", join(to, "public/voice/sample")], { encoding: "utf8", env: { ...process.env, WAKARIUM_ORDER: "" } });
if (sample.status !== 0) {
  console.error(`見本の無音の声を作れない\n${sample.stderr}`);
  process.exit(1);
}
console.log(`${to} を作った。pnpm install は、絵を描き始めるときでよい`);
