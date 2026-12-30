import { readFileSync, writeFileSync } from "node:fs";

const [designPath, outPath] = process.argv.slice(2);
if (!outPath) {
  console.error("使い方: node viewer-copy.mjs <設計図> <見る人に渡す写しの場所>");
  process.exit(2);
}
const HIDDEN = ["role", "purpose", "point", "link", "message", "fact_ids"];
const { audit: _, images: __, ...d } = JSON.parse(readFileSync(designPath, "utf8"));
delete d.meta.key_points;
delete d.meta.audience;
for (const s of d.scenes) for (const k of HIDDEN) delete s[k];
writeFileSync(outPath, `${JSON.stringify(d, null, 1)}\n`);
console.log(`題「${d.meta.title}」 ${d.scenes.length}場面 → ${outPath}`);
