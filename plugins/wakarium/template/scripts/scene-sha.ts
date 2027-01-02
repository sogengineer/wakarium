/** 場面ごとの、中身が前と同じかを見比べる値。inputsOf は1本で1つの値で、変わった場面を言えないので別に作る */
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import type { Node, SourceFile } from "typescript";
import { FPS, type TimedScene, timeline } from "../src/parts/timeline.ts";
import type { Design, Manifest } from "./design.ts";
import { paths, readJson, root } from "./film.ts";
import { importsIn, loadTypescript, sha } from "./gate.ts";
import type { Fix } from "./order.ts";

type Ts = typeof import("typescript");
type From = { spec: string; name: string };
type Module = {
  file: string;
  source: SourceFile;
  declared: Map<string, Node[]>;
  imported: Map<string, From>;
  exported: Map<string, string | From | Node>;
  stars: string[];
  onLoad: Node[];
  loadedSpecs: string[];
};

const CODE = /\.[cm]?[jt]sx?$/;
const textOf = (file: string) => readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const resolved = (from: string, spec: string) => {
  const to = resolve(dirname(from), spec);
  return ["", ".ts", ".tsx", ".js", ".jsx", ".json", "/index.ts", "/index.tsx", "/index.js"].map((e) => to + e).find((f) => existsSync(f) && statSync(f).isFile());
};
const reachable = (start: string) => {
  const found = new Set([start]);
  for (const file of found) {
    for (const [, to] of importsIn([file])) {
      const next = resolved(file, to);
      if (next) found.add(next);
    }
  }
  return [...found].sort();
};
/** 同じ強さの CSS は後から読んだ指定が勝つので、読み込む順も残す。reachable は名前で並べ直している */
const cssOrder = (starts: string[], base: string) => {
  const seen = new Set<string>();
  const order: string[] = [];
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, spec] of textOf(file)
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .matchAll(/(?:from|import|require)\s*\(?\s*["']([^"']+)["']/g)) {
      const next = spec.startsWith(".") ? resolved(file, spec) : undefined;
      if (next) visit(next);
      else if (spec.endsWith(".css")) order.push(spec);
    }
    if (file.endsWith(".css")) order.push(relative(base, file));
  };
  for (const file of starts) visit(file);
  return order;
};
const wholeFiles = (files: string[], base: string) => files.map((f) => [relative(base, f), textOf(f)]);

/** コメントと空白の違いで変わらないように、コードの意味を持つ文字だけを並べる */
const tokens = (ts: Ts, node: Node, source: SourceFile): string[] => {
  if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return [];
  if (ts.isJsxExpression(node) && !node.expression) return [];
  if (ts.isJsxText(node)) return /^\s*$/.test(node.text) && node.text.includes("\n") ? [] : [node.text.replace(/\s*\n\s*/g, "\n")];
  const children = node.getChildren(source);
  return children.length ? children.flatMap((c) => tokens(ts, c, source)) : [node.getText(source)];
};

/** 定義の中で指している名前。読み込み先が実行するまで決まらない形は、null */
const namesIn = (ts: Ts, node: Node) => {
  const names = new Set<string>();
  let decided = true;
  const visit = (n: Node) => {
    if (ts.isExpressionWithTypeArguments(n)) return visit(n.expression);
    if (ts.isTypeNode(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return;
    if (ts.isPropertyAccessExpression(n)) return visit(n.expression);
    if (ts.isPropertyAssignment(n)) {
      if (ts.isComputedPropertyName(n.name)) visit(n.name);
      return visit(n.initializer);
    }
    if (ts.isJsxAttribute(n)) return void (n.initializer && visit(n.initializer));
    if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === "require"))) decided = false;
    if (ts.isIdentifier(n)) names.add(n.text);
    ts.forEachChild(n, visit);
  };
  visit(node);
  return decided ? names : null;
};

