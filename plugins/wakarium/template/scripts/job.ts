/**
 * 注文の1件の作業。始める・失敗を伝える・様子（status.json）と結果（result.json）を書く。
 * どちらも作業フォルダの直下に置き、中の場所は作業フォルダからの相対で書く。頼んだプログラムが読む。
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Progress } from "./design.ts";
import { engineAt } from "./engine.ts";
import { isMain, paths, root, stop } from "./film.ts";
import { list, record } from "./gate.ts";
import { DEFAULT_SPEED, materialFaults, type Order, orderedVoice, orderText, parseOrder } from "./order.ts";

export const PHASES = ["reading", "script", "voice", "drawing", "rendering"] as const;
const PHASE_OF: Record<string, (typeof PHASES)[number]> = {
  job: "reading",
  design: "script",
  order: "script",
  viewer: "script",
  polish: "script",
  images: "script",
  "voice-choice": "voice",
  voice: "voice",
  "real-voice": "voice",
  readings: "voice",
  render: "rendering",
};
/** 使用量や時間の上限と強制終了は書けないので、result.json が無いことから頼んだ側が判断する */
export const FAILURES = { order_invalid: false, requirement_missing: true, voice_engine_down: true, voice_unavailable: false, material_insufficient: false, check_failed: true, too_large: true, internal: true };
export type Failure = keyof typeof FAILURES;
/** 使い手が道具に渡せる種類。order_invalid と too_large は、道具だけが見分ける */
const DECLARED: Failure[] = ["requirement_missing", "voice_engine_down", "voice_unavailable", "material_insufficient", "check_failed", "internal"];

export const STATUS = join(root, "status.json");
export const RESULT = join(root, "result.json");
const LOCK = join(root, "job.lock");

export const fileSha = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const textSha = (text: string | null) => (text === null ? null : createHash("sha256").update(text).digest("hex"));
/** 途中まで書けた JSON を読ませないように、別名で書いて改名する */
const writeAtomic = (path: string, value: unknown) => {
  const part = `${path}.${process.pid}.part`;
  writeFileSync(part, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(part, path);
};
const readOr = <T>(path: string): T | null => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

/**
 * 作業フォルダを使っている実行のプロセス。道具は1回ごとに終わるので、それを起こした Claude Code を持ち主にする。
 * 見つからなければ親のプロセス。
 */
const owner = () => {
  const told = Number(process.env.WAKARIUM_OWNER_PID);
  if (told > 1) return told;
  let pid = process.ppid;
  for (let i = 0; i < 8 && pid > 1; i++) {
    const [parent, ...command] = execFileSync("ps", ["-o", "ppid=,comm=", "-p", String(pid)], { encoding: "utf8" })
      .trim()
      .split(/\s+/);
    if (basename(command.join(" ")) === "claude") return pid;
    pid = Number(parent);
  }
  return process.ppid;
};
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};
const holder = () => readOr<{ pid: number }>(LOCK)?.pid;
const heldByOther = (mine: number) => {
  const pid = holder();
  return pid !== undefined && pid !== mine && alive(pid) ? pid : null;
};
/** 同じ作業フォルダを、2つの実行で同時に書かない。前の持ち主が終わっていれば引き継ぐ */
export const hold = () => {
  const mine = owner();
  const body = JSON.stringify({ pid: mine, at: new Date().toISOString() });
  try {
    writeFileSync(LOCK, body, { flag: "wx" });
  } catch {
    const other = heldByOther(mine);
    if (other) stop(`この作業フォルダは、ほかの実行（プロセス ${other}）が使っている\n次: その実行が終わるのを待つか、別の作業フォルダを使う`, 2, "internal");
    writeFileSync(LOCK, body);
  }
};
export const release = () => {
  if (holder() === owner()) rmSync(LOCK, { force: true });
};

type Status = { version: 1; order_id: string | null; order_sha: string | null; film: string; step: string; done: string[]; scenes_total: number | null; scenes_done: number | null; updated_at: string };

const orderId = () => {
  const given = parseOrder(orderText() ?? "").given as { order_id?: unknown } | null;
  return typeof given?.order_id === "string" ? given.order_id : null;
};

/** 1場面1ファイル（SceneNN.tsx）の数で数える。絵の段を過ぎたら、まとめて書いた絵でも全部済み */
const drawn = (film: string, all: boolean) => {
  const { src, design } = paths(film);
  const scenes = readOr<{ scenes?: { scene_id: number }[] }>(design)?.scenes;
  if (!Array.isArray(scenes)) return { scenes_total: null, scenes_done: null };
  const done = scenes.filter((s) => existsSync(join(src, `Scene${String(s.scene_id).padStart(2, "0")}.tsx`)));
  return { scenes_total: scenes.length, scenes_done: all ? scenes.length : done.length };
};

/** 作業を始めたときの注文。始めた記録が無ければ undefined */
const startedWith = (film: string) => readOr<Progress>(paths(film).progress)?.job?.sha;

