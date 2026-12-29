import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { bundle } from "@remotion/bundler";
import { openBrowser, renderStill, selectComposition } from "@remotion/renderer";
import { openFilm, root } from "./film.mjs";

const [film, outDir, pick = "all", kinds = "first,mid,last"] = process.argv.slice(2);
if (!film || !outDir) {
  console.error("使い方: node scripts/shots.mjs <動画の名前> <出すフォルダ> [場面の番号を , で。all なら全部] [first,mid,last]");
  process.exit(2);
}

const { entry, scenes } = openFilm(film);
const wanted = pick === "all" ? scenes : scenes.filter((s) => pick.split(",").includes(String(s.id)));
const out = resolve(outDir);
mkdirSync(out, { recursive: true });

const serveUrl = await bundle({ entryPoint: entry, publicDir: join(root, "public") });
const browser = await openBrowser("chrome");
const inputProps = { probe: true };
const composition = await selectComposition({ serveUrl, id: "Film", inputProps, puppeteerInstance: browser });

const at = { first: (s) => s.from, mid: (s) => s.from + Math.floor(s.length / 2), last: (s) => s.from + s.length - 1 };
const jobs = wanted.flatMap((s) => kinds.split(",").map((kind) => ({ s, kind, frame: at[kind](s) })));
const problems = [];
let next = 0;

const worker = async () => {
  while (next < jobs.length) {
    const { s, kind, frame } = jobs[next++];
    const name = `s${String(s.id).padStart(2, "0")}-${{ first: 1, mid: 2, last: 3 }[kind]}-${kind}`;
    const found = new Set();
    await renderStill({
      serveUrl,
      composition,
      inputProps,
      puppeteerInstance: browser,
      frame,
      scale: 2 / 3,
      imageFormat: "jpeg",
      jpegQuality: 88,
      output: join(out, `${name}.jpeg`),
      onBrowserLog: ({ text, type }) => {
        if (text.startsWith("PROBE ")) for (const f of JSON.parse(text.slice(6)).found) found.add(f);
        else if (type === "error") found.add(`エラー: ${text.slice(0, 200)}`);
      },
    });
    if (kind !== "first") for (const f of found) problems.push(`${name}: ${f}`);
  }
};
await Promise.all([worker(), worker(), worker(), worker()]);
await browser.close({ silent: true });

console.log(`${jobs.length}枚 → ${out}`);
console.log(`気になる所 ${problems.length}件`);
for (const p of problems.sort()) console.log(`  ${p}`);
process.exit(problems.length ? 1 : 0);
