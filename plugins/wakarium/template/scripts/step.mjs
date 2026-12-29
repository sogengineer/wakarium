import { existsSync } from "node:fs";
import { paths, readJson, stop } from "./film.mjs";
import { inputsOf, list, readingsOf, readProgress, record, shaOf, storyOf, titleText } from "./gate.mjs";

const USAGE = `使い方:
  node scripts/step.mjs <動画の名前>                              どこまで済み、次に何が足りないか
  node scripts/step.mjs <動画の名前> approve title|voice "<言葉>"   利用者が選んだときの言葉を、そのまま残す
  node scripts/step.mjs <動画の名前> done viewer|readings|frames "<分かったこと>"`;

const [film, act, what, words] = process.argv.slice(2);
if (!film || !/^[\w-]+$/.test(film)) stop(USAGE);
const { src, design, still, manifest } = paths(film);
if (!existsSync(src)) stop(`${src} が無い\n次: brief.md と facts.md をそこに書く`);

const need = (ok, why) => {
  if (!ok) stop(`記録しない: ${why}`);
};
const plan = () => readJson(design);
const at = new Date().toISOString();

const RECORDS = {
  "approve title": () => {
    const seen = readProgress(film).still;
    need(seen && existsSync(still), `見せる画像が無い\n次: node scripts/title.mjs ${film}`);
    need(seen.image === shaOf(still) && seen.text === titleText(plan()), `画像を作った後に題が変わった\n次: node scripts/title.mjs ${film} で作り直して、利用者に見せる`);
    record(film, "title", { words, image: seen.image, text: seen.text, at });
  },
  "approve voice": () => {
    const { voice } = plan().meta;
    need(voice, "選んだ声の速さをまだ測っていない\n次: voice.mjs pace");
    record(film, "voice", { words, speaker: voice.speaker, speed: voice.speed, at });
  },
  "done viewer": () => record(film, "viewer", { note: words, of: storyOf(plan()), at }),
  "done readings": () => {
    need(existsSync(manifest) && readJson(manifest).speaker !== null, "本物の声がまだ無い\n次: voice.mjs make");
    record(film, "readings", { note: words, of: readingsOf(film), at });
  },
  "done frames": () => {
    const { shots } = readProgress(film);
    need(shots?.of === inputsOf(film), `いまの中身のコマが無い\n次: node scripts/shots.mjs ${film} <出すフォルダ>`);
    record(film, "frames", { note: words, left: shots.problems, of: shots.of, at });
  },
};

if (act) {
  const save = RECORDS[`${act} ${what}`];
  if (!save) stop(USAGE);
  need(words?.trim(), "言葉が空");
  save();
}
const { first, rows, sample } = list(film);
console.log(rows.join("\n"));
if (first) console.log(`\n足りない物: ${first.name}: ${first.why}\n次: ${first.next}`);
else console.log(sample ? "\n見本は、これだけで書き出せる" : "\n全部済んだ。音は、利用者に聞いてもらう");
process.exit(act || !first ? 0 : 1);