/** 読み込んだ時に動く所だけを見る。関数の中は、呼ばれるまで動かない */
const runsOnLoad = (ts: Ts, node: Node, is: (n: Node) => boolean): boolean => {
  if (ts.isFunctionLike(node)) return false;
  return is(node) || Boolean(ts.forEachChild(node, (c) => runsOnLoad(ts, c, is) || undefined));
};

const assigns = (ts: Ts, n: Node) =>
  (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
  ts.isDeleteExpression(n) ||
  ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) && (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken));
const calls = (ts: Ts, n: Node) => ts.isCallExpression(n) || ts.isNewExpression(n) || ts.isTaggedTemplateExpression(n);

const PAGE = new Set(["document", "window", "globalThis", "self", "ownerDocument", "CSSStyleSheet", "FontFace"]);
const MUTATORS = new Set(["push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "set", "add", "delete", "clear"]);

/** 描く時に画面や共有の値を書き換えると後の場面の絵まで変わるので、関数の中も見る */
const touchesShared = (ts: Ts, node: Node, shared: (name: string) => boolean): boolean => {
  const root = (n: Node): boolean => {
    if (ts.isIdentifier(n)) return shared(n.text);
    if (ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n) || ts.isNonNullExpression(n) || ts.isAsExpression(n) || ts.isParenthesizedExpression(n)) return root(n.expression);
    return false;
  };
  const writes = (n: Node) => {
    if (ts.isBinaryExpression(n)) return assigns(ts, n) && root(n.left);
    if (ts.isDeleteExpression(n)) return root(n.expression);
    if (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) return assigns(ts, n) && root(n.operand);
    if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression)) return false;
    const { expression: on, name } = n.expression;
    if (ts.isIdentifier(on) && on.text === "Object" && /^(assign|defineProperty|defineProperties)$/.test(name.text)) return Boolean(n.arguments[0] && root(n.arguments[0]));
    return MUTATORS.has(name.text) && root(on);
  };
  const visit = (n: Node): boolean => {
    if (ts.isExpressionWithTypeArguments(n)) return visit(n.expression);
    if (ts.isTypeNode(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return false;
    if (ts.isPropertyAssignment(n)) return visit(n.initializer) || (ts.isComputedPropertyName(n.name) && visit(n.name));
    if (ts.isIdentifier(n)) return PAGE.has(n.text);
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && /^(style|link)$/.test(n.tagName.getText())) return true;
    return (isInFunction(n) && writes(n)) || Boolean(ts.forEachChild(n, (c) => visit(c) || undefined));
  };
  const isInFunction = (n: Node) => {
    for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p)) return true;
    return false;
  };
  return visit(node);
};

/** 型とコメントを落とし、改行で切れる文を分けた、実際に動くコードにして読む。書いた字のままだと取り違える */
const emitted = (ts: Ts, file: string) => ts.transpileModule(textOf(file), { fileName: file, compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve, removeComments: true } }).outputText;

