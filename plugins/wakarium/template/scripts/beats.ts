import { GAP_SEC, LEAD_SEC, TAIL_SEC } from "../src/parts/timeline.ts";

/** 声の速さを測る前に使う、1秒の拍の数 */
export const BEATS_PER_SEC = 8;

const WEIGHTS: [RegExp, number][] = [
  [/[\p{sc=Han}]/u, 1.8],
  [/[、。？！?!]/, 3],
  [/\d/, 2],
  [/[ぁぃぅぇぉゃゅょァィゥェォャュョ「」『』・\s]/, 0],
];
/** 字数で数えると、漢字と句読点の多い文が、本物の声より1秒ほど短く出る */
export const beats = (speech?: string) => [...(speech ?? "").normalize("NFKC")].reduce((sum, c) => sum + (WEIGHTS.find(([kind]) => kind.test(c))?.[1] ?? 1), 0);

export const paceOf = ({ meta: { voice } }: { meta: { voice?: { beats_per_sec?: number; chars_per_sec?: number } } }) => {
  /** 黙ってふだんの速さで数えると、ゆっくりの声でちょうどよい場面を、短すぎると言ってしまう */
  if (voice?.chars_per_sec && !voice.beats_per_sec) {
    console.error("止めた: 声の速さが、前の版の数え方（chars_per_sec）で測ってある\n次: voice.ts pace --design <設計図> --picked <選ばれた WAV> で測り直す。WAV が無ければ、先に voice.ts try で同じ声を作る");
    process.exit(2);
  }
  return voice?.beats_per_sec ?? BEATS_PER_SEC;
};
export const secondsOf = (lines: { speech?: string }[], pace: number) => Math.round((lines.reduce((sum, l) => sum + beats(l.speech), 0) / pace + GAP_SEC * (lines.length - 1) + (LEAD_SEC + TAIL_SEC)) * 10) / 10;
