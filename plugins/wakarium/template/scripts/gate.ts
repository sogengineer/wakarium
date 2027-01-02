import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { FPS, outsideScene, SCENE_SEC, UNCREDITED } from "../src/parts/timeline.ts";
import { type Design, forgotten, type Made, type Manifest, type MetaVoice, type Progress, type SpokenVoice, unsettled } from "./design.ts";
import { filesIn, paths, readJson, root, scenesOf, sharedIn, stop, writeEntry, writeWhole } from "./film.ts";
import { against, avoided, badDecisions, badDifferences, badUnchecked, type Decision, type Difference, delegated, type Fix, isRevision, orderText, parseOrder, readOrder } from "./order.ts";
import { frozen } from "./pictures.ts";
import { compared } from "./scene-sha.ts";
import { findBrowser } from "./stage.ts";

export const sha = (...parts: (string | Buffer)[]) => {
  const h = createHash("sha256");
  for (const p of parts) h.update(p).update("\0");
  return h.digest("hex");
};
/** 付属の見本の中身。見本を変えたら、試験が言う値に替える */
const SAMPLE = "67cec38b65d010684dfd4cd979ce13e9f14eeb410a18ead3951137c654ce3c52";
export const contentOf = (film: string) => {
  const { design, figures } = paths(film);
  return sha(...[design, figures].map((f) => (existsSync(f) ? readFileSync(f, "utf8").replaceAll("\r\n", "\n") : "")));
};
/** 名で見分けると、自分の動画に sample と付けるだけで、利用者の了承を飛ばせてしまう */
/** 注文で作るのは人に渡す動画なので、同じ中身でも短い検査にしない */
const isSample = (film: string) => orderText() === null && contentOf(film) === SAMPLE;

export const shaOf = (path: string) => (existsSync(path) ? sha(readFileSync(path)) : null);
/** 注文の status.json・result.json に書く指紋。頼んだ側が、ファイルから同じ値を作れる */
export const fileSha = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
export const RESULT = join(root, "result.json");

export const readProgress = (film: string): Progress => (existsSync(paths(film).progress) ? readJson<Progress>(paths(film).progress) : {});
/** 注文で作る間の記録には、注文の印を付ける。注文が変われば、台本から後の記録が全部古くなる */
export const record = <K extends keyof Progress>(film: string, key: K, value: Progress[K]) => {
  const stamp = orderText() === null ? {} : { order: orderSha() };
  writeWhole(paths(film).progress, `${JSON.stringify({ ...readProgress(film), [key]: { ...value, ...stamp } }, null, 2)}\n`);
};

