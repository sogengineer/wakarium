import { paths, readJson, scenesOf, stop } from "./film.mjs";
import { pass, record, shaOf, titleText, typecheck } from "./gate.mjs";
import { openStage } from "./stage.mjs";

/** 題の1枚の、動きが終わったコマ。了承した画像と1バイトずつ比べるので、撮り方を変えない */
export const takeTitle = async (film) => {
  const { still, design } = paths(film);
  const stage = await openStage(film, { probe: false });
  await stage.still(scenesOf(film)[0].length - 2, still, { imageFormat: "png" });
  await stage.close();
  const image = shaOf(still);
  record(film, "still", { image, text: titleText(readJson(design)) });
  return image;
};

if (import.meta.main) {
  const [film] = process.argv.slice(2);
  if (!film) stop("使い方: node scripts/title.mjs <動画の名前>");
  pass(film, "title");
  typecheck(film);
  await takeTitle(film);
  console.log(`題の1枚 → ${paths(film).still}\nこの画像を利用者に見せ、選んでもらう`);
}
