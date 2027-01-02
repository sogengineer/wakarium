import { existsSync, readFileSync } from "node:fs";
import type { Design, Manifest } from "./design.ts";
import { engineAt } from "./engine.ts";
import { paths, readJson, stop } from "./film.ts";
import { imagesOf, inputsOf, list, narrationOf, orderSha, readingsOf, readProgress, record, shaOf, storyOf, titleText, voiceKey } from "./gate.ts";
import { hold, writeStatus } from "./job.ts";
import { DEFAULT_SPEED, type Decision, delegated, orderedVoice, readOrder } from "./order.ts";

const USAGE = `使い方:
  node scripts/step.ts <動画の名前>                              どこまで済み、次に何が足りないか
  node scripts/step.ts <動画の名前> approve title|images|voice <ファイル>   利用者が選んだときの言葉を、そのまま残す
  node scripts/step.ts <動画の名前> approve title|images|voice --order      注文（WAKARIUM_ORDER のファイル）に書いてあることと照らして残す
  node scripts/step.ts <動画の名前> --json                        いまの様子を、プログラムが読む形で出す
  node scripts/step.ts <動画の名前> done viewer|polish|readings|frames <ファイル>   分かったことを残す
  言葉は、先にファイルへ書く（命令に直に書くと、シェルが中の記号を実行することがある）`;

const [film, act, what, file] = process.argv.slice(2);
/** 頼んだプログラムが読むので、思わぬ失敗も JSON で返す */
if (process.argv.includes("--json"))
  process.on("uncaughtException", (e) => {
    stop(e.message, 2);
  });
if (!film || !/^[\w-]+$/.test(film)) stop(USAGE);
const { src, design, still, manifest } = paths(film);
if (!existsSync(src)) stop(`${src} が無い\n次: brief.md と facts.md をそこに書く`);

const need: (ok: unknown, why: string) => asserts ok = (ok, why) => {
  if (!ok) stop(`記録しない: ${why}`);
};
const plan = () => readJson<Design>(design);
const order = readOrder();
const byOrder = act === "approve" && file === "--order";
/** おまかせの欄は、決めた物と理由が decisions.json に無いと認めない。頼んだ人が、後で読めるようにする */
const decided = (field: string, value: string) => {
  const { decisions } = paths(film);
  const all = existsSync(decisions) ? readJson<Decision[]>(decisions) : [];
  need(
    all.some((d) => d.field === field && d.value === value && d.why?.trim()),
    `注文の ${field} はおまかせなのに、決めた「${value}」と理由が ${decisions} に無い`,
  );
  return `注文の ${field}: おまかせ。決めた物「${value}」`;
};
/** 注文で認めた声の名前と条件。記録に残し、result.json に写す */
let granted: { name?: string; license?: string | null } = {};
const GRANTS: Record<string, () => string | Promise<string>> = {
  title: () => {
    need(order, "注文が渡されていない（環境変数 WAKARIUM_ORDER）");
    const now = plan().meta.title;
    /** 理由を求めるかは、注文との照らしと同じ判定にする。直しで題を残せば、理由は要らない */
    if (delegated(order, plan()).includes("title")) return decided("title", now);
    const want = order.title ?? order.revise?.used_title;
    need(want === now, `題「${now}」が、注文の題「${want}」と違う`);
    return `注文の題: ${want}`;
  },
  images: () => stop("記録しない: 注文で作るときは、画像を取りに行かない。images から外し、札か図で代える"),
  voice: async () => {
    const { voice } = plan().meta;
    need(order && voice, "選んだ声の速さをまだ測っていない\n次: check-design.ts --fill で、job.ts start が測った声を設計図に写す");
    const speed = order.speed ?? DEFAULT_SPEED;
    need(voice.speed === speed, `声の速さ ${voice.speed} が、注文の ${speed} と違う`);
    const engine = engineAt();
    const listed = await engine.voices().catch((e: Error) => stop(`記録しない: ${e.message}`));
    const want = orderedVoice(order, listed);
    need(want, `注文の声の番号と名前の組が、エンジンの一覧に無い`);
    need(voice.speaker === want.speaker, `声 ${voice.speaker} が、注文の声 ${want.speaker}（${want.name}）と違う`);
    granted = { name: want.name, license: (await engine.licenses())(want) };
    return `${order.voice ? "注文の声" : "注文の声: おまかせ。エンジンの一覧の初めの声"}: ${want.name}（番号 ${want.speaker}、速さ ${speed}）`;
  },
};
if (byOrder) need(order, "注文が渡されていない（環境変数 WAKARIUM_ORDER）");
else if (act === "approve") need(!order, `人のいない実行では、言葉のファイルを了承に使えない\n次: node scripts/step.ts ${film} approve ${what} --order`);
const words = byOrder ? ((await GRANTS[what]?.()) ?? "") : file && existsSync(file) ? readFileSync(file, "utf8").trim() : "";
const from = byOrder ? { order: orderSha() ?? undefined } : {};
const at = new Date().toISOString();

