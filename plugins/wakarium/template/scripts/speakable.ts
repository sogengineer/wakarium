/** 耳で聞く文の形の決まり。台本の検査（check-design.ts）と、注文の題の検査（order.ts）が同じ物を読む */
import { LONG_NUMBER_DIGITS, NUMBER_ROW_SIZE } from "./rules.ts";

/** 向きを言う「内側」などは、指す先がはっきりしている */
const WHO = /(?<![内外両片右左裏表北南東西上下])側|こちら|そちら|あちら|向こう/g;
export const WHICH = /(?:これ|それ|あれ)(?!ぞれ|から|でも|まで|ら)/g;
/** 字幕には、ひらがなの読み仮名と、英字の読みを添えてよい。声の文では二重に読まれるので、どちらも許さない */
export const RUBY = /[（(][ぁ-ゖー]+[)）]|(?<=[A-Za-z0-9][+#&!.*-]*)[（(][ァ-ヶー・]+[)）]/g;
/** 耳で聞く文に、確かに要らない形だけ。「・」や数字は、文の中なら名前や年に使う */
const SPOKEN = [
  { name: "括弧書き", found: /[（([［【〔]/, fix: "独立した短い文にするか、画面に出す" },
  { name: "箇条書きの記号", found: /^\s*(?:[・●■◆▪•※＊*①-⑳]|[-－–]\s|[\d０-９]+[.)．）](?![\d０-９]))/m, fix: "文にする" },
  { name: "コードの断片", found: /`|=>|[=!<>]=|&&|\|\||[{}]|::|(?<![\w-])--[a-z]|[A-Za-z0-9]_[A-Za-z0-9]/, fix: "役目を言い、コードは画面に出す" },
];
/** 日付と、英字や「第」に続く番号（規格・型番）は、量でないので丸められない */
const NAMED_NUMBER = /\d{4}([/.])\d{1,2}\1\d{1,2}(?!\d)|(?:[A-Za-z][\s-]?|第)\d[\d.,:-]*/g;
const THOUSANDS = /^\d{1,3}(?:,\d{3})+/;
/** 2桁以上か小数の数が、単位を付けて3つ以上並ぶ形。月や年代、章の並びは、聞いて分かる */
const NUMBER_ROW = new RegExp(String.raw`(?:(?:\d{${NUMBER_ROW_SIZE.digits},}(?:\.\d+)?|\d\.\d+)(?![年月日時代章節条巻号番])[^\d\s、・,./]{1,4}[、・]\s*[^\d、・,./]{0,6}){${NUMBER_ROW_SIZE.count - 1},}(?:\d{${NUMBER_ROW_SIZE.digits},}|\d\.\d)`);
export const spokenFaults = (text: string) => SPOKEN.filter(({ found }) => found.test(text)).map(({ name, fix }) => `声に${name}がある。${fix}「${text}」`);

export const numberFault = (text: string) => {
  const plain = text.normalize("NFKC").replace(NAMED_NUMBER, "番号");
  const long = [...plain.matchAll(/\d[\d,.]*/g)].filter((m) => m[0].replace(/\D/g, "").length >= LONG_NUMBER_DIGITS && (THOUSANDS.test(m[0]) || /^(?![号番])[\p{sc=Han}ァ-ヶ%]/u.test(plain.slice(m.index + m[0].length))));
  if (long.length) return `声に桁の多い数がある。「約1万」のように丸め、細かい値は画面に出す「${long.join("・")}」`;
  return NUMBER_ROW.test(plain) ? `声に数が並んでいる。違いを1つ言い、数は画面に出す「${text}」` : null;
};

export const unclear = (text: string) => [...text.matchAll(WHO)].map(([w]) => `だれ・どれのことか分からない「${w}」。名前で言う`);

/** 題は声でも字幕でもそのまま使うので、台本を書く前に落ちると分かる */
export const titleFaults = (title: string) => [...spokenFaults(title.replace(RUBY, "")), ...[numberFault(title) ?? []].flat(), ...unclear(title)];
