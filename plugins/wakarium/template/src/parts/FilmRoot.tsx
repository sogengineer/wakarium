import type { FC } from "react";
import { Composition } from "remotion";
import { Film } from "./Film";
import { Probe } from "./Probe";
import type { RoadmapPlan } from "./Roadmap";
import { type Script, timeline, totalFrames, type Voice } from "./timeline";

const FPS = 30;

/** 動画ごとの figures.tsx が出す物 */
export type Drawn = { figures: Record<number, FC>; roadmap?: RoadmapPlan };

export const filmRoot = (film: Drawn & { script: Script; voice: Voice; voiceDir: string }): FC => {
  const scenes = timeline(film.script, film.voice, FPS);
  const Whole: FC<{ probe: boolean }> = ({ probe }) => (
    <>
      <Film scenes={scenes} figures={film.figures} voiceDir={film.voiceDir} roadmap={film.roadmap} />
      {probe && <Probe />}
    </>
  );
  return () => <Composition id="Film" component={Whole} width={1920} height={1080} fps={FPS} durationInFrames={totalFrames(scenes)} defaultProps={{ probe: false }} />;
};