const parse = (ts: Ts, file: string): Module => {
  const source = ts.createSourceFile(`${file}.jsx`, emitted(ts, file), ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
  const m: Module = { file, source, declared: new Map(), imported: new Map(), exported: new Map(), stars: [], onLoad: [], loadedSpecs: [] };
  const declare = (name: string, node: Node) => m.declared.set(name, [...(m.declared.get(name) ?? []), node]);
  const bound = (name: Node): string[] => (ts.isIdentifier(name) ? [name.text] : ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name) ? name.elements.flatMap((e) => (ts.isBindingElement(e) ? bound(e.name) : [])) : []);
  const own: Node[] = [];
  for (const node of source.statements) {
    const flags = ts.canHaveModifiers(node) ? (ts.getModifiers(node) ?? []).map((x) => x.kind) : [];
    const isExported = flags.includes(ts.SyntaxKind.ExportKeyword);
    if (ts.isImportDeclaration(node)) {
      const spec = (node.moduleSpecifier as import("typescript").StringLiteral).text;
      const clause = node.importClause;
      if (!clause) m.loadedSpecs.push(spec);
      if (!clause || clause.isTypeOnly) continue;
      if (clause.name) m.imported.set(clause.name.text, { spec, name: "default" });
      const named = clause.namedBindings;
      if (named && ts.isNamespaceImport(named)) m.imported.set(named.name.text, { spec, name: "*" });
      else for (const e of named?.elements ?? []) if (!e.isTypeOnly) m.imported.set(e.name.text, { spec, name: (e.propertyName ?? e.name).text });
    } else if (ts.isExportDeclaration(node)) {
      if (node.isTypeOnly) continue;
      const spec = (node.moduleSpecifier as import("typescript").StringLiteral | undefined)?.text;
      const clause = node.exportClause;
      if (!clause) m.stars.push(spec as string);
      else if (ts.isNamespaceExport(clause)) m.exported.set(clause.name.text, { spec: spec as string, name: "*" });
      else for (const e of clause.elements) m.exported.set(e.name.text, spec ? { spec, name: (e.propertyName ?? e.name).text } : (e.propertyName ?? e.name).text);
    } else if (ts.isExportAssignment(node)) {
      m.exported.set("default", node.expression);
      own.push(node.expression);
    } else if (ts.isVariableStatement(node) || ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isEnumDeclaration(node) || ts.isModuleDeclaration(node)) {
      /** 1つの const に並べた物は分ける。文ごと入れると、隣の部品を直しただけで変わったと言う */
      const parts: [Node, string[]][] = ts.isVariableStatement(node) ? node.declarationList.declarations.map((d) => [d, bound(d.name)]) : [[node, [node.name?.getText(source) ?? "default"]]];
      for (const [part, names] of parts) {
        for (const name of names) declare(name, part);
        if (isExported) for (const name of names) m.exported.set(flags.includes(ts.SyntaxKind.DefaultKeyword) ? "default" : name, name);
        own.push(part);
      }
    } else if (!ts.isInterfaceDeclaration(node) && !ts.isTypeAliasDeclaration(node)) {
      m.onLoad.push(node);
    }
  }
  const shared = (name: string) => m.imported.has(name) || m.declared.has(name);
  for (const node of own) {
    /** 呼んだ先が画面に何をするかは字で分からないので、使う場面が決まる定義でも全部の場面に入れる */
    if (runsOnLoad(ts, node, (n) => assigns(ts, n) || calls(ts, n)) || touchesShared(ts, node, shared)) m.onLoad.push(node);
  }
  return m;
};

class Undecided extends Error {}

