export type Picture = { id: string; shows: string; file: string; license: string; credit: string | null; scene_ids: number[] };

export type Script = {
  meta: { title: string };
  images?: Picture[];
  scenes: {
    scene_id: number;
    role: string;
    title_lines?: string[];
    lines: { line_id: string; caption: string }[];
    on_screen_text: { headline: string; subtext: string | null };
  }[];
};

export type Voice = { lines: { line_id: string; file: string; duration_sec: number }[] };

export type TimedLine = { id: string; caption: string; file: string; from: number; to: number };

export type TimedScene = {
  id: number;
  titleLines?: string[];
  from: number;
  length: number;
  lines: TimedLine[];
  headline: string;
  subtext: string | null;
  images: Picture[];
};

/** 1場面の出どころは1行。前の場面と同じなら、1行だけ */
export const creditsAt = (scene: TimedScene, before?: TimedScene) => {
  const lines = [scene, before].map((s) => (s?.images ?? []).flatMap((p) => p.credit ?? []).join("　"));
  return [...new Set(lines)].filter(Boolean);
};

export const LEAD_SEC = 0.3;
const GAP_SEC = 0.28;
const TAIL_SEC = 0.4;

export const timeline = (script: Script, voice: Voice, fps: number): TimedScene[] => {
  const spoken = new Map(voice.lines.map((l) => [l.line_id, l]));
  let from = 0;
  return script.scenes.map((s) => {
    let at = Math.round(LEAD_SEC * fps);
    const lines = s.lines.map((l, i) => {
      const v = spoken.get(l.line_id);
      if (!v) throw new Error(`${l.line_id} の音声が無い`);
      if (i > 0) at += Math.round(GAP_SEC * fps);
      const start = at;
      at += Math.ceil(v.duration_sec * fps);
      return { id: l.line_id, caption: l.caption, file: v.file, from: start, to: at };
    });
    const scene = {
      id: s.scene_id,
      titleLines: s.role === "title" ? (s.title_lines ?? [s.on_screen_text.headline]) : undefined,
      from,
      length: at + Math.round(TAIL_SEC * fps),
      lines,
      headline: s.on_screen_text.headline,
      subtext: s.on_screen_text.subtext,
      images: (script.images ?? []).filter((p) => p.scene_ids.includes(s.scene_id)),
    };
    from += scene.length;
    return scene;
  });
};

export const totalFrames = (scenes: TimedScene[]) => scenes.reduce((sum, s) => sum + s.length, 0);
