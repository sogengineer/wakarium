import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { SCENE_SEC } from "../src/parts/timeline.ts";
import { paceOf, secondsOf } from "./beats.ts";
import { type Draft, type DraftImage, type DraftScene, forgotten, unsettled } from "./design.ts";
import { against, type Difference, type Order, readOrder } from "./order.ts";
import { CAPTION_CHARS, CLOSING_SCENES, CREDIT_CHARS, ELEMENTS, GENERIC_WORDS, GUESS, HEADLINE_CHARS, KEY_POINTS, LONG_NUMBER_DIGITS, LONGEST_SEC, NUMBER_ROW_SIZE, ORDERED_SCENE_AIM, PRIVATE, ROLES, SCENE_CHARS, SCENE_LINES, SUBTEXT_CHARS, TERMS, TITLE, UNLINKED_SCENES } from "./rules.ts";

/** 壊れた設計図を受けるので、欠けうる項目のある形で見る。audit の有無は、下の missing が先に見る */
type Checked = Draft & Required<Pick<Draft, "audit">> & { meta: { key_points: string[] } };
type Say = (what: string) => void;
type Known = { pace: number; facts: Set<string>; banned: string[] };

const { values: opt, positionals: designs } = parseArgs({
  allowPositionals: true,
  options: { fill: { type: "boolean", default: false }, short: { type: "boolean", default: false } },
});
if (designs.length === 0) {
  console.error(
    "使い方: node scripts/check-design.ts [--fill] [--short] <設計図>…\n  設計図と同じフォルダの facts.md（事実の表）と、あれば banned.txt（使わない言葉を1行に1つ）も読む\n  --fill   秒・合計・narration を、声の文から計算して書き込む\n  --short  見本や抜き出しなど、一部の役しか無い短い物。役ごとの場面の数と秒を見ない",
  );
  process.exit(2);
}

