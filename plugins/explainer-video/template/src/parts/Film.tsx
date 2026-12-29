import { Audio } from "@remotion/media";
import type { FC } from "react";
import { AbsoluteFill, Freeze, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { EASE, SceneClock, useScene } from "./motion";
import { Roadmap, type RoadmapPlan } from "./Roadmap";
import { TitleCard } from "./TitleCard";
import { BACK, C, FONT, SIZE } from "./theme";
import { LEAD_SEC, type TimedScene } from "./timeline";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const Heading: FC<{ stays: boolean }> = ({ stays }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { headline, subtext } = useScene();
  const p = stays ? 1 : interpolate(frame, [0.1 * fps, 0.45 * fps], [0, 1], { ...clamp, easing: EASE.out });
  return (
    <div style={{ opacity: p, translate: `0 ${(1 - p) * 16}px` }}>
      <div style={{ position: "absolute", left: 80, top: 136, fontSize: SIZE.headline, fontWeight: 700, lineHeight: "116px", whiteSpace: "nowrap" }}>{headline}</div>
      {subtext && <div style={{ position: "absolute", left: 84, top: 256, fontSize: SIZE.subtext, fontWeight: 500, lineHeight: "62px", color: C.soft, whiteSpace: "nowrap" }}>{subtext}</div>}
    </div>
  );
};

const Caption: FC = () => {
  const frame = useCurrentFrame();
  const { lines } = useScene();
  const now = lines.findLast((l) => frame >= l.from);
  if (!now) return null;
  return <div style={{ position: "absolute", left: 80, right: 80, top: 920, height: 60, textAlign: "center", fontSize: SIZE.caption, fontWeight: 600, lineHeight: "60px", whiteSpace: "nowrap" }}>{now.caption}</div>;
};

/** plus-lighter で足さないと、両方の場面にある部品の影と半透明が、境目で一瞬だけ濃くなる */
const Figures: FC<{ scene: TimedScene; Figure: FC; before?: TimedScene; Before?: FC }> = ({ scene, Figure, before, Before }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const old = before && Before ? interpolate(frame, [0, LEAD_SEC * fps], [1, 0], clamp) : 0;
  return (
    <AbsoluteFill style={{ isolation: "isolate" }}>
      {before && Before && old > 0 && (
        <SceneClock value={before}>
          <AbsoluteFill style={{ opacity: old }}>
            <Freeze frame={before.length - 1}>
              <Before />
            </Freeze>
          </AbsoluteFill>
        </SceneClock>
      )}
      <SceneClock value={scene}>
        <AbsoluteFill style={{ opacity: 1 - old, mixBlendMode: old > 0 ? "plus-lighter" : undefined }}>
          <Figure />
        </AbsoluteFill>
      </SceneClock>
    </AbsoluteFill>
  );
};

const OldHeading: FC<{ scene: TimedScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const opacity = interpolate(frame, [0, 0.12 * fps], [1, 0], clamp);
  if (opacity === 0) return null;
  return (
    <SceneClock value={scene}>
      <AbsoluteFill style={{ opacity }}>{scene.titleLines ? <TitleCard lines={scene.titleLines} /> : <Heading stays />}</AbsoluteFill>
    </SceneClock>
  );
};

export const Film: FC<{ scenes: TimedScene[]; figures: Record<number, FC>; voiceDir: string; roadmap?: RoadmapPlan }> = ({ scenes, figures, voiceDir, roadmap }) => (
  <AbsoluteFill style={{ background: BACK, color: C.ink, fontFamily: FONT, fontFeatureSettings: '"palt"', lineHeight: 1.4 }}>
    {scenes.map((scene, i) => {
      const Figure = figures[scene.id];
      const before = scenes[i - 1];
      const Before = before && figures[before.id];
      if (!Figure) throw new Error(`場面${scene.id} の図が無い`);
      const sameHeading = !before?.titleLines && before?.headline === scene.headline && before?.subtext === scene.subtext;
      return (
        <Sequence key={scene.id} from={scene.from} durationInFrames={scene.length} name={`${scene.id} ${scene.headline}`}>
          <Figures scene={scene} Figure={Figure} before={before} Before={Before} />
          {before && !sameHeading && <OldHeading scene={before} />}
          <SceneClock value={scene}>
            {scene.titleLines ? (
              <TitleCard lines={scene.titleLines} />
            ) : (
              <>
                <Heading stays={sameHeading} />
                <Caption />
              </>
            )}
            {scene.lines.map((l) => (
              <Sequence key={l.id} from={l.from} durationInFrames={l.to - l.from} name={l.id}>
                <Audio src={staticFile(`${voiceDir}/${l.file}`)} />
              </Sequence>
            ))}
          </SceneClock>
        </Sequence>
      );
    })}
    {roadmap && <Roadmap plan={roadmap} scenes={scenes} />}
  </AbsoluteFill>
);