/** 指した定義を、ファイルをまたいで集める */
const collector = (ts: Ts, base: string, modules: Map<string, Module>) => {
  const pieces = new Map<string, string[]>();
  const seen = new Set<string>();
  const once = (key: string) => !seen.has(key) && Boolean(seen.add(key));
  const load = (file: string) => {
    const m = modules.get(file) ?? parse(ts, file);
    modules.set(file, m);
    return m;
  };
  const target = (from: string, spec: string) => {
    const file = resolved(from, spec);
    if (!file) throw new Undecided(`${spec} が読み込めない`);
    return file;
  };
  const addFile = (file: string) => {
    pieces.set(relative(base, file), [textOf(file)]);
    if (file.endsWith(".css")) for (const [, spec] of textOf(file).matchAll(/@import\s+(?:url\()?\s*["'](\.[^"']+)["']/g)) addFile(target(file, spec));
  };
  const reach = (m: Module) => {
    if (!once(`load ${m.file}`)) return;
    for (const spec of m.loadedSpecs) {
      if (!spec.startsWith(".")) pieces.set(`${relative(base, m.file)} ${spec}`, [spec]);
      else if (CODE.test(target(m.file, spec))) reach(load(target(m.file, spec)));
      else addFile(target(m.file, spec));
    }
    for (const node of m.onLoad) visit(m, node);
  };
  const visit = (m: Module, node: Node) => {
    const key = `${relative(base, m.file)}:${String(node.pos).padStart(9, "0")}`;
    if (!once(key)) return;
    pieces.set(key, tokens(ts, node, m.source));
    const names = namesIn(ts, node);
    if (!names) throw new Undecided("読み込み先が、実行するまで決まらない");
    for (const name of names) use(m, name);
  };
  const use = (m: Module, name: string) => {
    for (const node of m.declared.get(name) ?? []) visit(m, node);
    const from = m.imported.get(name);
    if (!from) return;
    /** 名前と指す先の対応も残す。入れ替えても、定義の字は変わらないことがある */
    pieces.set(`${relative(base, m.file)} ${name}`, [from.spec, from.name]);
    follow(m, from);
  };
  const follow = (m: Module, { spec, name }: From) => {
    if (!spec.startsWith(".")) return void pieces.set(`${relative(base, m.file)} ${spec} ${name}`, [spec, name]);
    const file = target(m.file, spec);
    if (!CODE.test(file)) return addFile(file);
    if (name === "*") return whole(load(file));
    take(load(file), name);
  };
  const take = (m: Module, name: string) => {
    reach(m);
    const out = m.exported.get(name);
    if (typeof out === "string") pieces.set(`${relative(base, m.file)} export ${name}`, [out]);
    else if (out && "spec" in out) pieces.set(`${relative(base, m.file)} export ${name}`, [out.spec, out.name]);
    if (typeof out === "string") return use(m, out);
    if (out && "spec" in out) return follow(m, out);
    if (out) return visit(m, out);
    if (!m.stars.length) return whole(m);
    for (const spec of m.stars) {
      const from = load(target(m.file, spec));
      if (from.exported.has(name) || from.stars.length) take(from, name);
      else reach(from);
    }
  };
  /** どれを使うかが字で決まらないときは、見落とさないように全部を入れる */
  const whole = (m: Module) => {
    if (!once(`whole ${m.file}`)) return;
    reach(m);
    for (const node of m.source.statements) if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) visit(m, node);
    for (const name of m.imported.keys()) use(m, name);
    for (const from of m.exported.values()) if (typeof from === "object" && "spec" in from) follow(m, from);
    for (const spec of m.stars) whole(load(target(m.file, spec)));
  };
  /** 位置は並べるのにだけ使う。値に入れると、前の定義の字数が変わっただけで、後ろの場面が変わる */
  const sorted = () => [...pieces].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, text]) => [key.replace(/:\d+$/, ""), text]);
  return { load, reach, addFile, visit, take, sorted };
};

const unwrapped = (ts: Ts, node: Node | undefined): Node | undefined => (node && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) ? unwrapped(ts, node.expression) : node);
const initial = (ts: Ts, m: Module, name: string) => {
  const local = m.exported.get(name);
  if (typeof local !== "string") return undefined;
  const declared = m.declared.get(local)?.[0];
  return declared && ts.isVariableDeclaration(declared) && declared.name.getText(m.source) === local ? unwrapped(ts, declared.initializer) : undefined;
};

/** 数・文字・並び・表だけで書いた値。ほかの書き方は undefined */
const literal = (ts: Ts, node: Node | undefined): unknown => {
  const n = unwrapped(ts, node);
  if (!n) return undefined;
  if (ts.isNumericLiteral(n)) return Number(n.text);
  if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(n.operand)) return -Number(n.operand.text);
  if (ts.isStringLiteralLike(n)) return n.text;
  if (n.kind === ts.SyntaxKind.TrueKeyword || n.kind === ts.SyntaxKind.FalseKeyword) return n.kind === ts.SyntaxKind.TrueKeyword;
  if (n.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isArrayLiteralExpression(n)) {
    const values = n.elements.map((e) => literal(ts, e));
    return values.includes(undefined) ? undefined : values;
  }
  if (!ts.isObjectLiteralExpression(n)) return undefined;
  const entries = n.properties.map((p) => (ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name) ? [(p.name as import("typescript").Identifier).text, literal(ts, p.initializer)] : [undefined, undefined]));
  return entries.some(([, v]) => v === undefined) ? undefined : Object.fromEntries(entries);
};