const RECORDS: Record<string, () => void> = {
  "approve title": () => {
    const seen = readProgress(film).still;
    need(seen && existsSync(still), `見せる画像が無い\n次: node scripts/title.ts ${film}`);
    need(seen.image === shaOf(still) && seen.text === titleText(plan()), `画像を作った後に題が変わった\n次: node scripts/title.ts ${film} で作り直して、利用者に見せる`);
    record(film, "title", { words, image: seen.image, text: seen.text, at, ...from });
  },
  "approve images": () => {
    need(plan().images?.length, "設計図に images が無い。画像を使わないなら、了承は要らない");
    record(film, "images", { words, of: imagesOf(plan()), at, ...from });
  },
  "approve voice": () => {
    const { voice } = plan().meta;
    need(voice, "選んだ声の速さをまだ測っていない\n次: voice.ts pace");
    record(film, "voice", { words, chosen: voiceKey(voice), at, ...from, ...granted });
  },
  "done viewer": () => record(film, "viewer", { note: words, of: storyOf(plan()), at }),
  "done polish": () => record(film, "polish", { note: words, of: narrationOf(plan()), at }),
  "done readings": () => {
    need(existsSync(manifest) && readJson<Manifest>(manifest).lines.every((l) => l.voice), "本物の声がまだ無い\n次: voice.ts make");
    record(film, "readings", { note: words, of: readingsOf(film), at });
  },
  "done frames": () => {
    const { shots } = readProgress(film);
    need(shots?.of === inputsOf(film), `いまの中身のコマが無い\n次: node scripts/shots.ts ${film} <出すフォルダ>`);
    record(film, "frames", { note: words, left: shots.problems, of: shots.of, at });
  },
};

if (act === "--json") {
  const { first } = list(film);
  writeStatus(film);
  console.log(JSON.stringify({ ok: true, film, done: !first, step: first?.key ?? null, name: first?.name ?? null, why: first?.why ?? null, next: first?.next ?? null, order: orderSha() }));
  process.exit(first ? 1 : 0);
}
if (act) {
  const save = RECORDS[`${act} ${what}`];
  if (!save) stop(USAGE);
  need(words, file ? `${file} が無いか、空` : "言葉を書いたファイルを渡していない");
  if (order) hold();
  save();
  console.log(`記録した: ${act} ${what}（下の一覧は、前の手順がそろうまで先へ進まない）\n`);
}
writeStatus(film);
const { first, rows, sample } = list(film);
console.log(rows.join("\n"));
if (first) console.log(`\n足りない物: ${first.name}: ${first.why}\n次: ${first.next}`);
else console.log(sample ? "\n見本は、これだけで書き出せる" : "\n全部済んだ。音は、利用者に聞いてもらう");
process.exit(act || !first ? 0 : 1);
