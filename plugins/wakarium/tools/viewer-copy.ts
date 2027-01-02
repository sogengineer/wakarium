import { readFileSync, writeFileSync } from "node:fs";
import type { Draft, DraftScene } from "../template/scripts/design.ts";
import { refuseBaseWrite } from "../template/scripts/order.ts";

const [designPath, outPath] = process.argv.slice(2);
if (!outPath) {
  console.error("使い方: node viewer-copy.ts <設計図> <見る人に渡す写しの場所>");
  process.exit(2);
}
const HIDDEN: (keyof DraftScene & ("role" | "purpose" | "point" | "link" | "message" | "fact_ids"))[] = ["role", "purpose", "point", "link", "message", "fact_ids"];
const design: Draft = JSON.parse(readFileSync(designPath, "utf8"));
const { audit: _, images: __, ...d } = design;
delete d.meta.key_points;
delete d.meta.audience;
for (const s of d.scenes) for (const k of HIDDEN) delete s[k];
refuseBaseWrite(outPath);
writeFileSync(outPath, `${JSON.stringify(d, null, 1)}\n`);
console.log(`題「${d.meta.title}」 ${d.scenes.length}場面 → ${outPath}`);
