import type { FC } from "react";
import { useScene } from "./motion";
import { C, SIZE } from "./theme";

/** 最初のコマは、再生する前の1枚の絵として出るので、題と添え書きは動かさずに初めから見せる */
export const TitleCard: FC<{ lines: string[] }> = ({ lines }) => {
  const { subtext } = useScene();
  return (
    <>
      <div style={{ position: "absolute", left: 80, top: 145, width: 18, height: 300, borderRadius: 9, background: C.main }} />
      <div style={{ position: "absolute", left: 130, top: 130, fontSize: SIZE.title, fontWeight: 800, lineHeight: "160px", whiteSpace: "pre" }}>{lines.join("\n")}</div>
      {subtext && <div style={{ position: "absolute", left: 134, top: 462, fontSize: SIZE.subtext, fontWeight: 600, lineHeight: "66px", color: C.soft, whiteSpace: "nowrap" }}>{subtext}</div>}
    </>
  );
};
