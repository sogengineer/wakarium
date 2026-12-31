/**
 * check-design.ts が照らす決まりの数。ここを変えたら、design-format.md の表と design-prompt.md・polish-prompt.md を合わせる（pnpm test が見つける）。
 * 声を作った後の場面の長さは、src/parts/timeline.ts が持つ。
 */
export const ROLES = [
  { role: "title", name: "タイトルの1枚", scenes: [1, 1], sec: [3, 5] },
  { role: "about", name: "何の動画か", scenes: [1, 2], sec: [3, 10] },
  { role: "overview", name: "概要", scenes: [3, 6], sec: [20, 40] },
  { role: "example", name: "具体例", scenes: [1, Infinity], sec: [0, Infinity] },
  { role: "summary", name: "まとめ", scenes: [2, 3], sec: [10, 20] },
];
/** 最後のこの数の場面は summary で、新しい言葉を出さない */
export const CLOSING_SCENES = 2;
export const TITLE = { min: 14, max: 24, line: 14, lines: 2, options: 5 };
export const SCENE_CHARS = { min: 14, max: 42 };
export const SCENE_LINES = { min: 1, max: 2 };
export const CAPTION_CHARS = 38;
export const HEADLINE_CHARS = 15;
export const SUBTEXT_CHARS = 25;
export const ELEMENTS = 6;
export const KEY_POINTS = { min: 1, max: 3 };
export const TERMS = 6;
/** 声の頭につなぎの言葉が無い場面は、この数まで続けてよい。それより続くと、耳には話が飛んで聞こえる */
export const UNLINKED_SCENES = 2;
export const LONGEST_SEC = 220;
/** 文からの見積もりは、本物の声と数％ずれる。声を作った後の長さは、gate.ts が余りなしで見る */
export const GUESS = 0.05;
/** 注文で作るときの台本の目安。声の長さは測るたびに少し揺れるので、上限（SCENE_SEC）より手前を狙う */
export const ORDERED_SCENE_AIM = 7.5;
/** 画面の下の隅に、1行で入る長さ */
export const CREDIT_CHARS = 60;
/** 公開の許可が無い画像。自分用か、身内・内部向けの動画で使い、公開するなら替える */
export const PRIVATE = /^非公開に限る/;
/** 物や人の名前ではない、どの動画にも出る英字。ここに無い英字の名前は、audit.names に書かせる */
export const GENERIC_WORDS = ["AI", "API", "CLI", "CPU", "CSS", "GPU", "HTML", "HTTP", "HTTPS", "ID", "IT", "JSON", "OS", "PC", "PR", "SQL", "UI", "URL", "Web"];
/** この桁から上の量は、声に出さない */
export const LONG_NUMBER_DIGITS = 5;
/** この桁以上（か小数）の数が、この数だけ並ぶと、耳で追えない */
export const NUMBER_ROW_SIZE = { digits: 2, count: 3 };
