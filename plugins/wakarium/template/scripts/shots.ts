import { execFile } from "node:child_process";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { FPS, UNCREDITED } from "../src/parts/timeline.ts";
import { paths, scenesOf, stop } from "./film.ts";
import { inputsOf, pass, readProgress, record, typecheck } from "./gate.ts";
import { hold, writeStatus } from "./job.ts";
import { orderText } from "./order.ts";
import { openStage } from "./stage.ts";
import { takeTitle } from "./title.ts";

const [film, outDir, pick = "all"] = process.argv.slice(2);
if (!film || !outDir) stop("使い方: node scripts/shots.ts <動画の名前> <出すフォルダ> [場面の番号を , で。書かなければ全部]");
if (orderText() !== null) hold();
pass(film, "shots");
writeStatus(film, "drawing");
typecheck(film);

const before = inputsOf(film);
const scenes = scenesOf(film);
const wanted = pick === "all" ? scenes : scenes.filter((s) => pick.split(",").includes(String(s.id)));
if (wanted.length === 0) stop(`場面 ${pick} が無い`);
const out = resolve(outDir);

/** 止まったコマだけでは、動く途中で文字に掛かる線や、残った矢印の先が写らない */
type Shot = ReturnType<typeof scenesOf>[number];
const KINDS: [string, (s: Shot) => number][] = [
  ["enter", (s) => s.from + Math.round(0.12 * FPS)],
  ["early", (s) => s.from + Math.floor(s.length * 0.3)],
  ["mid", (s) => s.from + Math.floor(s.length * 0.5)],
  ["late", (s) => s.from + Math.floor(s.length * 0.7)],
  ["last", (s) => s.from + s.length - 1],
];
const jobs = wanted.flatMap((s) => KINDS.map(([kind, at], i) => ({ kind, frame: at(s), name: `s${String(s.id).padStart(2, "0")}-${i + 1}-${kind}` })));
const problems: string[] = [];
const stage = await openStage(film, { probe: true });
let next = 0;

const worker = async () => {
  while (next < jobs.length) {
    const { kind, frame, name } = jobs[next++];
    const found = new Set<string>();
    await stage.still(frame, join(out, `${name}.jpeg`), {
      scale: 2 / 3,
      imageFormat: "jpeg",
      jpegQuality: 88,
      onBrowserLog: ({ text, type }) => {
        if (text.startsWith("PROBE ")) {
          const probed: { found: string[] } = JSON.parse(text.slice(6));
          for (const f of probed.found) found.add(f);
        } else if (type === "error") found.add(`エラー: ${text.slice(0, 200)}`);
      },
    });
    /** 切り替えの途中は字が重なって当然だが、出どころは欠けてはいけない */
    for (const f of found) if (kind !== "enter" || f.startsWith(UNCREDITED)) problems.push(`${name}: ${f}`);
  }
};
await Promise.all([worker(), worker(), worker(), worker()]);
await stage.close();

/** 1枚ずつ開くと、見る側のトークンを何倍も使う。1場面を1段に、入れ替わりの外の4コマを左から並べる */
const SHEET = { scenes: 5, w: 480, h: 270 };
const looks = KINDS.map(([kind], i) => `${i + 1}-${kind}`).slice(1);
const sheet = async (group: Shot[], n: number) => {
  const files = group.flatMap((s) => looks.map((look) => join(out, `s${String(s.id).padStart(2, "0")}-${look}.jpeg`)));
  const small = files.map((_, i) => `[${i}]scale=${SHEET.w}:${SHEET.h}[v${i}]`).join(";");
  const place = files.map((_, i) => `${(i % looks.length) * SHEET.w}_${Math.floor(i / looks.length) * SHEET.h}`).join("|");
  const path = join(out, `sheet-${n}.jpg`);
  await promisify(execFile)("ffmpeg", ["-v", "error", "-y", ...files.flatMap((f) => ["-i", f]), "-filter_complex", `${small};${files.map((_, i) => `[v${i}]`).join("")}xstack=inputs=${files.length}:layout=${place}`, "-frames:v", "1", "-update", "1", path]);
  return `  ${path}  上から場面 ${group.map((s) => s.id).join("・")}`;
};
const groups = Array.from({ length: Math.ceil(wanted.length / SHEET.scenes) }, (_, i) => wanted.slice(i * SHEET.scenes, (i + 1) * SHEET.scenes));
const sheets = await Promise.all(groups.map((group, i) => sheet(group, i + 1))).catch((e: Error) => [`  並べた一覧は作れなかった。1枚ずつ見る: ${e.message.slice(0, 200)}`]);

problems.sort();
console.log(`${jobs.length}枚 → ${out}`);
console.log(`並べた一覧（左から3割・5割・7割・最後）\n${sheets.join("\n")}`);
console.log(`気になる所 ${problems.length}件`);
for (const p of problems) console.log(`  ${p}`);
if (pick === "all") {
  const image = await takeTitle(film);
  const { title } = readProgress(film);
  if (title && title.image !== image) console.log(`題の1枚が、利用者の了承した絵と違う。もう一度見せる: ${paths(film).still}`);
  if (inputsOf(film) !== before) stop("撮っている間に中身が変わった。もう一度流す", 1);
  record(film, "shots", { of: before, problems });
}
process.exit(problems.length ? 1 : 0);
