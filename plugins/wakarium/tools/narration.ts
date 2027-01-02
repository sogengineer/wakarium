import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import type { Design, Line } from "../template/scripts/design.ts";
import { refuseBaseWrite } from "../template/scripts/order.ts";

const USAGE = `使い方:
  node narration.ts take    <設計図> <原稿>          声の文だけを、推敲に渡す形で書き出す（題の場面は除く）
  node narration.ts compare <設計図> <原稿> <推敲した原稿>   前と後を並べる。設計図は変えない
  node narration.ts put     <設計図> <原稿> <推敲した原稿>   字幕と読みだけを設計図に戻す`;

const stop: (why: string, code?: number) => never = (why, code = 2) => {
  console.error(why);
  process.exit(code);
};
const [act, designPath, path, polishedPath] = process.argv.slice(2);
if (!["take", "compare", "put"].includes(act) || !path || (act !== "take" && !polishedPath)) stop(USAGE);
const read = <T>(from: string): T => JSON.parse(readFileSync(from, "utf8"));
const write = (to: string, value: unknown) => {
  refuseBaseWrite(to);
  writeFileSync(to, `${JSON.stringify(value, null, 2)}\n`);
};

const d = read<Design>(designPath);
const lines = d.scenes.filter((s) => s.role !== "title").flatMap((s) => s.lines.map((line) => ({ s, line })));

if (act === "take") {
  if (existsSync(path) && statSync(path).ino === statSync(designPath).ino) stop("止めた: 原稿の書き出し先が、設計図そのもの\n次: 別の名前を渡す");
  write(
    path,
    lines.map(({ s, line }) => ({ line_id: line.line_id, caption: line.caption, speech: line.speech, link: s.link, screen: [s.on_screen_text.headline, s.on_screen_text.subtext, ...s.visual_spec.elements].filter(Boolean) })),
  );
  console.log(`${lines.length}文 → ${path}`);
  process.exit(0);
}

const taken = read<Line[]>(path);
const now = lines.map(({ line }) => line);
const moved = now.filter((l, i) => (["line_id", "caption", "speech"] as const).some((k) => l[k] !== taken[i]?.[k]));
if (moved.length || taken.length !== now.length) stop(`止めた: 原稿を書き出した後に、設計図の文が変わった: ${moved.map((l) => l.line_id).join(",") || "文の数"}\n次: take からやり直す`, 1);
/** 形は、下で確かめる */
const polished = read<Line[]>(polishedPath);
const ids = (list: Line[]) => list.map((l) => l.line_id).join(",");
if (!Array.isArray(polished) || ids(polished) !== ids(now)) stop("止めた: 文の数か順番か line_id が、設計図と違う\n次: 文を足さず、減らさず、並べ替えずに書き直してもらう", 1);
const empty = polished.filter((l) => ![l.caption, l.speech].every((t) => typeof t === "string" && t.trim()));
if (empty.length) stop(`止めた: caption か speech が空の文がある: ${ids(empty)}`, 1);

let changed = 0;
for (const [i, { s, line }] of lines.entries()) {
  const { caption, speech } = polished[i];
  if (caption === line.caption && speech === line.speech) continue;
  changed++;
  console.log(`${line.line_id}\n  前: ${line.caption}\n  後: ${caption}\n  読み: ${speech}`);
  if (caption !== line.caption && speech === line.speech) console.log("  知らせ: 字幕だけが変わり、読みは前のまま。同じ文を読むか確かめる");
  for (const c of s.visual_spec.cues.filter((c) => c.line_id === line.line_id)) for (const [, word] of c.change.matchAll(/「([^」]+)」/g)) if (line.caption.includes(word) && !caption.includes(word)) console.log(`  知らせ: 絵の動きが合図にしている「${word}」が、文から消えた。cues を直す`);
  if (act === "put") Object.assign(line, { caption, speech });
}
if (act === "put") write(designPath, d);
console.log(`${lines.length}文のうち ${changed}文が変わ${act === "put" ? `った → ${designPath}\n次: check-design.ts --fill で、秒と narration を合わせ直す` : "る。事実・数・名前・否定・条件が変わった文は、推敲した原稿を前の文に戻してから put"}`);
