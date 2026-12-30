import { readFileSync, writeFileSync } from "node:fs";

const USAGE = `使い方:
  node narration.mjs take    <設計図> <原稿>          声の文だけを、推敲に渡す形で書き出す（題の場面は除く）
  node narration.mjs compare <設計図> <推敲した原稿>   前と後を並べる。設計図は変えない
  node narration.mjs put     <設計図> <推敲した原稿>   字幕と読みだけを設計図に戻す`;

const stop = (why, code = 2) => {
  console.error(why);
  process.exit(code);
};
const [act, designPath, path] = process.argv.slice(2);
if (!["take", "compare", "put"].includes(act) || !path) stop(USAGE);
const read = (from) => JSON.parse(readFileSync(from, "utf8"));
const write = (to, value) => writeFileSync(to, `${JSON.stringify(value, null, 2)}\n`);

const d = read(designPath);
const lines = d.scenes.filter((s) => s.role !== "title").flatMap((s) => s.lines.map((line) => ({ s, line })));

if (act === "take") {
  write(
    path,
    lines.map(({ s, line }) => ({ line_id: line.line_id, caption: line.caption, speech: line.speech, screen: [s.on_screen_text.headline, s.on_screen_text.subtext, ...s.visual_spec.elements].filter(Boolean) })),
  );
  console.log(`${lines.length}文 → ${path}`);
  process.exit(0);
}

const polished = read(path);
const ids = (list) => list.map((l) => l.line_id).join(",");
if (!Array.isArray(polished) || ids(polished) !== ids(lines.map((l) => l.line))) stop("止めた: 文の数か順番か line_id が、設計図と違う\n次: 文を足さず、減らさず、並べ替えずに書き直してもらう", 1);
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
console.log(`${lines.length}文のうち ${changed}文が変わ${act === "put" ? `った → ${designPath}\n次: check-design.mjs --fill で、秒と narration を合わせ直す` : "る。事実・数・名前・否定・条件が変わった文は、推敲した原稿を前の文に戻してから put"}`);
