import type { Design } from "./design.ts";
import { isMain, paths, readJson, scenesOf, stop } from "./film.ts";
import { pass, record, shaOf, titleText, typecheck } from "./gate.ts";
import { hold, writeStatus } from "./job.ts";
import { orderText } from "./order.ts";
import { openStage } from "./stage.ts";

/** 題の1枚の、動きが終わったコマ。了承した画像と1バイトずつ比べるので、撮り方を変えない */
export const takeTitle = async (film: string) => {
  const { still, design } = paths(film);
  const stage = await openStage(film, { probe: false });
  await stage.still(scenesOf(film)[0].length - 2, still, { imageFormat: "png" });
  await stage.close();
  const image = shaOf(still);
  record(film, "still", { image, text: titleText(readJson<Design>(design)) });
  return image;
};

if (isMain(import.meta.filename)) {
  const [film] = process.argv.slice(2);
  if (!film) stop("使い方: node scripts/title.ts <動画の名前>");
  pass(film, "title");
  if (orderText() !== null) hold();
  writeStatus(film, "drawing");
  typecheck(film);
  await takeTitle(film);
  console.log(`題の1枚 → ${paths(film).still}\nこの画像を利用者に見せ、選んでもらう`);
}
