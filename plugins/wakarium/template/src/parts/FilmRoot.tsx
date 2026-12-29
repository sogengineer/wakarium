import type { FC } from "react";
import { Composition } from "remotion";
import { Film } from "./Film";
import { Probe } from "./Probe";
import type { RoadmapPlan } from "./Roadmap";
import { type Script, timeline, totalFrames, type Voice } from "./timeline";

const FPS = 30;

export const filmRoot = (film: { script: Script; voice: Voice; voiceDir: string; figures: Record<number, FC>; roadmap?: RoadmapPlan }): FC => {
  const scenes = timeline(film.script, film.voice, FPS);
  const Whole: FC<{ probe: boolean }> = ({ probe }) => (
    <>
      <Film scenes={scenes} figures={film.figures} voiceDir={film.voiceDir} roadmap={film.roadmap} />
      {probe && <Probe />}
    </>
  );
  return () => <Composition id="Film" component={Whole} width={1920} height={1080} fps={FPS} durationInFrames={totalFrames(scenes)} defaultProps={{ probe: false }} />;
};
