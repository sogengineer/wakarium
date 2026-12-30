import { existsSync, readFileSync } from "node:fs";
import type { Design, Manifest } from "./design.ts";
import { paths, readJson, stop } from "./film.ts";
import { imagesOf, inputsOf, list, narrationOf, readingsOf, readProgress, record, shaOf, storyOf, titleText, voiceKey } from "./gate.ts";

const USAGE = `使い方:
  node scripts/step.ts <動画の名前>                              どこまで済み、次に何が足りないか
  node scripts/step.ts <動画の名前> approve title|images|voice <ファイル>   利用者が選んだときの言葉を、そのまま残す
  node scripts/step.ts <動画の名前> done viewer|polish|readings|frames <ファイル>   分かったことを残す
  言葉は、先にファイルへ書く（命令に直に書くと、シェルが中の記号を実行することがある）`;

const [film, act, what, file] = process.argv.slice(2);
if (!film || !/^[\w-]+$/.test(film)) stop(USAGE);
const { src, design, still, manifest } = paths(film);
if (!existsSync(src)) stop(`${src} が無い\n次: brief.md と facts.md をそこに書く`);

const need: (ok: unknown, why: string) => asserts ok = (ok, why) => {
  if (!ok) stop(`記録しない: ${why}`);
};
const plan = () => readJson<Design>(design);
const words = file && existsSync(file) ? readFileSync(file, "utf8").trim() : "";
const at = new Date().toISOString();

const RECORDS: Record<string, () => void> = {
  "approve title": () => {
    const seen = readProgress(film).still;
    need(seen && existsSync(still), `見せる画像が無い\n次: node scripts/title.ts ${film}`);
    need(seen.image === shaOf(still) && seen.text === titleText(plan()), `画像を作った後に題が変わった\n次: node scripts/title.ts ${film} で作り直して、利用者に見せる`);
    record(film, "title", { words, image: seen.image, text: seen.text, at });
  },
  "approve images": () => {
    need(plan().images?.length, "設計図に images が無い。画像を使わないなら、了承は要らない");
    record(film, "images", { words, of: imagesOf(plan()), at });
  },
  "approve voice": () => {
    const { voice } = plan().meta;
    need(voice, "選んだ声の速さをまだ測っていない\n次: voice.ts pace");
    record(film, "voice", { words, chosen: voiceKey(voice), at });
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

if (act) {
  const save = RECORDS[`${act} ${what}`];
  if (!save) stop(USAGE);
  need(words, file ? `${file} が無いか、空` : "言葉を書いたファイルを渡していない");
  save();
  console.log(`記録した: ${act} ${what}（下の一覧は、前の手順がそろうまで先へ進まない）\n`);
}
const { first, rows, sample } = list(film);
console.log(rows.join("\n"));
if (first) console.log(`\n足りない物: ${first.name}: ${first.why}\n次: ${first.next}`);
else console.log(sample ? "\n見本は、これだけで書き出せる" : "\n全部済んだ。音は、利用者に聞いてもらう");
process.exit(act || !first ? 0 : 1);
