/**
 * 設計図と、道具が残す記録の形。JSON を読む境目で、この型を付ける。
 * src/parts/timeline.ts の Script は、描くのに要る項目だけを持つ。描く入口は JSON を import するので、
 * 文字列は string に広がり、role や kind を union にすると型が合わない。ここも同じ理由で string にする。
 */
import type { Picture, Script, Voice } from "../src/parts/timeline.ts";

type Scene = Script["scenes"][number];
export type Line = Scene["lines"][number] & { speech: string };
/** 声を作るときの指定 */
export type SpokenVoice = { speaker: string; speed: number; engine: string };
/** chars_per_sec は、前の版の数え方 */
export type MetaVoice = SpokenVoice & { beats_per_sec?: number; chars_per_sec?: number };
export type Audience = { who: string; knows: string[]; after: string };
export type Cue = { line_id: string; change: string };
export type VisualSpec = { layout: string; keeps: string[]; elements: string[]; motion?: string; cues: Cue[] };
export type DesignScene = Omit<Scene, "lines"> & {
  lines: Line[];
  duration_sec: number;
  purpose?: string;
  point: string | number;
  link: string | null;
  message: string;
  narration: string;
  visual_spec: VisualSpec;
  fact_ids: string[];
};
export type Image = Picture & { name: string; kind: string; bytes: number; page?: string | null; author: string; public_role?: string | null };
export type Audit = {
  title_options?: { title: string; chosen?: boolean; content: string; clear: string; draw: string }[];
  questions: { question: string; answer: string; scene_ids: number[] }[];
  terms: { term: string; scene_id: number }[];
  conclusion?: { answer: string; scene_id: number };
  /** image も why も空なら、まだ画像を探していない名前 */
  names?: { name: string; image?: string | null; why?: string | null }[];
  missing_facts?: string[];
  conflicts?: string[];
};
export const unsettled = ({ names = [] }: Audit) => names.filter((n) => !n.image && !n.why?.trim()).map((n) => n.name);

export type Design = {
  meta: Script["meta"] & { total_duration_sec: number; key_points: string[]; target_sec?: number[]; audience?: Audience; voice?: MetaVoice };
  images?: Image[];
  scenes: DesignScene[];
  audit: Audit;
};

/** check-design.ts の決まりに通す前の、欠けうる設計図。写しから項目を消す viewer-copy も使う */
type Loose<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;
export type DraftLine = Loose<Line, "caption" | "speech">;
export type DraftScene = Omit<Loose<DesignScene, "role" | "purpose" | "point" | "link" | "message" | "fact_ids" | "on_screen_text">, "lines" | "visual_spec"> & { lines?: DraftLine[]; visual_spec?: Partial<VisualSpec> };
export type DraftImage = Partial<Image>;
export type Draft = {
  meta: Omit<Loose<Design["meta"], "key_points">, "audience"> & { audience?: Partial<Audience> };
  images?: DraftImage[];
  scenes: DraftScene[];
  audit?: Audit;
};

export type ManifestLine = Voice["lines"][number] & { caption: string; speech: string; kana: string | null; voice: SpokenVoice | null; sha: string };
export type Manifest = { lines: ManifestLine[] };

type Said = { words: string; at: string };
type Noted = { note: string; of: string; at: string };
export type Progress = {
  still?: { image: string | null; text: string };
  title?: Said & { image: string | null; text: string };
  images?: Said & { of: string };
  voice?: Said & { chosen: string | null };
  viewer?: Noted;
  polish?: Noted;
  readings?: Noted;
  shots?: { of: string; problems: string[] };
  frames?: Noted & { left: string[] };
};

/** out/<動画の名前>.json */
export type Made = { inputs: string; mp4: string | null; title: string; voice: SpokenVoice | null; at: string };
