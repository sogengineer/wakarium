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

/** 画面に出ていない出どころの指摘の頭。Probe.tsx が書き、gate.ts はこの文が残る間は書き出さない */
export const UNCREDITED = "画像の出どころが出ていない";

/** 1場面の出どころは1行。前の場面と同じなら、1行だけ */
export const creditsAt = (scene: TimedScene, before?: TimedScene) => {
  const lines = [scene, before].map((s) => (s?.images ?? []).flatMap((p) => p.credit ?? []).join("　"));
  return [...new Set(lines)].filter(Boolean);
};

/**
 * 秒とコマの数え方は、ここだけで決める。描く部品・検査・声を作る道具が同じ物を読む。
 * Node が直に読むので、このファイルから値を import するときは、拡張子 .ts まで書く。
 */
export const FPS = 30;
export const LEAD_SEC = 0.3;
export const GAP_SEC = 0.28;
export const TAIL_SEC = 0.4;

export const SCENE_SEC = { least: 3, most: 8 };
/** 計算より1コマか2コマ長いだけの場面で、声を作り直させない */
const SLACK_SEC = 0.1;

/** 声を入れた場面の長さが、範囲の外かどうか */
export const outsideScene = (frames: number) => {
  if (frames / FPS < SCENE_SEC.least) return "short";
  return frames / FPS > SCENE_SEC.most + SLACK_SEC ? "long" : null;
};

/** 1場面の中で、各文が鳴るコマと、場面の長さ。引数は、文ごとの声の秒 */
export const layScene = (durations: number[], fps: number) => {
  let at = Math.round(LEAD_SEC * fps);
  const spans = durations.map((sec, i) => {
    if (i > 0) at += Math.round(GAP_SEC * fps);
    const from = at;
    at += Math.ceil(sec * fps);
    return { from, to: at };
  });
  return { spans, length: at + Math.round(TAIL_SEC * fps) };
};

export const timeline = (script: Script, voice: Voice, fps: number): TimedScene[] => {
  const spoken = new Map(voice.lines.map((l) => [l.line_id, l]));
  let from = 0;
  return script.scenes.map((s) => {
    const said = s.lines.map((l) => {
      const v = spoken.get(l.line_id);
      if (!v) throw new Error(`${l.line_id} の音声が無い`);
      return { id: l.line_id, caption: l.caption, file: v.file, sec: v.duration_sec };
    });
    const { spans, length } = layScene(
      said.map((l) => l.sec),
      fps,
    );
    const lines = said.map(({ sec: _, ...l }, i) => ({ ...l, ...spans[i] }));
    const scene = {
      id: s.scene_id,
      titleLines: s.role === "title" ? (s.title_lines ?? [s.on_screen_text.headline]) : undefined,
      from,
      length,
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