const POINT_NUMBERS = Array.from({ length: KEY_POINTS.max }, (_, i) => String(i + 1));
const POINTS = ["導入", ...POINT_NUMBERS, "まとめ"];
const ORDER: (string | undefined)[] = ROLES.map((r) => r.role);
/** 向きを言う「内側」などは、指す先がはっきりしている */
const WHO = /(?<![内外両片右左裏表北南東西上下])側|こちら|そちら|あちら|向こう/g;
const WHICH = /(?:これ|それ|あれ)(?!ぞれ|から|でも|まで|ら)/g;
/** 字幕には、ひらがなの読み仮名と、英字の読みを添えてよい。声の文では二重に読まれるので、どちらも許さない */
const RUBY = /[（(][ぁ-ゖー]+[)）]|(?<=[A-Za-z0-9][+#&!.*-]*)[（(][ァ-ヶー・]+[)）]/g;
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
const LINKS: (string | null | undefined)[] = ["だから", "でも", "たとえば", "すると", "次に"];
/** 前の場面との関係が、耳で分かる文の始まり。前を指す「その」「この」も、つながりとして数える */
const JOINT =
  /^(?:だから|ですから|なので|そのため|それで|そこで|すると|その|この|こう|そう|それ|これ|でも|ただ|しかし|けれど|ところが|一方|反対に|逆に|たとえば|例えば|例で|次[には]|まず|最後に|また|さらに|しかも|そして|つまり|むしろ|なにしろ|なぜなら|というのも|理由は|実は|実際|では|同じ|ほかにも|ここで|ここから|まとめ|結論)/;
const EXAMPLE = "例";
const KINDS: (string | undefined)[] = ["人物", "場所", "作品", "製品", "ロゴ", "その他"];
/** 出どころを画面に出さなくてよいと、はっきり言える条件だけ */
const FREE = /^(?:CC0|Public Domain|パブリックドメイン|自作)(?=$|[\s（(])/i;
const beside = (design: string, name: string) => {
  const path = join(dirname(design), name);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
};
const len = (s?: string | null) => [...(s ?? "")].length;
/** 注文があるときだけの照らし。環境変数 WAKARIUM_ORDER が無ければ null */
const order: Order | null = readOrder();
const round = (n: number) => Math.round(n * 10) / 10;

const fill = (path: string, d: Checked) => {
  /** 声と速さは、job.ts start が台本の前に測る。注文があるときは、それで秒を数える */
  const measured = order && beside(path, "voice.json");
  if (measured) d.meta.voice = JSON.parse(measured);
  for (const s of d.scenes) {
    /** lines の無い場面は、ここで落ちる */
    // biome-ignore lint/style/noNonNullAssertion: 落ち方を変えない
    const lines = s.lines!;
    s.narration = lines.map((l) => l.caption).join("");
    s.duration_sec = secondsOf(lines, paceOf(d));
  }
  d.meta.total_duration_sec = round(d.scenes.reduce((sum, s) => sum + s.duration_sec, 0));
  writeFileSync(path, `${JSON.stringify(d, null, 2)}\n`);
};

const checkTitle = (say: Say, d: Checked) => {
  const { title } = d.meta;
  const s = d.scenes[0];
  const rows = s.title_lines ?? [];
  const options = d.audit.title_options ?? [];
  const chosen = options.filter((o) => o.chosen === true);
  if (len(title) < TITLE.min || len(title) > TITLE.max) say(`題が${len(title)}字（${TITLE.min}〜${TITLE.max}字）「${title}」`);
  if (rows.length !== TITLE.lines) say(`題が${rows.length}行（${TITLE.lines}行）`);
  for (const r of rows) if (len(r) > TITLE.line) say(`題の1行が${len(r)}字（${TITLE.line}字まで）「${r}」`);
  if (rows.join("") !== title) say("title_lines の連結が meta.title と違う");
  if (s.on_screen_text?.headline !== title) say("題の場面の見出しが meta.title と違う");
  if (s.narration !== title) say("題の場面の声が meta.title と違う");
  if (!s.on_screen_text?.subtext) say("題の添え書き（subtext）が無い");
  /** 題が注文されていれば、選ぶ物が無いので案は求めない */
  if (order?.title) return;
  if (options.length < TITLE.options) say(`題の案が${options.length}つ（${TITLE.options}つ以上）`);
  if (chosen.length !== 1 || chosen[0].title !== title) say("選んだ題の案が meta.title と違う");
};

const checkOrder = (say: Say, scenes: DraftScene[]) => {
  for (const {
    role,
    name,
    scenes: [least, most],
    sec: [short, long],
  } of ROLES) {
    const mine = scenes.filter((s) => s.role === role);
    const sec = round(mine.reduce((sum, s) => sum + s.duration_sec, 0));
    if (mine.length < least || mine.length > most) say(`${name}が${mine.length}場面（${least}〜${most}場面）`);
    else if (sec < short || sec > long) say(`${name}が合わせて${sec}秒（${short}〜${long}秒）`);
  }
  if (scenes.slice(-CLOSING_SCENES).some((s) => s.role !== "summary")) say(`最後の${CLOSING_SCENES}場面が summary でない`);
};

/** link は設計図の中だけの印で、見る人には聞こえない。声の頭の言葉を照らす */
const checkJoints = (say: Say, scenes: DraftScene[]) => {
  const first = scenes.findIndex((s) => s.role === "overview");
  let bare: number[] = [];
  const close = () => {
    if (bare.length > UNLINKED_SCENES) say(`場面${bare[0]}〜${bare.at(-1)} の声に、つなぎの言葉が無い（続けて${UNLINKED_SCENES}場面まで）。link の関係を、文の頭で言う`);
    bare = [];
  };
  for (const s of first < 0 ? [] : scenes.slice(first + 1)) {
    if ((s.lines ?? []).some((l) => JOINT.test(l.caption ?? ""))) close();
    else bare.push(s.scene_id);
  }
  close();
};

const checkConclusion = (say: Say, { scenes, audit: { conclusion } }: Checked) => {
  if (!conclusion?.answer) return say("audit.conclusion（題の問いへの答えと、それを言う場面）が無い");
  const early = scenes.filter((s) => s.role === "about" || s.role === "overview");
  const last = early.findIndex((s) => s.role === "overview");
  if (!early.slice(0, last + 1).some((s) => s.scene_id === conclusion.scene_id)) say(`結論を言うのが場面${conclusion.scene_id}。about か、overview の最初の場面で言う`);
};

const checkHeading = (say: Say, isTitle: boolean, headline: string, subtext: string | null) => {
  if (!isTitle && (len(headline) < 1 || len(headline) > HEADLINE_CHARS)) say(`見出し${len(headline)}字（${HEADLINE_CHARS}字まで）「${headline}」`);
  if (len(subtext) > SUBTEXT_CHARS) say(`補足${len(subtext)}字（${SUBTEXT_CHARS}字まで）「${subtext}」`);
};

const checkSpoken = (say: Say, id: string, text: string) => {
  for (const { name, found, fix } of SPOKEN) if (found.test(text)) say(`${id} の声に${name}がある。${fix}「${text}」`);
};

/** 読みの文では規格名の英字もかなになり、番号と量を見分けられないので、字幕だけを見る */
const checkNumbers = (say: Say, id: string, text: string) => {
  const plain = text.normalize("NFKC").replace(NAMED_NUMBER, "番号");
  const long = [...plain.matchAll(/\d[\d,.]*/g)].filter((m) => m[0].replace(/\D/g, "").length >= LONG_NUMBER_DIGITS && (THOUSANDS.test(m[0]) || /^(?![号番])[\p{sc=Han}ァ-ヶ%]/u.test(plain.slice(m.index + m[0].length))));
  if (long.length) say(`${id} の声に桁の多い数がある。「約1万」のように丸め、細かい値は画面に出す「${long.join("・")}」`);
  else if (NUMBER_ROW.test(plain)) say(`${id} の声に数が並んでいる。違いを1つ言い、数は画面に出す「${text}」`);
};

const checkLines = (say: Say, s: DraftScene, ids: Set<string>) => {
  const lines = s.lines ?? [];
  const cues = s.visual_spec?.cues ?? [];
  if (lines.length < SCENE_LINES.min || lines.length > SCENE_LINES.max) say(`文が${lines.length}つ（${SCENE_LINES.min}〜${SCENE_LINES.max}つ）`);
  for (const [k, l] of lines.entries()) {
    const want = `s${String(s.scene_id).padStart(2, "0")}-${k + 1}`;
    if (l.line_id !== want || ids.has(l.line_id)) say(`line_id ${l.line_id}（${want} のはず）`);
    ids.add(l.line_id);
    if (len(l.caption) > CAPTION_CHARS) say(`字幕${len(l.caption)}字（${CAPTION_CHARS}字まで）`);
    if (!l.speech) say(`${l.line_id} の speech が無い`);
    for (const text of new Set([(l.caption ?? "").replace(RUBY, ""), l.speech ?? ""])) checkSpoken(say, l.line_id, text);
    checkNumbers(say, l.line_id, l.caption ?? "");
    if (/[A-Za-z]/.test(l.speech ?? "")) say(`読みに英字が残る「${l.speech}」`);
    if (!cues.some((c) => c.line_id === l.line_id)) say(`${l.line_id} の cues が無い`);
  }
  for (const c of cues) if (!lines.some((l) => l.line_id === c.line_id)) say(`cues の ${c.line_id} が文に無い`);
};

const checkScene = (say: Say, s: DraftScene, before: DraftScene | undefined, ids: Set<string>, { pace, facts, banned }: Known) => {
  const isTitle = s.role === ORDER[0];
  const text = (s.lines ?? []).map((l) => l.caption).join("");
  const { headline = "", subtext = null } = s.on_screen_text ?? {};
  const elements = s.visual_spec?.elements ?? [];

  if (s.scene_id !== (before?.scene_id ?? 0) + 1) say("scene_id が続いていない");
  if (text !== s.narration) say("narration と字幕の連結が違う");
  checkLines(say, s, ids);
  if (len(text) < SCENE_CHARS.min || len(text) > SCENE_CHARS.max) say(`声が${len(text)}字（${SCENE_CHARS.min}〜${SCENE_CHARS.max}字）`);
  checkHeading(say, isTitle, headline, subtext);
  if (elements.length > ELEMENTS) say(`部品が${elements.length}つ（${ELEMENTS}つまで）`);

  const want = secondsOf(s.lines ?? [], pace);
  if (!(Math.abs(want - s.duration_sec) <= 0.11)) say(`秒が ${s.duration_sec}（式では ${want}）`);
  if (s.duration_sec < SCENE_SEC.least || s.duration_sec > SCENE_SEC.most) say(`${s.duration_sec}秒（${SCENE_SEC.least}〜${SCENE_SEC.most}秒）`);

  const place = ORDER.indexOf(s.role);
  const previous = ORDER.indexOf(before?.role);
  if (place < 0) say(`role「${s.role}」`);
  if (place >= 0 && place < previous) say(`順番が戻った（${before?.role} の後に ${s.role}）`);
  if (!POINTS.includes(String(s.point))) say(`point「${s.point}」`);
  const opens = place >= 0 && place <= 2 && (place < 2 || previous !== 2);
  if (!LINKS.includes(s.link) && !(opens && s.link === null)) say(`link「${s.link}」`);
  if (before?.link === "次に" && s.link === "次に") say("「次に」が続いている");

  for (const [w] of [text, headline, subtext].join(" ").matchAll(WHO)) say(`だれ・どれのことか分からない「${w}」。名前で言う`);
  if (!s.message) say("message が無い");
  for (const f of s.fact_ids ?? []) if (f !== EXAMPLE && !facts.has(f)) say(`事実の番号 ${f} が表に無い`);
  if (place <= 2 && (s.fact_ids ?? []).includes(EXAMPLE)) say("具体例が、概要より前か途中に出ている");
  const shown = [text, headline, subtext, ...elements].join(" ");
  for (const w of banned) if (shown.includes(w)) say(`使わない言葉「${w}」`);
};

const checkImage = (say: Say, p: DraftImage, ids: Set<number>) => {
  const own = FREE.test(p.license ?? "") && p.license?.startsWith("自作");
  for (const key of ["id", "name", "shows", "file", "author", "license"] as const) if (typeof p[key] !== "string" || !p[key]?.trim()) say(`${key} が無い`);
  if (!KINDS.includes(p.kind)) say(`kind「${p.kind}」（${KINDS.join("・")}）`);
  if (p.kind === "人物" && !p.public_role) say("人物なのに public_role（どういう公の人か）が無い。私人の画像は使わない");
  if (!/^images\/[\w-]+\/[\w-]+\.(?:png|jpe?g|webp)$/.test(p.file ?? "")) say(`file「${p.file}」（images/<動画の名前>/<英数字>.png・jpg・webp）`);
  if (!(Number.isInteger(p.bytes) && (p.bytes ?? 0) > 0)) say("bytes（ファイルの大きさ）が無い");
  if (!own && !/^https?:\/\/\S+$/.test(p.page ?? "")) say("page（出どころのページ）が無い");
  if (/不明|未確認|unknown/i.test(p.license ?? "")) say(`条件が分からない画像は使わない「${p.license}」`);
  if (!p.credit && !FREE.test(p.license ?? "")) say("credit（画面に出す出どころ）が無い");
  if (p.credit && !p.credit.includes(String(p.author))) say(`credit に作者「${p.author}」が無い`);
  if (p.credit && /^CC/.test(p.license ?? "") && !p.credit.includes(String(p.license))) say(`credit にライセンス「${p.license}」が無い`);
  if (!p.scene_ids?.length || p.scene_ids.some((id) => !ids.has(id))) say("scene_ids に、使う場面が無い");
};

const checkImages = (say: Say, { images = [], scenes }: Checked) => {
  const ids = new Set(scenes.map((s) => s.scene_id));
  for (const p of images) checkImage((what) => say(`「${p.id}」: ${what}`), p, ids);
  for (const key of ["id", "file"] as const) if (new Set(images.map((p) => p[key])).size !== images.length) say(`${key} が同じ画像がある`);
  for (const id of ids) {
    const line = images
      .filter((p) => p.credit && p.scene_ids?.includes(id))
      .map((p) => p.credit)
      .join("　");
    if (len(line) > CREDIT_CHARS) say(`場面${id} の出どころが合わせて${len(line)}字（${CREDIT_CHARS}字まで）`);
  }
};

const LATIN_NAME = /[A-Za-z][A-Za-z0-9]*(?:[.-][A-Za-z0-9]+)*/g;
const latinNames = (text: string) => (text.match(LATIN_NAME) ?? []).filter((w) => w.length > 1 && /[A-Z]/.test(w) && !GENERIC_WORDS.includes(w));

/** 仮名と漢字の名前は、機械では見分けられない。書き出すのは、設計する人の役目 */
const checkNames = (say: Say, { audit, images = [], scenes }: Checked) => {
  if (!Array.isArray(audit.names)) return say("audit.names（人・製品・場所などの名前の一覧）が無い。1つも無ければ空の並びにする");
  const listed = new Set(audit.names.flatMap((n) => latinNames(n.name)));
  const spoken = scenes.flatMap((s) => latinNames([s.narration, s.on_screen_text?.headline, s.on_screen_text?.subtext].join(" ")));
  for (const w of new Set(spoken)) if (!listed.has(w)) say(`「${w}」が audit.names に無い。画像（製品なら公式のロゴ）を探すか、使わない理由を書く`);
  for (const n of audit.names) if (n.image && !images.some((p) => p.id === n.image)) say(`「${n.name}」の画像「${n.image}」が images に無い`);
};

const checkAudience = (say: Say, { meta: { audience }, audit }: Checked) => {
  if (!audience) return;
  if (!audience.who || !Array.isArray(audience.knows) || !audience.after) say("meta.audience に who・knows（言葉の並び）・after のどれかが無い");
  const known = (Array.isArray(audience.knows) ? audience.knows : []).map((k) => k.replace(/[（(].*$/, "").trim());
  for (const t of audit.terms) if (known.includes(t.term)) say(`「${t.term}」は、見る人がもう知っている。説明を削り、audit.terms から外す`);
};

const checkWhole = (say: Say, d: Checked) => {
  const { scenes, meta, audit } = d;
  const has = (point: string) => scenes.some((s) => String(s.point) === point);
  const total = scenes.reduce((sum, s) => sum + s.duration_sec, 0);
  const ids = new Set(scenes.map((s) => s.scene_id));

  if (!(Math.abs(total - meta.total_duration_sec) <= 0.2)) say(`合計が ${meta.total_duration_sec}（足すと ${round(total)}）`);
  if (!opt.short) {
    const [least, most] = meta.target_sec ?? [];
    if (!(least > 0 && most >= least)) say("meta.target_sec（頼まれた長さの [下, 上] の秒）が無い");
    else if (total < least * (1 - GUESS) || total > most * (1 + GUESS)) say(`${round(total)}秒（頼まれた長さは ${least}〜${most}秒）`);
  }
  if (total > LONGEST_SEC) say(`${round(total)}秒（${LONGEST_SEC}秒まで）`);
  if (meta.key_points.length < KEY_POINTS.min || meta.key_points.length > KEY_POINTS.max) say(`要点が${meta.key_points.length}つ（${KEY_POINTS.min}〜${KEY_POINTS.max}つ）`);
  for (const p of POINT_NUMBERS) if (has(p) !== Number(p) <= meta.key_points.length) say(`要点${p} と、その場面の有る無しが合わない`);
  if (audit.terms.length > TERMS) say(`新しい言葉が${audit.terms.length}つ（${TERMS}つまで）`);
  for (const t of audit.terms) if (!opt.short && t.scene_id > scenes.length - CLOSING_SCENES) say(`新しい言葉「${t.term}」が、最後の${CLOSING_SCENES}場面に出る`);
  if (audit.questions.length < 1) say("audit.questions が空");
  for (const q of audit.questions) if (!q.scene_ids?.length || q.scene_ids.some((id) => !ids.has(id))) say(`問い「${q.question}」に答える場面が無い`);
};

let bad = 0;
for (const path of designs) {
  const d: Checked = JSON.parse(readFileSync(path, "utf8"));
  const missing = ["meta.title", "meta.key_points", "scenes.0", "audit.terms", "audit.questions"].filter((k) => k.split(".").reduce<unknown>((v, key) => (v === null || v === undefined ? undefined : Reflect.get(Object(v), key)), d) === undefined);
  const table = beside(path, "facts.md");
  if (table === null) missing.push("同じフォルダの facts.md");
  const out = missing.map((k) => `${k} が無い`);
  if (missing.length === 0) {
    if (opt.fill) fill(path, d);
    const known = {
      pace: paceOf(d),
      facts: new Set([...(table ?? "").matchAll(/^\|\s*([A-Z]\d+)\s*\|/gm)].map((m) => m[1])),
      banned: (beside(path, "banned.txt") ?? "")
        .split("\n")
        .map((w) => w.trim())
        .filter(Boolean),
    };
    const ids = new Set<string>();
    for (const [i, s] of d.scenes.entries()) checkScene((what) => out.push(`場面${s.scene_id}: ${what}`), s, d.scenes[i - 1], ids, known);
    checkTitle((what) => out.push(`題: ${what}`), d);
    if (!opt.short) {
      checkOrder((what) => out.push(`順番: ${what}`), d.scenes);
      checkJoints((what) => out.push(`つながり: ${what}`), d.scenes);
      checkConclusion((what) => out.push(`結論: ${what}`), d);
    }
    checkWhole((what) => out.push(`全体: ${what}`), d);
    checkImages((what) => out.push(`画像${what}`), d);
    checkNames((what) => out.push(`名前: ${what}`), d);
    checkAudience((what) => out.push(`見る人: ${what}`), d);
    const differences: Difference[] = JSON.parse(beside(path, "differences.json") ?? "[]");
    if (order && !opt.short) for (const what of against(d, order, differences)) out.push(`注文: ${what}`);
  }
  console.log(`== ${path}: ${d.scenes?.length ?? 0}場面 外れ${out.length}件`);
  for (const l of out) console.log(`  ${l}`);
  for (const p of d.images ?? []) for (const [w] of (p.license ?? "").matchAll(/\b(?:NC|ND|SA)\b/g)) console.log(`  知らせ（外れに数えない） 画像「${p.id}」の条件に ${w} がある。この動画の使い方に合うか確かめ、合わなければ使わない`);
  for (const p of (d.images ?? []).filter((p) => PRIVATE.test(p.license ?? ""))) console.log(`  知らせ（外れに数えない） 画像「${p.id}」は、公開の許可が無い。自分用や内部向けなら、このままでよい。公開するなら替える`);
  if (d.audit) for (const name of unsettled(d.audit)) console.log(`  知らせ（外れに数えない） 「${name}」は、画像も、使わない理由も、まだ書いていない。手順6で探す`);
  for (const gap of d.scenes ? forgotten(d) : []) console.log(`  知らせ（外れに数えない） ${gap}は、画像があるのに名前だけで出る。scene_ids に足すか、audit.names の skip に理由を書くまで、絵の前に止まる`);
  for (const s of order ? (d.scenes ?? []) : []) if (s.duration_sec > ORDERED_SCENE_AIM) console.log(`  知らせ（外れに数えない） 場面${s.scene_id}: ${s.duration_sec}秒。声の長さは測るたびに揺れるので、${ORDERED_SCENE_AIM}秒までを目安にする`);
  if (d.meta && !d.meta.audience) console.log("  知らせ（外れに数えない） meta.audience（見る人）が無い。もう知っている言葉の説明を見つけられない");
  for (const s of d.scenes ?? []) for (const l of s.lines ?? []) for (const [w] of (l.caption ?? "").matchAll(WHICH)) console.log(`  知らせ（外れに数えない） ${l.line_id}: 「${w}」が、その時に画面で強調している物を指すか確かめる「${l.caption}」`);
  bad += out.length;
}
process.exit(bad ? 1 : 0);
