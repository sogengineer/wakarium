/**
 * 設計図と、道具が残す記録の形。JSON を読む境目で、この型を付ける。
 * src/parts/timeline.ts の Script は、描くのに要る項目だけを持つ。描く入口は JSON を import するので、
 * 文字列は string に広がり、role や kind を union にすると型が合わない。ここも同じ理由で string にする。
 */
import type { Picture, Script, Voice } from "../src/parts/timeline.ts";

type Scene = Script["scenes"][number];
export type Line = Scene["lines"][number] & { speech: string };
/** 声を作る指定。engine_uuid を必須にすると、前の版の記録・識別子の無いエンジン・注文の声が合わない */
export type SpokenVoice = { speaker: string; speed: number; engine: string; engine_uuid?: string };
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
  /** image も why も空なら、まだ画像を探していない名前。skip は、名前が出るのに画像を使わない場面と理由 */
  names?: { name: string; image?: string | null; why?: string | null; skip?: { scene_ids: number[]; why: string }[] }[];
  /** 注文があるときだけ。注文の「必ず入れること」（id）を、どの場面で言うか */
  include?: { id: string; scene_ids: number[] }[];
  missing_facts?: string[];
  conflicts?: string[];
};
export const unsettled = ({ names = [] }: Audit) => names.filter((n) => !n.image && !n.why?.trim()).map((n) => n.name);

/** 「Go」が「Google」に当たらないように、英数字で始まるか終わる名前は、英数字の続きを別の語と見る */
export const mentions = (text: string, name: string) => {
  const [before, after] = [/^[A-Za-z0-9]/.test(name) ? "(?<![A-Za-z0-9])" : "", /[A-Za-z0-9]$/.test(name) ? "(?![A-Za-z0-9])" : ""];
  return new RegExp(before + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + after).test(text);
};
const bare = (name?: string) => (name ?? "").replace(/[（(].*$/, "").trim();
type Plan = { scenes: DraftScene[]; images?: DraftImage[]; audit?: Audit };
const namesOf = ({ audit }: Plan, image: DraftImage) => [image.name, ...(audit?.names ?? []).filter((n) => n.image && n.image === image.id).map((n) => n.name)].map(bare).filter(Boolean);
/** 名前（括弧の前）が声か画面に出るのに、画像を使わない場面。同じ名前の別の画像を使う場面は除く。why が空なら、使い忘れかもしれない */
export const unpictured = (d: Plan, image: DraftImage) => {
  if (!image.scene_ids) return [];
  const listed = d.audit?.names ?? [];
  const shown = (name: string, id: number) => [image, ...(d.images ?? [])].some((p) => p.scene_ids?.includes(id) && namesOf(d, p).includes(name));
  /** 理由は、その名前の物だけを使う。画像だけに付いた名前なら、その画像を使う名前の物 */
  const reason = (name: string, id: number) => {
    const own = listed.filter((n) => bare(n.name) === name);
    const skips = (own.length ? own : listed.filter((n) => n.image === image.id)).flatMap((n) => n.skip ?? []);
    return skips.find((k) => k.scene_ids?.includes(id) && k.why?.trim())?.why.trim() ?? "";
  };
  return d.scenes.flatMap((s) => {
    const text = [s.narration, s.on_screen_text?.headline, s.on_screen_text?.subtext, ...(s.visual_spec?.elements ?? [])].join(" ");
    if (image.scene_ids?.includes(s.scene_id)) return [];
    const whys = [...new Set(namesOf(d, image))].filter((n) => mentions(text, n) && !shown(n, s.scene_id)).map((n) => reason(n, s.scene_id));
    return whys.length ? [{ scene_id: s.scene_id, why: whys.every(Boolean) ? [...new Set(whys)].join("、") : "" }] : [];
  });
};
/** 画像も理由も無いまま、名前が出る場面 */
export const forgotten = (d: Plan) =>
  (d.images ?? []).flatMap((p) => {
    const open = unpictured(d, p).filter((s) => !s.why);
    return open.length ? [`「${p.name}」（場面${open.map((s) => s.scene_id).join("・")}）`] : [];
  });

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

/** order は、注文で認めたときの、注文の中身の印。人がその場で答えたときは無い */
type Said = { words: string; at: string; order?: string };
type Noted = { note: string; of: string; at: string; order?: string };
export type Progress = {
  still?: { image: string | null; text: string; order?: string };
  title?: Said & { image: string | null; text: string };
  images?: Said & { of: string };
  /** name と license は、注文で認めたときに、エンジンの一覧から取った物 */
  voice?: Said & { chosen: string | null; name?: string; license?: string | null };
  /** 注文の作業を始めた記録（job.ts start） */
  /** sha は、始めの手順が終わった印。直しは、写す前に pointed と、作り直さない声の番号 locked を残す */
  job?: { order?: string | null; at?: string; sha?: string; pointed?: number[]; locked?: string[] };
  viewer?: Noted;
  polish?: Noted;
  readings?: Noted;
  shots?: { of: string; problems: string[]; order?: string };
  /** 直しの書き出しで、絵が元と違った指していない場面と、絵も声も元と同じ指した場面。of の中身のままなら、書き出し直さずに止める */
  pictures?: { of: string; changed: number[]; still: number[]; order?: string };
  frames?: Noted & { left: string[] };
};

/** out/<動画の名前>.json。one_page は、注文の動画を1ページで順に描いた印 */
export type Made = { inputs: string; parts?: string; mp4: string | null; title: string; voice: SpokenVoice | null; at: string; order?: string | null; notes?: string | null; one_page?: boolean };
