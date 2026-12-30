import type { CSSProperties, FC } from "react";
import { Img, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { useScene } from "./motion";
import { C } from "./theme";
import { creditsAt, LEAD_SEC, type TimedScene } from "./timeline";

/** 元の画像の画素で数えた、正方形の切り抜き */
export type Crop = { x: number; y: number; size: number };
type PhotoProps = { id: string; x: number; y: number; w: number; h: number; fit?: "cover" | "contain"; focus?: string; crop?: Crop; round?: boolean; style?: Pick<CSSProperties, "opacity" | "translate" | "scale"> };

/** 画像はここからだけ描く。出どころを出さない場面に、画像だけが出ることを防ぐ。ND の画像は切り抜かない */
export const Photo: FC<PhotoProps> = ({ id, x, y, w, h, fit = "cover", focus = "50% 50%", crop, round = false, style }) => {
  const scene = useScene();
  const picture = scene.images.find((p) => p.id === id);
  if (!picture) throw new Error(`場面${scene.id} で使うと設計図に書いていない画像「${id}」`);
  const whole = /\bND\b/.test(picture.license);
  if (whole && (crop || round)) throw new Error(`「${id}」は ND の画像なので、切り抜けない。crop と round を付けず、Photo で全体を見せる`);
  const view = crop && { objectViewBox: `xywh(${crop.x}px ${crop.y}px ${crop.size}px ${crop.size}px)` };
  return (
    <Img
      src={staticFile(picture.file)}
      alt={picture.shows}
      data-photo={picture.credit ?? ""}
      style={{ position: "absolute", left: x, top: y, width: w, height: h, objectFit: whole ? "contain" : fit, objectPosition: focus, borderRadius: whole ? 0 : round ? "50%" : 16, boxShadow: round ? `0 0 0 6px ${C.person}` : undefined, ...view, ...style }}
    />
  );
};

const CREDIT = { top: 1034, above: 996 } as const;
/** 切り替えの間は、前の場面の画像も見えている。両方の出どころを、消えるまで出す */
export const Credit: FC<{ scene: TimedScene; before?: TimedScene }> = ({ scene, before }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return creditsAt(scene, frame < LEAD_SEC * fps ? before : undefined).map((text, i) => (
    <div key={text} data-words="" data-credit="" style={{ position: "absolute", left: 80, right: 80, top: i === 0 ? CREDIT.top : CREDIT.above, textAlign: "right", fontSize: 26, fontWeight: 500, lineHeight: "36px", color: C.soft, whiteSpace: "nowrap" }}>
      {text}
    </div>
  ));
};
