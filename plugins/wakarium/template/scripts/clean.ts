/** 注文の作業が終わった後に、入れた部品と一時の物を消す。動画・設計図・声・結果は残す */
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { root, stop } from "./film.ts";
import { hold, release, STATUS } from "./job.ts";

if (!existsSync(STATUS)) stop("注文の作業をしたフォルダでない（status.json が無い）。何も消さない");
hold();
const out = join(root, "out");
const titles = existsSync(out) ? readdirSync(out).filter((f) => f.endsWith("-title.png")) : [];
const removed = ["node_modules", ".film", "previous", ...titles.map((f) => `out/${f}`)].filter((f) => existsSync(join(root, f)));
for (const f of removed) rmSync(join(root, f), { recursive: true, force: true });
release();
console.log(JSON.stringify({ ok: true, removed }));
