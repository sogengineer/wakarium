import type { FC } from "react";
import { fade, mix, nudge, pop, rise, useCue } from "../../parts/motion";
import { Arrow, Card, Mark, Person, Tag } from "../../parts/shapes";
import { C, SHADOW } from "../../parts/theme";

const SHELF = { left: 260, y: 960, width: 1400 } as const;
const BOOKS = [{ w: 122, h: 330, color: C.main }, { w: 162, h: 285, color: C.other }, { w: 108, h: 345, color: C.soft }, null, { w: 135, h: 315, color: C.main }, { w: 122, h: 270, color: C.soft }, { w: 162, h: 338, color: C.other }];

const Reserved: FC<{ x: number; y: number }> = ({ x, y }) => (
  <div style={{ position: "absolute", left: x, top: y, width: 260, height: 340, borderRadius: "12px 22px 22px 12px", background: C.main, boxShadow: SHADOW, display: "grid", placeItems: "center" }}>
    <Tag kind="person">取り置き</Tag>
  </div>
);

const Title: FC = () => {
  const cue = useCue();
  return (
    <>
      <div style={{ position: "absolute", left: SHELF.left, top: SHELF.y - 360, width: SHELF.width, height: 360, display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 14 }}>
        {BOOKS.map((b, i) => (b ? <div key={i} style={{ width: b.w, height: b.h, borderRadius: 10, background: b.color }} /> : <div key={i} style={{ width: 180, height: 335, borderRadius: 10, border: `6px dashed ${C.bad}`, boxSizing: "border-box", ...nudge(cue.line(0, { at: 0.1, dur: 0.8 })) }} />))}
      </div>
      <div style={{ position: "absolute", left: SHELF.left, top: SHELF.y, width: SHELF.width, height: 16, borderRadius: 8, background: C.ink }} />
    </>
  );
};

const Blocked: FC = () => {
  const cue = useCue();
  return (
    <>
      <Person cx={420} cy={580} size={240} name="ほかの人" color={C.line} />
      <Reserved x={1340} y={430} />
      <Arrow from={[570, 580]} to={[1176, 580]} draw={cue.line(0, { at: 0.15, dur: 0.8 })} color={C.soft} width={14} />
      <Mark cx={1250} cy={580} size={120} ok={false} draw={cue.line(0, { at: 0.75, dur: 0.4 })} style={pop(cue.line(0, { at: 0.7, dur: 0.4 }))} />
    </>
  );
};

const Waiting: FC = () => {
  const cue = useCue();
  const moved = cue.line(0, { at: 0.55, dur: 0.9 });
  return (
    <>
      <Card x={160} y={370} w={600} h={490}>
        朝 頼む
      </Card>
      <Card x={960} y={370} w={800} h={490}>
        夕方 借りる
      </Card>
      <div style={rise(cue.line(0, { at: 0.2 }))}>
        <Reserved x={mix(moved, 330, 1040)} y={480} />
      </div>
      <div style={fade(moved)}>
        <Person cx={1550} cy={610} size={220} name="あなた" />
      </div>
    </>
  );
};

export const figures: Record<number, FC> = { 1: Title, 2: Blocked, 3: Waiting };
