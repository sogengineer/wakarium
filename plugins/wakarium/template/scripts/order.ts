/**
 * ほかのプログラムが、人の代わりに渡す注文。形の検査と、作った物が注文に沿うかの照らしを持つ。
 * 頼む側は、エージェントを起こす前に node order.ts check <order.json> を流せる。
 */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { secondsOf } from "./beats.ts";
import { type Draft, mentions } from "./design.ts";
import { type EngineDown, engineAt, type ListedVoice } from "./engine.ts";
import { isMain, root, stop } from "./film.ts";
import { ROLES, TITLE } from "./rules.ts";
import { titleFaults } from "./speakable.ts";

/** null は「おまかせ」（avoid と note だけは「無し」） */
export type Order = {
  version: 1;
  order_id: string;
  kind: "new";
  material_dir: string;
  audience: { who: string | null; knows: string[] | null };
  message: string | null;
  include: { id: string; text: string }[] | null;
  avoid: string[] | null;
  title: string | null;
  voice: { speaker: string; name: string } | null;
  speed: number | null;
  example: string | null;
  note: string | null;
  max_bytes: number;
};
export type Decision = { field: string; value: string; why: string };
export type Difference = { field: string; ref: string | number | null; asked: string; did: string; why: string };
export type Fault = { field: string; message: string };

export const DEFAULT_SPEED = 1;
/** 頼む側が同じ数を持たずに済むように、check の返りにも載せる */
export const LIMITS = { who: 40, knows: 10, message: 60, include: 3, avoid: 10, title: { min: TITLE.min, max: TITLE.max, line: TITLE.line, lines: TITLE.lines }, example: 100, note: 300, speeds: [0.9, 1, 1.1] };
export const MATERIAL = ["pr.json", "body.md", "diff.patch"];
const FIELDS = ["version", "order_id", "kind", "material_dir", "audience", "message", "include", "avoid", "title", "voice", "speed", "example", "note", "max_bytes"];
const NEVER_NULL = ["version", "order_id", "kind", "material_dir", "audience", "max_bytes"];

const len = (s: string) => [...s].length;
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 2行に分けられる位置があるか。英数字の語の途中と、行の頭や末に置けない記号の前後では切らない */
export const splittable = (title: string) => {
  const chars = [...title];
  return chars.some((c, i) => {
    const before = chars[i - 1];
    if (i === 0 || i > TITLE.line || chars.length - i > TITLE.line) return false;
    return !(/[A-Za-z0-9]/.test(before) && /[A-Za-z0-9]/.test(c)) && !/[、。，．,.？！?!」』）)ぁぃぅぇぉっゃゅょァィゥェォッャュョー・]/.test(c) && !/[「『（(]/.test(before);
  });
};

const plain = (s: string) => s.normalize("NFKC").toLowerCase();
/** 「触れないこと」の言葉が、文に出ているか。英字の大小と全角半角は区別しない */
export const avoided = (text: string, avoid: string[]) => avoid.filter((w) => mentions(plain(text), plain(w)));