type When = { line?: number; at?: number };
type Road = { labels: string[]; show: { scene: number; names?: number[] } & When; at: Record<string, number | null | ({ to: number | null } & When)>; dim?: number[]; glow?: Record<string, unknown> };
const ROAD_KEYS = ["labels", "show", "at", "dim", "glow"];

/** 全部を入れると、指した場面の道しるべを直しただけで全場面が変わるので、場面から見える状態を取り出す */
const roadAt = (road: Road, ids: number[], id: number) => {
  const here = ids.indexOf(id);
  const first = ids.indexOf(road.show.scene);
  /** 出始める場面が無いと絵を描けないので、場面を外せないように、変わったと言う */
  if (first < 0) return "出始める場面が無い";
  if (first > here) return "まだ出ていない";
  const moveOf = (scene: number) => {
    const m = road.at[scene];
    if (m === undefined) return null;
    const { to, line = 0, at = 0 } = m === null || typeof m === "number" ? { to: m } : m;
    return { to, line, at };
  };
  const entering = { pos: 0, card: false, seen: false, back: null as number[] | null };
  for (const scene of ids.slice(0, here)) {
    const move = moveOf(scene);
    if (!move) continue;
    if (move.to === null) {
      entering.card = false;
      continue;
    }
    /** 戻った跡は、次に進むまで後の場面にも残る */
    if (entering.card) entering.back = move.to < entering.pos ? [entering.pos, move.to] : null;
    Object.assign(entering, { pos: move.to, card: true, seen: true });
  }
  return {
    labels: road.labels,
    show: first === here ? road.show : "前から出ている",
    entering: { ...entering, dim: here > 0 && Boolean(road.dim?.includes(ids[here - 1])) },
    move: moveOf(id),
    dim: Boolean(road.dim?.includes(id)),
    glow: road.glow?.[id] ?? [],
  };
};

/** 場面の番号から、その場面の絵と道しるべの中身を返す */
const drawn = (film: string, base: string, ids: number[], typescriptFrom: string): ((id: number) => unknown) => {
  const { figures } = paths(film, base);
  /** 道しるべを読めないので、場面の並びも入れる。外した影響を見落とさない */
  const everything = () => {
    const all = wholeFiles(reachable(figures), base);
    return () => [all, ids];
  };
  let ts: Ts;
  try {
    ts = loadTypescript(typescriptFrom);
  } catch {
    return everything();
  }
  const modules = new Map<string, Module>();
  const linked = reachable(figures);
  const first = collector(ts, base, modules);
  const m = first.load(figures);
  const table = initial(ts, m, "figures");
  const keyOf = (p: import("typescript").ObjectLiteralElementLike) => (p.name && (ts.isNumericLiteral(p.name) || ts.isStringLiteral(p.name)) ? Number(p.name.text) : Number.NaN);
  if (!table || !ts.isObjectLiteralExpression(table) || table.properties.some((p) => Number.isNaN(keyOf(p)))) return everything();
  const value = literal(ts, initial(ts, m, "roadmap")) as Road | undefined;
  const road = value && Object.keys(value).every((k) => ROAD_KEYS.includes(k)) ? value : undefined;
  return (id) => {
    try {
      const c = collector(ts, base, modules);
      /** 足した CSS や文は、使う場面が1つでも画面の全部に効くので、つながる全ファイルの分を入れる */
      for (const file of linked) {
        if (CODE.test(file)) c.reach(c.load(file));
        else if (file.endsWith(".css")) c.addFile(file);
      }
      const own = table.properties.findLast((p) => keyOf(p) === id);
      if (own) c.visit(m, own);
      /** 字だけで読めない道しるべは、場面ごとに分けられないので、定義の全部を入れる */
      const unread = !road && (m.exported.has("roadmap") || m.stars.length > 0);
      if (unread) c.take(m, "roadmap");
      /** 読めない道しるべは、場面を外すと位置がずれても分からないので、場面の並びも入れる */
      return [c.sorted(), road ? roadAt(road, ids, id) : unread ? ids : null];
    } catch (e) {
      if (!(e instanceof Undecided)) throw e;
      return everything()();
    }
  };
};

