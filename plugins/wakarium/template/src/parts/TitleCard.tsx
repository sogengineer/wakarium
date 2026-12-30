import type { FC } from "react";
import { AbsoluteFill } from "remotion";
import { useScene } from "./motion";
import { Credit } from "./Photo";
import { BACK, C, SIZE } from "./theme";

/** 最初のコマは、再生する前の1枚の絵として出るので、題と添え書きは動かさずに初めから見せる */
export const TitleCard: FC<{ lines: string[]; Picture: FC }> = ({ lines, Picture }) => {
  const { subtext } = useScene();
  return (
    <AbsoluteFill style={{ background: BACK, color: C.ink }}>
      <div data-words="" style={{ position: "absolute", left: 80, top: 100, fontSize: SIZE.title, fontWeight: 800, lineHeight: "160px", whiteSpace: "pre" }}>
        {lines.join("\n")}
      </div>
      {subtext && (
        <div data-words="" style={{ position: "absolute", left: 85, top: 436, fontSize: SIZE.subtext, fontWeight: 600, lineHeight: "66px", color: C.soft, whiteSpace: "nowrap" }}>
          {subtext}
        </div>
      )}
      <AbsoluteFill data-figure="">
        <Picture />
      </AbsoluteFill>
      <Credit />
    </AbsoluteFill>
  );
};