/** 欄の書き忘れを「おまかせ」と読まない */
export const faults = (given: unknown): Fault[] => {
  if (!isRecord(given)) return [{ field: "", message: "注文が JSON のオブジェクトでない" }];
  const out: Fault[] = [];
  const say = (field: string, message: string) => out.push({ field, message });
  const only = (at: string, value: Record<string, unknown>, keys: string[]) => {
    for (const k of keys) if (value[k] === undefined) say(`${at}${k}`, `${at}${k} が無い`);
    for (const k of Object.keys(value)) if (!keys.includes(k)) say(`${at}${k}`, `知らない欄 ${at}${k}`);
  };
  const text = (field: string, v: unknown, max?: number) => {
    if (!isText(v)) say(field, `${field} が、空でない文字列でない`);
    else if (max && len(v) > max) say(field, `${field} が${len(v)}字（${max}字まで）`);
  };
  const several = (field: string, v: unknown, max: number): v is unknown[] => {
    if (!Array.isArray(v)) {
      say(field, `${field} が並びでない`);
      return false;
    }
    if (v.length > max) say(field, `${field} が${v.length}個（${max}個まで）`);
    return true;
  };
  const words = (field: string, v: unknown, max: number) => {
    if (several(field, v, max) && v.some((w) => !isText(w) || /[\r\n]/.test(w))) say(field, `${field} に、空か文字列でないか、改行を含む物がある`);
  };
  const filled = (field: string) => given[field] !== undefined && given[field] !== null;

  only("", given, FIELDS);
  for (const f of NEVER_NULL) if (given[f] === null) say(f, `${f} は null にできない`);
  if (given.version !== 1) say("version", "version が 1 でない");
  if (given.kind !== "new") say("kind", 'kind が "new" でない');
  if (!Number.isInteger(given.max_bytes) || (given.max_bytes as number) <= 0) say("max_bytes", "max_bytes が、0より大きい整数でない");
  if (filled("order_id")) text("order_id", given.order_id);
  if (filled("material_dir") && !(isText(given.material_dir) && isAbsolute(given.material_dir))) say("material_dir", "material_dir が、/ から始まる場所でない");
  const { audience, include, voice, title, speed } = given;
  if (filled("audience")) {
    if (!isRecord(audience)) say("audience", "audience がオブジェクトでない");
    else {
      only("audience.", audience, ["who", "knows"]);
      if (audience.who !== null && audience.who !== undefined) text("audience.who", audience.who, LIMITS.who);
      if (audience.knows !== null && audience.knows !== undefined) words("audience.knows", audience.knows, LIMITS.knows);
    }
  }
  for (const f of ["message", "example", "note"] as const) if (filled(f)) text(f, given[f], LIMITS[f]);
  if (filled("include") && several("include", include, LIMITS.include)) {
    for (const item of include) {
      if (!isRecord(item)) say("include", "include の中身がオブジェクトでない");
      else {
        only("include.", item, ["id", "text"]);
        text("include.id", item.id);
        text("include.text", item.text);
      }
    }
    if (new Set(include.map((i) => (isRecord(i) ? i.id : i))).size !== include.length) say("include", "include の id が重なる");
  }
  if (filled("avoid")) words("avoid", given.avoid, LIMITS.avoid);
  if (filled("title")) {
    if (!isText(title) || /[\r\n]/.test(title)) say("title", "title が、改行の無い、空でない文字列でない");
    else if (len(title) < TITLE.min || len(title) > TITLE.max) say("title", `題が${len(title)}字（${TITLE.min}〜${TITLE.max}字）`);
    else if (!splittable(title)) say("title", `題を、1行${TITLE.line}字までの${TITLE.lines}行に、語の途中で切らずに分けられない`);
    else for (const what of titleFaults(title)) say("title", `題の${what}`);
  }
  if (filled("voice")) {
    if (!isRecord(voice)) say("voice", "voice がオブジェクトでない");
    else {
      only("voice.", voice, ["speaker", "name"]);
      text("voice.speaker", voice.speaker);
      text("voice.name", voice.name);
    }
  }
  if (filled("speed") && !LIMITS.speeds.includes(speed as number)) say("speed", `speed が ${LIMITS.speeds.join("・")} のどれでもない`);
  /** 題などに使えと書いた言葉を、触れるなとも書いた注文は、作れない */
  if (Array.isArray(given.avoid)) {
    const banned = given.avoid.filter(isText);
    const asked: [string, unknown][] = [["title", title], ["message", given.message], ["example", given.example], ["audience.who", isRecord(audience) ? audience.who : null], ...(Array.isArray(include) ? include.map((i): [string, unknown] => ["include", isRecord(i) ? i.text : null]) : [])];
    for (const [field, v] of asked) if (typeof v === "string") for (const w of avoided(v, banned)) say(field, `${field} に、触れないこと（avoid）の「${w}」がある`);
  }
  return out;
};

export const materialFaults = ({ material_dir }: Order): Fault[] => {
  const wrong = (message: string) => [{ field: "material_dir", message }];
  if (!existsSync(material_dir) || !statSync(material_dir).isDirectory()) return wrong(`材料のフォルダが無い: ${material_dir}`);
  const missing = MATERIAL.filter((f) => !existsSync(join(material_dir, f)));
  return missing.length ? wrong(`材料が無い: ${missing.join("、")}`) : [];
};

/** 番号と名前の両方を照らす。注文が無指定なら、エンジンの一覧の初めの声 */
export const orderedVoice = (order: Order, listed: ListedVoice[]): ListedVoice | null => {
  if (!order.voice) return listed[0] ?? null;
  const { speaker, name } = order.voice;
  return listed.find((v) => v.speaker === speaker && v.name === name) ?? null;
};

let seen: { path: string; text: string } | null = null;