/** 始まる時刻は入れない。前の場面の長さが変わっただけで、変わったと言わないため */
const shown = (film: string, base: string, { titleLines, length, lines, headline, subtext, images }: TimedScene) => {
  const { voice } = paths(film, base);
  return {
    titleLines,
    length,
    headline,
    subtext,
    lines: lines.map(({ caption, file, from, to }) => ({ caption, from, to, voice: sha(readFileSync(join(voice, file))) })),
    images: images.map(({ id, shows, file, license, credit }) => ({ id, shows, file, license, credit, bytes: sha(readFileSync(join(base, "public", file))) })),
  };
};

/** 値を作れない場面は null。書き出せた動画を、値のために失敗にしない */
export const sceneShas = (film: string, base = root, typescriptFrom = root) => {
  const { design, manifest } = paths(film, base);
  const plan = readJson<Design>(design);
  const ids = plan.scenes.map((s) => s.scene_id);
  const orNull = <T>(make: () => T) => {
    try {
      return make();
    } catch {
      return null;
    }
  };
  const common = orNull(() => {
    const locks = ["package.json", "pnpm-lock.yaml"].map((f) => join(base, f)).filter((f) => existsSync(f));
    const parts = join(base, "src/parts/FilmRoot.tsx");
    const order = cssOrder(
      [paths(film, base).figures, parts].filter((f) => existsSync(f)),
      base,
    );
    return { files: sha(JSON.stringify([order, wholeFiles([...reachable(parts), ...locks], base)])), figure: drawn(film, base, ids, typescriptFrom) };
  });
  const scenes = orNull(() => timeline(plan, readJson<Manifest>(manifest), FPS));
  return new Map(ids.map((id) => [id, orNull(() => (common && scenes ? sha(JSON.stringify([common.files, shown(film, base, scenes[ids.indexOf(id)]), common.figure(id)])) : null))]));
};

/** 絵のコードを読む部品がある所。作業フォルダに無ければ、元の作業フォルダの物を使う */
export const typescriptHome = (dir: string) =>
  [root, dir].find((home) => {
    try {
      loadTypescript(home);
      return true;
    } catch {
      return false;
    }
  });

/** 外すと頼まれて残った場面は、指していない場面と同じで、変えてはいけない */
export const pointedBy = (fixes: Fix[], left: number[]) => new Set(fixes.filter((f) => f.how !== "remove" || !left.includes(f.scene_id)).map((f) => f.scene_id));

/** 元の結果の値は使わない。値を返さない版の動画も元にできるように、両方を今の道具で計算する */
export const compared = (film: string, dir: string, fixes: Fix[], now = root) => {
  const home = typescriptHome(dir);
  const needed = [dir, now].flatMap((base) => [paths(film, base).design, paths(film, base).manifest]);
  if (!home || !needed.every((f) => existsSync(f))) return null;
  const [before, after] = [sceneShas(film, dir, home), sceneShas(film, now, home)];
  if ([...before.values(), ...after.values()].includes(null)) return null;
  const pointed = pointedBy(fixes, [...after.keys()]);
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter((id) => !pointed.has(id) && before.get(id) !== after.get(id)).sort((a, b) => a - b);
  return { before, after, changed };
};