const filmsIn = (base: string) => join(base, "src/films");
const inside = (dir: string, path: string) => !relative(dir, path).startsWith("..");
/** この動画の絵を作るコード。ほかの動画のフォルダは除く */
const codeOf = (film: string, base = root) => filesIn(join(base, "src")).filter((f) => /\.[jt]sx?$|\.css$/.test(f) && (inside(paths(film, base).src, f) || !inside(filmsIn(base), f)));
/** コードが相対の場所で読み込む物を、[読む側, 読まれる側] で並べる */
const TEXT_OR_COMMENT = /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(`(?:\\.|[^`\\])*`)|\/\/.*|\/\*[\s\S]*?\*\//g;
/** コメントは先に除く。中の例まで読み込みに数えるのと、間に挟んだコメントで見落とすのを防ぐ */
const uncommented = (text: string) => text.replace(TEXT_OR_COMMENT, (_, quoted, template) => quoted ?? template ?? " ");
export const importsIn = (files: string[]) => files.flatMap((f) => [...uncommented(readFileSync(f, "utf8")).matchAll(/(?:from|import|require)\s*\(?\s*["'`](\.[^"'`\n]*)["'`]/g)].map(([, to]) => [f, resolve(dirname(f), to)]));

/** 書き出しに使う物の全部。1つでも変われば、前の検査と MP4 は古い */
export const inputsOf = (film: string, base = root) => {
  const { design, voice, images } = paths(film, base);
  const code = codeOf(film, base);
  /** 絵が位置や文を JSON から読むことがある。フォルダの JSON を全部数えると、記録や原稿を書くだけで古くなる */
  const read = importsIn(code).flatMap(([, to]) => (existsSync(to) && statSync(to).isFile() ? [to] : []));
  const used = new Set([...filesIn(images), ...code, ...read, design, ...filesIn(voice)].sort());
  return sha(...[...used].flatMap((f) => [relative(base, f), readFileSync(f)]));
};

/** 描く部品の版と描画の設定。inputsOf に足すと、版を記録していない前の動画が全部古くなるので分ける */
export const partsOf = (base: string) => sha(...["package.json", "pnpm-lock.yaml", "remotion.config.ts", "tsconfig.json"].flatMap((f) => (existsSync(join(base, f)) ? [f, readFileSync(join(base, f))] : [])));
/** 版の控えが無い動画は、前の道具で書き出した物なので照らせない */
export const sameAsMade = (film: string, dir: string) => {
  const { made } = paths(film, dir);
  if (!existsSync(made)) return false;
  const said = readJson<Made>(made);
  return said.inputs === inputsOf(film, dir) && (said.parts ?? partsOf(dir)) === partsOf(dir);
};

/** 書き出した後に result.json へ写す物。絵は変わらないので、コマの指紋には入れない */
export const notesOf = (film: string) => {
  const found = ["decisions.json", "differences.json", "unchecked.json"].map((f) => join(paths(film).src, f)).filter((f) => existsSync(f));
  return found.length ? sha(...found.flatMap((f) => [relative(root, f), readFileSync(f)])) : null;
};

export const titleText = (design: Design) => JSON.stringify([design.scenes[0].title_lines, design.scenes[0].on_screen_text]);
export const voiceKey = (v?: MetaVoice | SpokenVoice | null) => (v ? `${v.speaker} 速さ${v.speed} ${v.engine}` : null);
export const storyOf = (design: Design) => sha(titleText(design), JSON.stringify(design.scenes.map((s) => [s.role, s.point, s.message])), ...(design.meta.audience ? [JSON.stringify(design.meta.audience)] : []));
/** 題は推敲しない。speech は読みをかなに直すだけのことがあるので、字幕の文だけを見る */
export const narrationOf = (design: Design) => sha(JSON.stringify(design.scenes.slice(1).map((s) => s.lines.map((l) => l.caption))));
export const readingsOf = (film: string) => sha(JSON.stringify(readJson<Manifest>(paths(film).manifest).lines.map((l) => [l.line_id, l.speech, l.kana])));

export const orderSha = () => {
  const text = orderText();
  return text === null ? null : sha(text);
};
/** 注文があるのに注文によらない了承は、エージェントが書いた言葉かもしれない */
const unordered = (said: { order?: string }) => {
  const now = orderSha();
  if (now === null) return said.order ? "注文で認めた記録なのに、いま注文が渡されていない" : null;
  if (!said.order) return "人のいない実行なのに、注文によらない記録がある";
  return said.order === now ? null : "認めた後に、注文が変わった";
};

export const imagesOf = (design: Design) => sha(JSON.stringify(design.images ?? []));

const checkImages = (film: string) => {
  const { design, images: dir } = paths(film);
  const plan = readJson<Design>(design);
  const images = plan.images ?? [];
  const open = unsettled(plan.audit);
  if (open.length) return `画像も、使わない理由も無い名前がある: ${open.join("、")}\n次: pictures.md のとおりに探し、audit.names の image か why を埋める`;
  const gaps = forgotten(plan);
  if (gaps.length) return `画像があるのに、名前だけで出る場面がある: ${gaps.join("、")}\n次: 画像の scene_ids にその場面を足す。使わないなら、audit.names の skip に場面と理由を書く`;
  if (images.length) {
    const { images: said } = readProgress(film);
    if (!said) return "利用者が、まだ画像の一覧を了承していない";
    if (said.of !== imagesOf(plan)) return "了承の後に、画像の一覧が変わった";
    const why = unordered(said);
    if (why) return why;
  }
  const wanted = new Map(images.map((p) => [join(root, "public", p.file), p]));
  for (const [path, p] of wanted) {
    if (dirname(path) !== dir) return `「${p.id}」の file が、この動画のフォルダ（images/${film}/）の外を指す`;
    if (!existsSync(path)) return `「${p.id}」のファイルが無い: public/${p.file}`;
    if (statSync(path).size !== p.bytes) return `「${p.id}」の大きさが、了承した一覧と違う（一覧 ${p.bytes}、ファイル ${statSync(path).size} バイト）`;
  }
  const extra = filesIn(dir).filter((f) => !wanted.has(f));
  return extra.length ? `設計図に無い画像がある: ${extra.map((f) => relative(root, f)).join("、")}` : null;
};

const checkDesign = (film: string) => {
  const { src, design } = paths(film);
  for (const f of [join(src, "facts.md"), design]) if (!existsSync(f)) return `${f} が無い`;
  const args = [...(isSample(film) ? ["--short"] : []), design];
  const r = spawnSync(process.execPath, [join(root, "scripts/check-design.ts"), ...args], { encoding: "utf8" });
  return r.status === 0 ? null : `設計図に外れがある\n${(r.stdout + r.stderr).trim()}`;
};

const checkVoice = (film: string) => {
  const { design, manifest, voice } = paths(film);
  if (!existsSync(manifest)) return `${manifest} が無い`;
  const plan = readJson<Design>(design);
  const made = new Map(readJson<Manifest>(manifest).lines.map((l) => [l.line_id, l]));
  const lines = plan.scenes.flatMap((s) => s.lines);
  const none = lines.filter((l) => !made.has(l.line_id));
  if (none.length) return `まだ声の無い文がある: ${none.map((l) => l.line_id).join(",")}\n次: voice.ts make を --only を付けずに流す（残りだけ作る）`;
  const wrong = lines.filter((l) => {
    const m = made.get(l.line_id) as Manifest["lines"][number];
    return m.caption !== l.caption || m.speech !== l.speech || m.sha !== shaOf(join(voice, m.file));
  });
  if (wrong.length) return `声が、いまの設計図の文と違う: ${wrong.map((l) => l.line_id).join(",")}`;
  const scenes = scenesOf(film);
  const long = scenes.filter((s) => outsideScene(s.length));
  if (long.length) return `${SCENE_SEC.least}〜${SCENE_SEC.most}秒の外の場面がある: ${long.map((s) => `場面${s.id}（${(s.length / FPS).toFixed(1)}秒）`).join("、")}`;
  const total = scenes.reduce((sum, s) => sum + s.length, 0) / FPS;
  const [least, most] = plan.meta.target_sec ?? [0, Number.POSITIVE_INFINITY];
  if (!isSample(film) && (total < least || total > most)) return `声を入れた長さが ${total.toFixed(1)}秒で、頼まれた ${least}〜${most}秒の外`;
  return null;
};

const DRAWS = /<(?:img|image)\b|[<.{,=]\s*Img\b|\bstaticFile\s*(?:\(|as\b)/;
/** タグだけを見ると、createElement などで描いた、了承の無い画像が通ってしまう */
const IMAGE_PATH = /^["'`](?:data:image\/|\S*\.(?:png|jpe?g|webp|gif|avif|svg)(?:[?#]\S*)?["'`]$)/i;
const LOADS = /(?:\bfrom|\bimport|\brequire\s*\()\s*["'][^"'\n]+\.(?:png|jpe?g|webp|gif|avif|svg)["']|\b(?:background|mask|Webkit[mM]ask|borderImage|border-image|listStyle|list-style|content)[\w-]*\s*:[^"'`;{}]*(?:["'`][^"'`;\n]*)?\burl\((?!\s*["']?#)|["'`]url\((?!\s*["']?#)/;
/** 画面に出す文や説明に「.png」や「<img>」と書くだけの動画を止めない。声の <Audio> の staticFile も通す */
const drawsPicture = (text: string) => {
  if ([...text.matchAll(TEXT_OR_COMMENT)].some(([, quoted, template]) => IMAGE_PATH.test(quoted ?? template ?? ""))) return true;
  const code = text.replace(TEXT_OR_COMMENT, (_, quoted, template) => (quoted ? '""' : (template?.match(/\$\{[^}]*\}/g) ?? []).join(" ")));
  return DRAWS.test(code.replace(/<Audio\b[^>]*>/g, "")) || LOADS.test(text.replace(TEXT_OR_COMMENT, (_, quoted, template) => quoted ?? template ?? ""));
};

const checkImports = (film: string) => {
  const { src, figures } = paths(film);
  if (!existsSync(figures)) return `${figures} が無い`;
  const mine = codeOf(film);
  const bare = mine.filter((f) => f !== join(root, "src/parts/Photo.tsx") && drawsPicture(readFileSync(f, "utf8")));
  if (bare.length) return `画像を直に描いている: ${bare.map((f) => relative(root, f)).join("、")}。設計図の images に書き、src/parts/Photo.tsx の Photo で描く`;
  const crossed = importsIn(mine).filter(([, to]) => inside(filmsIn(root), to) && !inside(src, to));
  return crossed.length ? `ほかの動画の部品を読み込んでいる: ${crossed.map(([f, to]) => `${relative(root, f)} → ${relative(root, to)}`).join("、")}` : null;
};

/** 値が画面に文として出ない、スタイルと図形の指定の名前 */
const STYLE_PROPS = new Set(
  "alignItems background border borderBottom borderRadius borderTop boxShadow boxSizing clipPath color display dominantBaseline extrapolateLeft extrapolateRight flex fontFamily fontFeatureSettings height isolation justifyContent left lineHeight margin mixBlendMode objectFit objectViewBox overflow padding placeItems position strokeLinecap strokeLinejoin textAlign textAnchor top translate whiteSpace width".split(
    " ",
  ),
);
const STYLE_ATTRS = new Set("className d dominantBaseline fill id stroke strokeDasharray strokeLinecap strokeLinejoin style textAnchor viewBox".split(" "));
export const loadTypescript = (from = root): typeof import("typescript") => createRequire(join(from, "package.json"))("typescript");

/**
 * 画面に出るかもしれない文。コードは構文で読み、引用符の中と、タグに挟まれた文の全部を見る。
 * 画面に出ないと分かる、読み込み先の名前・型・エラーの文・スタイルの値は除く。CSS は、画面に文を出す content だけ。
 */
const writtenIn = (file: string) => {
  const text = readFileSync(file, "utf8");
  const out: string[] = [];
  if (file.endsWith(".json")) {
    JSON.parse(text, (_, value) => {
      if (typeof value === "string") out.push(value);
      return value;
    });
    return out;
  }
  if (file.endsWith(".css")) return [...text.matchAll(/(?<![\w-])content\s*:\s*("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/g)].map(([, quoted]) => quoted.slice(1, -1));
  const ts = loadTypescript();
  const unseen = (node: import("typescript").Node) =>
    ts.isImportDeclaration(node) ||
    ts.isExportDeclaration(node) ||
    ts.isLiteralTypeNode(node) ||
    ts.isThrowStatement(node) ||
    ((ts.isNewExpression(node) || ts.isCallExpression(node)) && ts.isIdentifier(node.expression) && node.expression.text.endsWith("Error")) ||
    (ts.isJsxAttribute(node) && STYLE_ATTRS.has(node.name.getText())) ||
    (ts.isPropertyAssignment(node) && STYLE_PROPS.has(node.name.getText()));
  const visit = (node: import("typescript").Node) => {
    if (unseen(node)) return;
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) out.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return out;
};

/**
 * 配ったままの部品には、利用者の言葉が入らない。中の文は道具の知らせや指定なので、照らさない。
 * 何と比べるかは、フォルダを作る時に new-project.ts が配った物から作るので、部品が増えても追いつく。
 */
const asShipped = (file: string) => {
  const list = join(root, "scripts/shipped.json");
  return existsSync(list) && readJson<Record<string, string>>(list)[relative(root, file).split(sep).join("/")] === fileSha(file);
};

const avoidedInPictures = (film: string, avoid: string[]) => {
  if (!avoid.length) return null;
  const code = codeOf(film);
  const data = importsIn(code).flatMap(([, to]) => (to.endsWith(".json") && existsSync(to) ? [to] : []));
  try {
    const found = [...new Set([...code, ...data])].filter((f) => !asShipped(f)).flatMap((f) => writtenIn(f).flatMap((t) => avoided(t, avoid).map((w) => `${relative(root, f)} の「${w}」`)));
    return found.length ? `絵に、触れないことの言葉がある: ${[...new Set(found)].join("、")}\n次: 絵の文を直す` : null;
  } catch (e) {
    /** 部品を入れる前は読めない。絵を描き始める前なら、書き出しの前にもう一度ここを通る */
    if ((e as NodeJS.ErrnoException).code === "MODULE_NOT_FOUND") return code.some((f) => inside(paths(film).src, f)) ? "絵の文を読むのに、部品が要る\n次: このフォルダで pnpm install" : null;
    return `絵が読み込む文を読めない: ${(e as Error).message}\n次: 直す`;
  }
};

/** 設計図の外で、注文に沿うかを見る。書き出しの前に止まる */
const checkOrder = (film: string) => {
  const order = readOrder();
  if (!order) return null;
  const { src, design, decisions } = paths(film);
  const plan = readJson<Design>(design);
  const read = (path: string): unknown => (existsSync(path) ? readJson(path) : []);
  const [decided, differences, unchecked] = [read(decisions), read(join(src, "differences.json")), read(join(src, "unchecked.json"))];
  if (badDecisions(decided)) return `${decisions} が [{ "field", "value", "why" }] の並びでない\n次: 直す`;
  if (badDifferences(differences)) return 'differences.json が [{ "field", "ref", "asked", "did", "why" }] の並びでない\n次: 直す';
  if (badUnchecked(unchecked)) return "unchecked.json が文の並びでない\n次: 直す";
  /** 題は、決めた値が使った題と同じ行が要る。ほかの欄は、値を機械で比べられない */
  const excused = (field: string) => field.startsWith("fixes.") && (differences as Difference[]).some((d) => d.field === field);
  const open = delegated(order, plan).filter((field) => !excused(field) && !(decided as Decision[]).some((d) => d.field === field && (field !== "title" || d.value === plan.meta.title)));
  if (open.length) return `おまかせで決めた物と理由が無い: ${open.join("、")}\n次: ${decisions} に書く`;
  /** check-design.ts も同じ照らしをするが、付属の見本と同じ中身では短い検査になるので、ここでも見る */
  const wrong = against(plan, order, differences as Difference[]);
  if (wrong.length) return `注文に沿わない: ${wrong.join("、")}\n次: 設計図を直す`;
  return avoidedInPictures(film, order.avoid ?? []);
};

/** 元と直した物を描いて比べ、指していない場面と指した場面の結果を残す。長いので、書き出しの手前でだけ描く */
export const comparePictures = (film: string, base: string, original: string, fixes: Fix[]) => {
  const browser = findBrowser();
  if (!browser || !existsSync(join(root, "node_modules/.bin/remotion"))) throw new Error("絵を描く部品とブラウザが要る。このフォルダで pnpm install をし、FILM_BROWSER を渡す");
  const of = inputsOf(film, base);
  const { changed, still, shas } = compared(film, original, base, fixes, browser);
  record(film, "pictures", { of, changed, still });
  return shas;
};

/** 中身と注文が同じ間は、前に描いた結果を使う。無ければ null */
export const comparedBefore = (film: string, base = root) => {
  const { pictures } = readProgress(film);
  return pictures?.of === inputsOf(film, base) && pictures.order === orderSha() ? pictures : null;
};

/** from は、元を読む場所。書き出しは固めた写しを渡し、途中の書き換えを混ぜない */
export const checkKept = (film: string, drawing = false, base = root, from?: string) => {
  const order = readOrder();
  if (!order?.revise) return null;
  const { project_dir: dir, fixes } = order.revise;
  const there = paths(film, from ?? dir);
  if (!sameAsMade(film, dir)) return "直しの元の設計図か声か絵か部品の版が、始めた後に変わった\n次: node scripts/job.ts start からやり直す";
  const plan = readJson<Design>(paths(film, base).design);
  if (voiceKey(plan.meta.voice) !== voiceKey(readJson<Design>(there.design).meta.voice)) return "声か速さかエンジンが、元の動画と違う\n次: meta.voice を元に戻す。変えるなら、新しい注文にする";
  /** 描画は、元も直した物もこの作業フォルダの設定で描くので、違いは絵の比較に出ない */
  if (partsOf(root) !== partsOf(dir)) return "描く部品の版か描画の設定が、元の動画と違う\n次: package.json・pnpm-lock.yaml・remotion.config.ts・tsconfig.json を元のとおりに戻す";
  if (drawing && !comparedBefore(film, base)) {
    try {
      comparePictures(film, base, from ?? frozen(film, dir, "base"), fixes);
    } catch (e) {
      return `元の動画と絵を比べられない: ${(e as Error).message}\n次: 直す`;
    }
  }
  const found = comparedBefore(film, base);
  if (!found) return `いまの中身の絵を、まだ元の動画と比べていない\n次: node scripts/title.ts ${film}`;
  if (found.changed.length) return `指していない場面が変わった: 場面${found.changed.join("・")}\n次: その場面の字・声・画像・絵と、場面どうしで共有する部品を、元のとおりに戻す`;
  /** 前の場面が重なる間は本番の絵を比べられないので、共有の部品は元のままであることを求める */
  const altered = sharedIn(from ?? dir).filter((f) => !existsSync(join(base, f)) || !readFileSync(join(base, f)).equals(readFileSync(join(from ?? dir, f))));
  if (altered.length) return `元の動画にあった、場面どうしで共有するファイルが変わった: ${altered.join("、")}\n次: 元のとおりに戻す。変える物は、新しい名前の部品を足して、直す場面だけで使う`;
  const list = join(paths(film).src, "differences.json");
  const said = existsSync(list) ? readJson<Difference[]>(list) : [];
  const out: string[] = [];
  for (const { scene_id: id, how } of fixes) {
    const excused = said.some((d) => d.field === `fixes.${id}.${how}` && d.ref === id);
    if (how === "remove") {
      const left = plan.scenes.some((s) => s.scene_id === id);
      if (excused !== left) out.push(excused ? `場面${id} は、外さなかったと書いたのに無い` : `場面${id} を外す直しが入っていない`);
    } else if (!excused && found.still.includes(id)) out.push(`場面${id} の直し（${how}）が入っていない`);
  }
  return out.length ? `頼まれた直しと合わない: ${out.join("、")}\n次: 直すか、直さない理由を differences.json に書く（field は fixes.<番号>.<直し方>、ref は場面の番号）` : null;
};

/** 注文の result.json が、同じ注文の made で、いまの MP4 を指すか */
const resultStands = (mp4: string) => {
  if (!existsSync(RESULT)) return false;
  const done = readJson<{ outcome: string; order_sha: string; video: { path: string; sha256: string } | null }>(RESULT);
  return done.outcome === "made" && done.order_sha === createHash("sha256").update(String(orderText())).digest("hex") && done.video !== null && join(root, done.video.path) === mp4 && done.video.sha256 === fileSha(mp4);
};

/** 書き出しまで済み、後から何も変わっていないか。手で書いた物が壊れていれば、済んでいないと見る */
export const rendered = (film: string) => {
  try {
    return STEPS.find((s) => s.key === "render")?.show(film) === null;
  } catch {
    return false;
  }
};

const CHECK = "node scripts/step.ts";

type Step = { key: string; name: string; ordered?: boolean; revised?: boolean; show: (film: string, drawing?: boolean) => string | null; next: (film: string) => string };

/** 手順の順に並べる。show は、いま何が足りないか（足りていれば null） */
const STEPS: Step[] = [
  { key: "job", name: "注文の作業の開始", ordered: true, show: (film) => (readProgress(film).job?.order === orderSha() ? null : "この注文の作業を始めていない"), next: (film) => `node scripts/job.ts start ${film}` },
  { key: "design", name: "設計図", show: checkDesign, next: (film) => `設計図を直し、node scripts/check-design.ts --fill src/films/${film}/design.json` },
  { key: "order", name: "注文との照らし", ordered: true, show: checkOrder, next: () => "出た物を直す" },
  {
    key: "viewer",
    name: "初めて見る人の確かめ",
    show: (film) => {
      const { viewer } = readProgress(film);
      if (!viewer) return "まだ見せていない";
      if (unordered(viewer)) return unordered(viewer);
      return viewer.of === storyOf(readJson<Design>(paths(film).design)) ? null : "見せた後に、題か、場面の順か、伝えることか、見る人が変わった";
    },
    next: (film) => `viewer-prompt.md で新しいエージェントに見せ、${CHECK} ${film} done viewer <答えの要点を書いたファイル>`,
  },
  {
    key: "polish",
    name: "原稿の推敲",
    show: (film) => {
      const { polish } = readProgress(film);
      if (!polish) return "声の原稿を、まだ推敲していない";
      if (unordered(polish)) return unordered(polish);
      return polish.of === narrationOf(readJson<Design>(paths(film).design)) ? null : "推敲の後に、声の文が変わった";
    },
    next: (film) => `polish-prompt.md で推敲し（後から変えた文だけなら、その決まりで読み直し）、${CHECK} ${film} done polish <変えた所と戻した所を書いたファイル>`,
  },
  {
    key: "images",
    name: "画像",
    show: checkImages,
    next: (film) => `print-design.ts の画像の一覧を利用者に見せ、${CHECK} ${film} approve images <利用者の言葉を書いたファイル>。取り込むのは、その後。了承が無ければ images から外し、札か図で代える`,
  },
  {
    key: "voice-choice",
    name: "声の了承（利用者）",
    show: (film) => {
      const { voice } = readProgress(film);
      if (!voice) return "利用者が、まだ声を選んでいない";
      if (unordered(voice)) return unordered(voice);
      return voice.chosen === voiceKey(readJson<Design>(paths(film).design).meta.voice) ? null : "了承の後に、声か速さかエンジンが変わった";
    },
    next: (film) => `voice.ts try の声を利用者に聞いてもらい、voice.ts pace の後に ${CHECK} ${film} approve voice <利用者の言葉を書いたファイル>`,
  },
  { key: "voice", name: "声", show: checkVoice, next: () => "文の長さを直し（SKILL.md の手順7）、voice.ts make（一部なら --only）で作り直す" },
  {
    key: "real-voice",
    name: "本物の声",
    show: (film) => {
      const { lines } = readJson<Manifest>(paths(film).manifest);
      if (lines.some((l) => !l.voice)) return "声が無音のまま";
      const other = lines.filter((l) => voiceKey(l.voice) !== readProgress(film).voice?.chosen);
      return other.length ? `利用者が選んだ声と違う文がある: ${other.map((l) => l.line_id).join(",")}` : null;
    },
    next: () => "voice.ts make を、--only を付けずに流す",
  },
  {
    key: "readings",
    name: "読みの確かめ",
    show: (film) => {
      const { readings } = readProgress(film);
      if (readings?.of !== readingsOf(film)) return "いまの声の読みを、まだ確かめていない";
      return unordered(readings);
    },
    next: (film) => `voice.ts readings で全部の読みを文と比べ、${CHECK} ${film} done readings <直した所を書いたファイル>`,
  },
  { key: "parts", name: "絵の部品", show: checkImports, next: () => "figures.tsx を書く。2本で使う物は src/parts/ へ移す" },
  { key: "kept", name: "指していない場面と、頼まれた直し", ordered: true, revised: true, show: checkKept, next: () => "出た物を直す" },
  {
    key: "title",
    name: "題の1枚の了承（利用者）",
    show: (film) => {
      const { title } = readProgress(film);
      if (!title) return "利用者が、まだ題の1枚を見て選んでいない";
      if (unordered(title)) return unordered(title);
      if (title.text !== titleText(readJson<Design>(paths(film).design))) return "了承の後に、題か添え書きが変わった";
      const now = shaOf(paths(film).still);
      return now === null || now === title.image ? null : "了承の後に、題の1枚の見た目が変わった";
    },
    next: (film) => `node scripts/title.ts ${film} の画像を利用者に見せ、${CHECK} ${film} approve title <利用者の言葉を書いたファイル>`,
  },
  {
    key: "shots",
    name: "コマの検査",
    show: (film) => {
      const { shots } = readProgress(film);
      if (!shots) return "全部の場面のコマを、まだ撮っていない";
      if (shots.of !== inputsOf(film)) return "検査の後に、設計図か声か絵が変わった";
      if (unordered(shots)) return unordered(shots);
      const uncredited = shots.problems.filter((p) => p.includes(UNCREDITED));
      return uncredited.length ? `画像があるのに、出どころが出ていないコマがある: ${uncredited.join("、")}` : null;
    },
    next: (film) => `node scripts/shots.ts ${film} <出すフォルダ>`,
  },
  {
    key: "frames",
    name: "コマを目で見る",
    show: (film) => {
      const { frames } = readProgress(film);
      if (frames?.of !== inputsOf(film)) return "いまのコマを、まだ見終えていない";
      return unordered(frames);
    },
    next: (film) => `撮ったコマを1枚ずつ開いて声の文と比べ、${CHECK} ${film} done frames <直した所と、指摘を残した理由を書いたファイル>`,
  },
  {
    key: "render",
    name: "書き出し",
    show: (film) => {
      const { made, mp4 } = paths(film);
      if (!existsSync(mp4)) return "まだ書き出していない";
      if (!existsSync(made)) return "どの設計図と声から作った MP4 か分からない";
      const m = readJson<Made>(made);
      if (m.inputs !== inputsOf(film) || m.mp4 !== shaOf(mp4)) return "MP4 が古い。書き出した後に、設計図か声か絵が変わった";
      if ((m.notes ?? null) !== notesOf(film)) return "書き出した後に、決めた物・注文と違う所・確かめていないことが変わった";
      if ((m.order ?? null) !== orderSha()) return "MP4 を書き出した後に、注文が変わった";
      return orderText() === null || resultStands(mp4) ? null : "この MP4 を made にした result.json が無い（書き出し直しが途中で止まった）";
    },
    next: (film) => `node scripts/render.ts ${film}`,
  },
];

const NEEDS = {
  title: ["job", "design", "order", "images", "voice", "parts", "kept"],
  shots: ["job", "design", "order", "images", "voice", "parts", "kept"],
  render: STEPS.map((s) => s.key).filter((k) => k !== "render"),
  all: STEPS.map((s) => s.key),
};

/** 注文が無ければ、注文だけの手順は無い */
const steps = () => {
  const text = orderText();
  const revising = text !== null && isRevision(parseOrder(text).given);
  return STEPS.filter((s) => (!s.ordered || text !== null) && (!s.revised || revising));
};

/** 前の手順が欠けると後の手順は読めないので、最初に足りない物で止める */
export const missing = (film: string, what: keyof typeof NEEDS, drawing = false) => {
  const keys = isSample(film) ? NEEDS.title : NEEDS[what];
  for (const s of steps().filter((x) => keys.includes(x.key))) {
    const [why, told] = s.show(film, drawing)?.split("\n次: ") ?? [];
    /** 人がいないので、了承の言葉のファイルでなく、注文と照らす */
    if (why) return { ...s, why, next: (told ?? s.next(film)).replace(/(approve \w+) <[^>]+>/g, orderText() === null ? "$&" : "$1 --order") };
  }
  return null;
};

export const list = (film: string) => {
  const shown = steps().filter((s) => !isSample(film) || NEEDS.title.includes(s.key));
  const first = missing(film, "all");
  const at = first ? shown.findIndex((s) => s.key === first.key) : shown.length;
  return { first, rows: shown.map((s, i) => `${i < at ? "○" : i === at ? "×" : "・"} ${s.name}`), sample: isSample(film) };
};

export const pass = (film: string, what: keyof typeof NEEDS, refused?: () => void) => {
  /** 絵を描いて比べるのは、題・コマ・書き出しの手前だけ。様子を読むだけの呼び出しでは描かない */
  const m = missing(film, what, true);
  if (m) {
    refused?.();
    stop(`止めた: ${m.name}: ${m.why}\n次: ${m.next}`);
  }
};

/** 1本の入口から辿れる物だけを見る。ほかの動画の作りかけで止めない */
export const typecheck = (film: string) => {
  const tsc = join(root, "node_modules/typescript/bin/tsc");
  if (!existsSync(tsc)) stop("部品が入っていない\n次: このフォルダで pnpm install");
  writeEntry(film);
  const r = spawnSync(process.execPath, [tsc, "-p", paths(film).tsconfig], { encoding: "utf8" });
  if (r.status !== 0) stop(`型の検査で落ちた\n${r.stdout.slice(0, 1500)}`);
};