/**
 * 作業フォルダの中の注文は、作るエージェントが自分で書ける。外にある物だけを、人の注文と見る。
 * 読むのは、道具を1回流すたびに1度。途中で差し替わっても、始めに読んだ注文の番号と指紋を使い続ける。
 */
export const orderText = () => {
  const given = process.env.WAKARIUM_ORDER;
  if (!given) return null;
  if (seen?.path === given) return seen.text;
  if (!existsSync(given)) stop(`注文のファイルが無い: ${given}`, 2, "order_invalid");
  if (!relative(realpathSync(root), realpathSync(resolve(given))).startsWith("..")) stop(`注文が、作業フォルダの中にある: ${given}\n次: 頼んだ側が、作業フォルダの外に置く`, 2, "order_invalid");
  seen = { path: given, text: readFileSync(given, "utf8") };
  return seen.text;
};
/** 始めに読んだ後で、注文のファイルが変わったか */
export const orderChanged = () => {
  const text = orderText();
  const path = process.env.WAKARIUM_ORDER;
  return text !== null && (!path || !existsSync(path) || readFileSync(path, "utf8") !== text);
};

export const parseOrder = (text: string): { given: unknown; wrong: Fault[] } => {
  try {
    const given: unknown = JSON.parse(text);
    return { given, wrong: faults(given) };
  } catch (e) {
    return { given: null, wrong: [{ field: "", message: `注文が JSON として読めない: ${(e as Error).message}` }] };
  }
};

export const readOrder = (): Order | null => {
  const text = orderText();
  if (text === null) return null;
  const { given, wrong } = parseOrder(text);
  if (wrong.length) stop(`注文の形が違う: ${wrong.map((w) => w.message).join("、")}`, 2, "order_invalid");
  return given as Order;
};

/** 設計図が注文に沿うか。意味までは分からないので、言葉の有る無しと、対応する場面の有る無しを見る */
export const against = ({ meta, scenes, images = [], audit }: Draft, order: Order, differences: Difference[]) => {
  const out: string[] = [];
  if (order.title !== null && meta.title !== order.title) out.push(`題「${meta.title}」が、注文の題「${order.title}」と違う`);
  const { who, knows } = order.audience;
  if (who !== null && !meta.audience?.who?.includes(who)) out.push(`meta.audience.who に、注文の見る人「${who}」をそのまま入れる`);
  if (knows !== null) {
    const known = meta.audience?.knows ?? [];
    for (const w of knows) if (!known.includes(w)) out.push(`meta.audience.knows に、注文の知っている言葉「${w}」が無い`);
    if (knows.length === 0 && known.length) out.push("注文は「知っている言葉は無い」なのに、meta.audience.knows が空でない");
  }
  const told = new Set(scenes.filter((s) => s.role !== "title").map((s) => s.scene_id));
  const listed = audit?.include ?? [];
  for (const { id, text } of order.include ?? []) {
    const covered = listed.some((i) => i.id === id && i.scene_ids?.length && i.scene_ids.every((n) => told.has(n)));
    if (!covered && !differences.some((d) => d.field === "include" && d.ref === id)) out.push(`必ず入れること「${text}」（id ${id}）を言う場面が、audit.include に無い。入れられないなら differences.json に理由を書く`);
  }
  for (const i of listed) if (!order.include?.some((o) => o.id === i.id) && order.include !== null) out.push(`audit.include の id「${i.id}」は、注文に無い`);
  const shown: [string, string | null | undefined][] = [
    ["meta.title", meta.title],
    ...((meta as { path_labels?: string[] }).path_labels ?? []).map((l): [string, string] => ["meta.path_labels", l]),
    ...scenes.flatMap((s) => {
      const at = `場面${s.scene_id}`;
      const written = [...(s.title_lines ?? []), s.on_screen_text?.headline, s.on_screen_text?.subtext, ...(s.visual_spec?.elements ?? []), ...(s.lines ?? []).flatMap((l) => [l.caption, l.speech])];
      return written.map((t): [string, string | null | undefined] => [at, t]);
    }),
    ...images.map((p): [string, string | null | undefined] => ["images の credit", p.credit]),
  ];
  const found = new Set<string>();
  for (const [at, text] of shown) for (const w of avoided(text ?? "", order.avoid ?? [])) found.add(`${at}に、触れないことの「${w}」がある`);
  return [...out, ...found];
};

