/** 直しの作業フォルダを作る。job.ts の start は新しい注文の順番を持つので、写すのと外すのは分ける */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { FPS } from "../src/parts/timeline.ts";
import type { Design, Progress } from "./design.ts";
import { filesIn, paths, readJson, root, scenesOf, writeWhole } from "./film.ts";
import { orderSha } from "./gate.ts";
import type { Decision, Difference } from "./order.ts";
import { type Drawing, draw, movedScenes } from "./pictures.ts";
import { sceneShas } from "./scene-sha.ts";

/** 道具（scripts/*.ts）は今の版を使うので、scripts からは、配った部品の控えだけを写す */
const FILES = ["scripts/shipped.json", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "remotion.config.ts", "tsconfig.json"];
const CARRIED = ["voice", "viewer", "polish", "readings", "images"] as const;

/** 同じ中身は書かない。道具が読み込む timeline.ts が書きかけになると、始め直せなくなる */
const copy = (from: string, to: string) => {
  const bytes = readFileSync(from);
  if (existsSync(to) && readFileSync(to).equals(bytes)) return;
  mkdirSync(dirname(to), { recursive: true });
  writeWhole(to, bytes);
};
const shared = (base: string) =>
  filesIn(join(base, "src"))
    .filter((f) => relative(join(base, "src"), f).split(sep)[0] !== "films")
    .map((f) => relative(base, f));

/** 元の作業フォルダは読むだけ。元に無い部品が残ると、書き出しに使う物が元と違ってしまうので、よける */
export const copyBase = (film: string, dir: string) => {
  const there = paths(film, dir);
  const files = [...shared(dir), ...[there.src, there.voice, there.images].flatMap(filesIn).map((f) => relative(dir, f)), ...FILES.filter((f) => existsSync(join(dir, f)))];
  const skipped = relative(dir, there.progress);
  for (const f of files) if (f !== skipped) copy(join(dir, f), join(root, f));
  const aside = join(root, "previous", `parts-${Date.now()}`);
  for (const f of shared(root).filter((f) => !files.includes(f))) {
    mkdirSync(dirname(join(aside, f)), { recursive: true });
    renameSync(join(root, f), join(aside, f));
  }
};

const write = (path: string, value: unknown) => writeWhole(path, `${JSON.stringify(value, null, 2)}\n`);

/** 引き継ぐ記録は、確かめた中身の値を持つので、直して変われば手順がやり直しを求める。題とコマは引き継がない */
export const carry = (film: string, dir: string, pointed: number[]) => {
  const { src, decisions, progress } = paths(film);
  const from = paths(film, dir).progress;
  const said: Progress = existsSync(from) ? readJson<Progress>(from) : {};
  write(decisions, []);
  write(join(src, "differences.json"), []);
  write(progress, { job: { pointed }, ...Object.fromEntries(CARRIED.flatMap((k) => (said[k] ? [[k, { ...said[k], order: orderSha() }]] : []))) });
};

const without = (plan: Design, id: number, seconds: number) => {
  const others = (ids: number[] = []) => ids.filter((n) => n !== id);
  plan.scenes = plan.scenes.filter((s) => s.scene_id !== id);
  for (const p of plan.images ?? []) p.scene_ids = others(p.scene_ids);
  for (const q of plan.audit.questions) q.scene_ids = others(q.scene_ids);
  for (const i of plan.audit.include ?? []) i.scene_ids = others(i.scene_ids);
  for (const k of (plan.audit.names ?? []).flatMap((n) => n.skip ?? [])) k.scene_ids = others(k.scene_ids);
  plan.audit.terms = plan.audit.terms.filter((t) => t.scene_id !== id);
  const { target_sec } = plan.meta;
  if (target_sec) target_sec[0] = Math.max(1, Math.round((target_sec[0] - seconds) * 10) / 10);
};

/** コードに出ない違い（始まる時刻を出す絵など）は、書き出しの最後でなく、外す前に絵で見つける */
const drawnDifferently = (film: string, original: Drawing, browser: string) => {
  try {
    const now = draw(film, root, browser);
    const left = new Set(now.scenes.map((s) => s.id));
    const moved = movedScenes(original, now, new Set(original.scenes.map((s) => s.id).filter((id) => !left.has(id))));
    return moved.length ? `外すと、残りの場面${moved.join("・")}の絵が変わる` : null;
  } catch (e) {
    return `外すと、絵を描けなくなる: ${(e as Error).message}`;
  }
};

/** 外せないわけ。外せたときは null で、設計図は外した物になっている */
const tryRemove = (film: string, id: number, typescriptFrom: string, original: Drawing, browser: string) => {
  const { design } = paths(film);
  const plan = readJson<Design>(design);
  const before = sceneShas(film, root, typescriptFrom);
  /** 長さの下限は声を入れた秒でも照らすので、見積もりと声の長いほうを引く */
  const voiced = (scenesOf(film).find((s) => s.id === id)?.length ?? 0) / FPS;
  const estimated = plan.scenes.find((s) => s.scene_id === id)?.duration_sec ?? 0;
  without(plan, id, Math.ceil(Math.max(voiced, estimated) * 10) / 10);
  write(design, plan);
  const checked = spawnSync(process.execPath, [join(root, "scripts/check-design.ts"), "--fill", design], { encoding: "utf8" });
  if (checked.status !== 0) {
    const faults = checked.stdout.split("\n").filter((l) => l.startsWith("  ") && !l.trim().startsWith("知らせ"));
    return faults.map((l) => l.trim()).join("、") || checked.stderr.trim();
  }
  const moved = [...sceneShas(film, root, typescriptFrom)].filter(([n, value]) => value === null || value !== before.get(n)).map(([n]) => n);
  return moved.length ? `外すと、残りの場面${moved.join("・")}の絵か道しるべが変わる` : drawnDifferently(film, original, browser);
};

/** まとめて外すと、どの場面が決まりを壊すか言えないので、1つずつ外す */
export const removeScenes = (film: string, ids: number[], typescriptFrom: string, browser: string) => {
  if (!ids.length) return;
  const original = draw(film, root, browser);
  const { src, design, decisions } = paths(film);
  const decided: Decision[] = [];
  const differences: Difference[] = [];
  const least = readJson<Design>(design).meta.target_sec?.[0];
  for (const id of ids) {
    const kept = readFileSync(design, "utf8");
    const why = tryRemove(film, id, typescriptFrom, original, browser);
    const field = `fixes.${id}.remove`;
    if (why === null) decided.push({ field, value: "外した", why: "直しの注文で頼まれた" });
    else {
      writeWhole(design, kept);
      differences.push({ field, ref: id, asked: `場面${id}を外す`, did: "外さなかった", why });
    }
  }
  const now = readJson<Design>(design).meta.target_sec?.[0];
  if (now !== least) decided.push({ field: "length", value: `下限 ${now}秒`, why: "場面を外した分だけ、頼まれた長さの下限を下げた" });
  write(decisions, decided);
  write(join(src, "differences.json"), differences);
};
