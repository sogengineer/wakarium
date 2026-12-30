/** 声の速さを測る前に使う、1秒の拍の数 */
export const BEATS_PER_SEC = 8;

const WEIGHTS = [
  [/[\p{sc=Han}]/u, 1.8],
  [/[、。？！?!]/, 3],
  [/\d/, 2],
  [/[ぁぃぅぇぉゃゅょァィゥェォャュョ「」『』・\s]/, 0],
];
/** 字数で数えると、漢字と句読点の多い文が、本物の声より1秒ほど短く出る */
export const beats = (speech) => [...(speech ?? "").normalize("NFKC")].reduce((sum, c) => sum + (WEIGHTS.find(([kind]) => kind.test(c))?.[1] ?? 1), 0);

export const paceOf = (design) => design.meta.voice?.beats_per_sec ?? BEATS_PER_SEC;
export const secondsOf = (lines, pace) => Math.round((lines.reduce((sum, l) => sum + beats(l.speech), 0) / pace + 0.28 * (lines.length - 1) + 0.7) * 10) / 10;