/** おまかせの欄のうち、エージェントが決めて理由を書く物。声と速さは、道具が決めるので入れない */
export const delegated = (order: Order, design: Draft) => {
  const open: [string, unknown][] = [
    ["audience.who", order.audience.who],
    ["audience.knows", order.audience.knows],
    ["message", order.message],
    ["include", order.include],
    ["title", order.title],
    ["example", order.example],
  ];
  const carded = (design.audit?.names ?? []).some((n) => !n.image);
  return [...open.filter(([, v]) => v === null).map(([field]) => field), "length", ...(carded ? ["pictures"] : [])];
};

export const badDecisions = (all: unknown): all is never => !Array.isArray(all) || !all.every((d) => isRecord(d) && isText(d.field) && isText(d.value) && isText(d.why));
export const badDifferences = (all: unknown) => !Array.isArray(all) || !all.every((d) => isRecord(d) && ["field", "asked", "did", "why"].every((k) => isText(d[k])) && (d.ref === null || isText(d.ref) || Number.isInteger(d.ref)));
export const badUnchecked = (all: unknown) => !Array.isArray(all) || !all.every(isText);

/**
 * 題の場面は、題を読むだけで長さが決まる。check-design.ts と同じ式で見積もり、上限を超える題は台本の前に断る。
 * 短い側は、読みに間を足せば直せるので見ない。
 */
export const titleTiming = (title: string, pace: number) => {
  /** 台本の秒は読み（かな）で数える。英字の読みはここでは決まらないので、字で数えると、作れる題まで断る */
  if (/[A-Za-z]/.test(title.normalize("NFKC"))) return { seconds: null, fault: null, reason: "題に英字があり、読みを決めるまで長さが分からないので、秒を見ていない" };
  const seconds = secondsOf([{ speech: title }], pace);
  const most = ROLES[0].sec[1];
  return { seconds, fault: seconds > most ? `題を読むと約${seconds}秒で、題の場面の上限の${most}秒を超える。題を短くする` : null, reason: null };
};

/** 頼む前の検査。エンジンが止まっていても、声のほかは済ませて返す */
export const check = async (path: string) => {
  const errors: (Fault & { kind: string })[] = [];
  const voice: { checked: boolean; reason: string | null } = { checked: false, reason: null };
  const title: { checked: boolean; reason: string | null; seconds: number | null } = { checked: false, reason: null, seconds: null };
  const { given, wrong } = existsSync(path) && statSync(path).isFile() ? parseOrder(readFileSync(path, "utf8")) : { given: null, wrong: [{ field: "", message: `注文のファイルが無い: ${path}` }] };
  errors.push(...wrong.map((w) => ({ kind: "order_invalid", ...w })));
  const orderId = isRecord(given) && isText(given.order_id) ? given.order_id : null;
  if (!wrong.length) {
    const order = given as Order;
    errors.push(...materialFaults(order).map((w) => ({ kind: "order_invalid", ...w })));
    if (order.title === null) title.reason = "題はおまかせ";
    try {
      const engine = engineAt();
      const found = orderedVoice(order, await engine.voices());
      voice.checked = true;
      if (!found) errors.push({ kind: "voice_unavailable", field: "voice", message: order.voice ? `声の番号 ${order.voice.speaker} と名前「${order.voice.name}」の組が、エンジンの一覧に無い` : "エンジンの一覧に、声が無い" });
      if (order.title !== null && found) {
        const { seconds, fault, reason } = titleTiming(order.title, await engine.pace({ speaker: found.speaker, speed: order.speed ?? DEFAULT_SPEED }));
        Object.assign(title, { checked: seconds !== null, seconds, reason });
        if (fault) errors.push({ kind: "order_invalid", field: "title", message: fault });
      }
    } catch (e) {
      const why = (e as EngineDown).message;
      voice.reason ??= voice.checked ? null : why;
      if (!title.checked && order.title !== null) title.reason = why;
    }
  }
  return { ok: errors.length === 0, order_id: orderId, errors, voice, title, limits: LIMITS };
};

if (isMain(import.meta.filename)) {
  const [act, path] = process.argv.slice(2);
  const result = act === "check" && path ? await check(path) : { ok: false, order_id: null, errors: [{ kind: "internal", field: "", message: "使い方: node order.ts check <order.json>" }], voice: { checked: false, reason: null }, title: { checked: false, reason: null, seconds: null }, limits: LIMITS };
  console.log(JSON.stringify(result));
  process.exit(result.ok ? 0 : 1);
}
