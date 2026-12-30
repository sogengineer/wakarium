import type { CSSProperties, FC } from "react";
import { Img, staticFile } from "remotion";
import { useScene } from "./motion";
import { C } from "./theme";

type PhotoProps = { id: string; x: number; y: number; w: number; h: number; fit?: "cover" | "contain"; focus?: string; style?: Pick<CSSProperties, "opacity" | "translate" | "scale"> };

/** 画像はここからだけ描く。出どころを出さない場面に、画像だけが出ることを防ぐ。ND の画像は切り抜かない */
export const Photo: FC<PhotoProps> = ({ id, x, y, w, h, fit = "cover", focus = "50% 50%", style }) => {
  const scene = useScene();
  const picture = scene.images.find((p) => p.id === id);
  if (!picture) throw new Error(`場面${scene.id} で使うと設計図に書いていない画像「${id}」`);
  const whole = /\bND\b/.test(picture.license);
  return <Img src={staticFile(picture.file)} alt={picture.shows} data-photo={picture.credit ?? ""} style={{ position: "absolute", left: x, top: y, width: w, height: h, objectFit: whole ? "contain" : fit, objectPosition: focus, borderRadius: whole ? 0 : 16, ...style }} />;
};

export const Credit: FC = () => {
  const text = useScene()
    .images.flatMap((p) => p.credit ?? [])
    .join("　");
  if (!text) return null;
  return (
    <div data-words="" data-credit="" style={{ position: "absolute", left: 80, right: 80, top: 1034, textAlign: "right", fontSize: 26, fontWeight: 500, lineHeight: "36px", color: C.soft, whiteSpace: "nowrap" }}>
      {text}
    </div>
  );
};