/** 注文の作業を始めたフォルダだけに書く。ほかの実行が使っている間は、上書きしない */
export const writeStatus = (film: string, phase?: (typeof PHASES)[number]) => {
  /** 注文が変わった後は、始め直すまで、前の注文の様子を残す */
  if (orderText() === null || startedWith(film) !== textSha(orderText()) || heldByOther(owner())) return;
  const key = phase ? null : (list(film).first?.key ?? null);
  const step = phase ?? (key === null ? "rendering" : key === "design" && !existsSync(paths(film).design) ? "reading" : (PHASE_OF[key] ?? "drawing"));
  const done = !phase && key === null ? [...PHASES] : PHASES.slice(0, PHASES.indexOf(step));
  const status: Status = { version: 1, order_id: orderId(), order_sha: textSha(orderText()), film, step, done, ...drawn(film, step === "rendering"), updated_at: new Date().toISOString() };
  writeAtomic(STATUS, status);
};

const emptied = { design_sha: null, video: null, title_card: null, used: null, decisions: null, differences: null, scenes: null };
export const writeResult = (body: Record<string, unknown>) => writeAtomic(RESULT, { version: 1, order_id: orderId(), order_sha: textSha(orderText()), ...body });
export const failure = (kind: Failure, message: string, field: string | null = null) => {
  writeResult({ outcome: "failed", ...emptied, unchecked: [], error: { kind, field, message, resumable: FAILURES[kind] } });
  release();
};

/** 注文が変わったら、台本から後は全部作り直す。前の物は、消さずに previous/ へ移す */
const setAside = (film: string, used: string) => {
  const { src, voice, mp4, poster, made, still } = paths(film);
  const to = join(root, "previous", `${film}-${used.slice(0, 8)}-${Date.now()}`);
  mkdirSync(to, { recursive: true });
  const kept = ["brief.md", "facts.md"].map((f) => join(src, f));
  const inSrc = existsSync(src) ? readdirSync(src).map((f) => join(src, f)) : [];
  for (const path of [...inSrc, voice, mp4, poster, made, still, join(root, "out", `${film}-scenes`)]) if (existsSync(path) && !kept.includes(path)) renameSync(path, join(to, path === voice ? "voice" : basename(path)));
};

const start = async (film: string) => {
  const text = orderText();
  if (text === null) stop("注文が渡されていない（環境変数 WAKARIUM_ORDER）", 2, "order_invalid");
  hold();
  const fail = (kind: Failure, message: string, field: string | null = null): never => {
    failure(kind, message, field);
    console.log(JSON.stringify({ ok: false, error: { kind, field, message } }));
    process.exit(1);
  };
  const sha = textSha(text) as string;
  const done = readOr<{ outcome: string; order_sha: string }>(RESULT);
  const finished = done?.outcome === "made" && done.order_sha === sha;
  if (!finished) rmSync(RESULT, { force: true });
  const { given, wrong } = parseOrder(text);
  if (wrong.length) fail("order_invalid", wrong.map((w) => w.message).join("、"), wrong[0].field);
  const order = given as Order;
  const [lost] = materialFaults(order);
  if (lost) fail("order_invalid", lost.message, lost.field);

  /** 注文に誤りがあるうちは、前に作った物に手を付けない */
  const engine = engineAt();
  const down = (e: Error) => fail("voice_engine_down", e.message);
  const found = orderedVoice(order, await engine.voices().catch(down));
  if (!found) fail("voice_unavailable", "注文の声の番号と名前の組が、エンジンの一覧に無い", "voice");
  const voice = { speaker: (found as { speaker: string }).speaker, speed: order.speed ?? DEFAULT_SPEED, engine: await engine.name().catch(down) };

  const before = readOr<Status>(STATUS);
  const used = before && (startedWith(before.film) ?? before.order_sha);
  if (before && used && used !== sha) setAside(before.film, used);
  const { src } = paths(film);
  mkdirSync(src, { recursive: true });
  /** 速さで場面の長さの検査が変わるので、台本を書く前に決めて測る。check-design.ts --fill が設計図へ写す */
  const path = join(src, "voice.json");
  const kept = readOr<typeof voice>(path);
  /** 測り直すと値が少し揺れ、続きからのたびに場面の秒が変わる。同じ声なら、前の値を使う */
  if (kept?.speaker !== voice.speaker || kept.speed !== voice.speed || kept.engine !== voice.engine) writeFileSync(path, `${JSON.stringify({ ...voice, beats_per_sec: await engine.pace(voice).catch(down) })}\n`);
  writeFileSync(join(src, "banned.txt"), (order.avoid ?? []).map((w) => `${w}\n`).join(""));
  record(film, "job", { at: new Date().toISOString(), sha });
  writeStatus(film);
  console.log(JSON.stringify({ ok: true, film, order_id: order.order_id, material_dir: order.material_dir, finished }));
};

if (isMain(import.meta.filename)) {
  const [act, film, kind, file] = process.argv.slice(2);
  const usage = `使い方:
  node scripts/job.ts start <動画の名前>                         注文（WAKARIUM_ORDER）の作業を始める・続ける
  node scripts/job.ts fail <動画の名前> <種類> <理由のファイル>   作れないと決めて、result.json に残す
  種類: ${DECLARED.join("・")}`;
  if (!film || !/^[\w-]+$/.test(film)) stop(usage);
  if (act === "start") await start(film);
  else if (act === "fail") {
    if (!DECLARED.includes(kind as Failure) || !file || !existsSync(file)) stop(usage);
    if (orderText() === null) stop("注文が渡されていない（環境変数 WAKARIUM_ORDER）", 2, "order_invalid");
    hold();
    writeStatus(film);
    failure(kind as Failure, readFileSync(file, "utf8").trim());
    console.log(`失敗を残した: ${kind} → ${RESULT}`);
  } else stop(usage);
}
