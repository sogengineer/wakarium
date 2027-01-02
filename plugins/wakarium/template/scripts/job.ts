/**
 * 注文の1件の作業。始める・失敗を伝える・様子（status.json）と結果（result.json）を書く。
 * どちらも作業フォルダの直下に置き、中の場所は作業フォルダからの相対で書く。頼んだプログラムが読む。
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Design, Made, Progress } from "./design.ts";
import { engineAt } from "./engine.ts";
import { filesIn, isMain, paths, readJson, root, stop, within, writeWhole } from "./film.ts";
import { comparedBefore, inputsOf, list, RESULT, record, rendered, sameAsMade } from "./gate.ts";
import { baseDir, baseOf, DEFAULT_SPEED, type Difference, type Fix, isRevision, materialFaults, type Order, orderedVoice, orderText, parseOrder, type ReviseOrder, titleTiming } from "./order.ts";
import { carry, copyBase, removeScenes } from "./revise.ts";
import { changedInData } from "./scene-sha.ts";
import { findBrowser } from "./stage.ts";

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
const LOCK = join(root, "job.lock");

const textSha = (text: string | null) => (text === null ? null : createHash("sha256").update(text).digest("hex"));
const writeAtomic = (path: string, value: unknown) => writeWhole(path, `${JSON.stringify(value, null, 2)}\n`);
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
type Lock = { pid?: number; started?: string; at?: string };
/** 番号は使い回されるので、開始時刻と合わせて、同じプロセスかを見る。読めなければ undefined */
const startedAt = (pid: number) => {
  try {
    return execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { env: { ...process.env, LC_ALL: "C", TZ: "UTC" }, encoding: "utf8" }).trim() || undefined;
  } catch {
    return undefined;
  }
};
const alive = ({ pid, started }: Lock) => {
  if (!pid || pid <= 1) return false;
  try {
    process.kill(pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EPERM") return false;
  }
  const now = started ? startedAt(pid) : undefined;
  return now === undefined || now === started;
};
const mineIs = (lock: Lock, me: Lock) => lock.pid === me.pid && (!lock.started || !me.started || lock.started === me.started);
const myself = (): Lock => {
  const pid = owner();
  return { pid, started: startedAt(pid) };
};
const textOf = (path: string) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};
const lockIn = (text: string | null): Lock => {
  try {
    return JSON.parse(text ?? "") ?? {};
  } catch {
    return {};
  }
};
/** 中身ごと1度に作る。先にあれば false。作ってから書くと、空の物を読んだ相手が、持ち主なしと見る */
const create = (from: string, to: string) => {
  try {
    linkSync(from, to);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    return false;
  }
};
const heldByOther = (me: Lock) => {
  const lock = lockIn(textOf(LOCK));
  return !mineIs(lock, me) && alive(lock) ? lock.pid : null;
};

/** フォルダとファイルの実体。リンクはたどるので、名前が違っても同じ物は同じ値になる */
const entitiesIn = (top: string) => {
  const found = new Set<string>();
  const visit = (path: string) => {
    let is: ReturnType<typeof statSync>;
    try {
      is = statSync(path);
    } catch {
      return;
    }
    const key = `${is.dev}:${is.ino}`;
    if (found.has(key)) return;
    found.add(key);
    if (is.isDirectory()) for (const name of readdirSync(path)) if (name !== "node_modules") visit(join(path, name));
  };
  visit(top);
  return found;
};

/** 元の中で動くか、出力先などを元と共有していると、元を書き換える。何も書かずに断る */
const refuseInBase = () => {
  const dir = baseDir();
  if (dir === null) return;
  let message = "作業フォルダが、元の作業フォルダと同じか、その中にある。別の新しいフォルダで始める";
  if (!within(dir, root)) {
    const theirs = entitiesIn(dir);
    /** 元を中に含むフォルダは、下の checkBase が理由を残して断るので、元の中身までは降りない */
    const shared = within(root, dir) ? false : [...entitiesIn(root)].some((e) => theirs.has(e));
    if (!shared) return;
    message = "作業フォルダのフォルダかファイルが、元の作業フォルダの物とリンクでつながっている。別の新しいフォルダで始める";
  }
  const error = { kind: "order_invalid", field: "base.project_dir", message };
  console.log(JSON.stringify({ ok: false, error }));
  process.exit(1);
};

/**
 * 同じ作業フォルダを、2つの実行で同時に書かない。前の持ち主が終わっていれば引き継ぐ。
 * 引き継ぎは、古い lock の中身ごとに1つしか作れない権利を取った物だけがする。
 */
export const hold = () => {
  refuseInBase();
  const me = myself();
  const mine = `${LOCK}.${process.pid}.part`;
  writeFileSync(mine, JSON.stringify({ ...me, at: new Date().toISOString() }));
  const refuse = (pid?: number): never => {
    rmSync(mine, { force: true });
    return stop(`この作業フォルダは、ほかの実行（プロセス ${pid}）が使っている\n次: その実行が終わるのを待つか、別の作業フォルダを使う`, 2, "internal");
  };
  const claims = () => readdirSync(root).filter((f) => f.startsWith("job.lock.after-"));
  while (!create(mine, LOCK)) {
    const seen = textOf(LOCK);
    if (seen === null) continue;
    const holder = lockIn(seen);
    if (mineIs(holder, me)) break;
    if (alive(holder)) refuse(holder.pid);
    let key = textSha(seen) as string;
    let claim = `${LOCK}.after-${key.slice(0, 16)}`;
    /** 権利を取った所で落ちた実行があれば、その次の権利を取り合う */
    while (!create(mine, claim)) {
      const text = textOf(claim);
      if (text === null) break;
      const other = lockIn(text);
      if (!mineIs(other, me) && alive(other)) refuse(other.pid);
      key = textSha(key + text) as string;
      claim = `${LOCK}.after-${key.slice(0, 16)}`;
    }
    /** 権利を取る前に、ほかが引き継ぎ終えていれば、lock はもう別の中身 */
    if (textOf(LOCK) !== seen) {
      rmSync(claim, { force: true });
      continue;
    }
    renameSync(mine, LOCK);
    for (const f of claims()) rmSync(join(root, f), { force: true });
    return;
  }
  rmSync(mine, { force: true });
};
export const release = () => {
  if (mineIs(lockIn(textOf(LOCK)), myself())) rmSync(LOCK, { force: true });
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
  if (orderText() === null || startedWith(film) !== textSha(orderText()) || heldByOther(myself())) return;
  const key = phase ? null : (list(film).first?.key ?? null);
  const step = phase ?? (key === null ? "rendering" : key === "design" && !existsSync(paths(film).design) ? "reading" : (PHASE_OF[key] ?? "drawing"));
  const done = !phase && key === null ? [...PHASES] : PHASES.slice(0, PHASES.indexOf(step));
  const status: Status = { version: 1, order_id: orderId(), order_sha: textSha(orderText()), film, step, done, ...drawn(film, step === "rendering"), updated_at: new Date().toISOString() };
  writeAtomic(STATUS, status);
};

const emptied = { design_sha: null, video: null, title_card: null, used: null, decisions: null, differences: null, scenes: null };
export const writeResult = (body: Record<string, unknown>) => writeAtomic(RESULT, { version: 1, order_id: orderId(), order_sha: textSha(orderText()), ...body });
/** いまの中身の絵を比べる前に止まったら、描かずに分かる違いだけを言う。何も分からなければ null */
const changedIn = (film: string, dir: string, fixes: Fix[]) => {
  try {
    const compared = comparedBefore(film)?.changed;
    if (compared) return compared;
  } catch {}
  const told = changedInData(film, dir, root, fixes);
  return told.length ? told : null;
};

/** 番号はエージェントの申告にせず、道具が元と今の中身から出す */
const changedNow = () => {
  const { given, wrong } = parseOrder(orderText() ?? "");
  if (wrong.length || !isRevision(given)) return {};
  try {
    const { found } = baseOf(given);
    const started = found && startedWith(found.film) === textSha(orderText());
    return { changed_scenes: started ? changedIn(found.film, given.base.project_dir, given.fixes) : null };
  } catch {
    return { changed_scenes: null };
  }
};
export const failure = (kind: Failure, message: string, field: string | null = null) => {
  writeResult({ outcome: "failed", ...emptied, ...changedNow(), unchecked: [], error: { kind, field, message, resumable: FAILURES[kind] } });
  release();
};

/** 注文が変わったら、題材と事実の表から全部作り直す。前の物は、消さずに previous/ へ移す */
const setAside = (film: string, used: string, withImages = false) => {
  const { src, voice, images, mp4, poster, made, still } = paths(film);
  const to = join(root, "previous", `${film}-${used.slice(0, 8)}-${Date.now()}`);
  mkdirSync(to, { recursive: true });
  const inSrc = existsSync(src) ? readdirSync(src).map((f) => join(src, f)) : [];
  const named = (path: string) => (path === voice ? "voice" : path === images ? "images" : basename(path));
  for (const path of [...inSrc, voice, ...(withImages ? [images] : []), mp4, poster, made, still, join(root, "out", `${film}-scenes`)]) if (existsSync(path)) renameSync(path, join(to, named(path)));
};

/** 手で書いた JSON が壊れていると、様子を数えられない。結果や開始の返事は、それで止めない */
const tryStatus = (film: string) => {
  try {
    writeStatus(film);
  } catch (e) {
    console.error(`status.json を更新できない: ${(e as Error).message}`);
  }
};

type Fail = (kind: Failure, message: string, field?: string | null) => never;

/** 直しの元を、声のエンジンを呼ばず、何も写さないうちに確かめる */
const checkBase = (film: string, order: ReviseOrder, fail: Fail) => {
  const { wrong, found } = baseOf(order);
  if (!found) return fail("order_invalid", wrong.map((w) => w.message).join("、"), wrong[0].field);
  const dir = order.base.project_dir;
  const no = (message: string) => fail("order_invalid", message, "base.project_dir");
  if (within(root, dir)) no("元の作業フォルダが、作業フォルダの中にある。別の場所の新しいフォルダで始める");
  if (film !== found.film) no(`直しでは、動画の名前を元と同じ「${found.film}」にする`);
  const counting = (base: string) => textOf(join(base, "src/parts/timeline.ts"));
  if (counting(dir) !== counting(root)) no("作った時と秒の数え方が違う。新しい注文にする");
  if (!sameAsMade(film, dir)) no("元の動画を書き出した後に、設計図か声か絵のコードか描画の設定か部品の版が変わっている");
  /** 道具の引数には元の中を指せないので、写してから確かめる */
  const copied = mkdtempSync(join(tmpdir(), "film-base-"));
  cpSync(paths(film, dir).src, copied, { recursive: true });
  const checked = spawnSync(process.execPath, [join(root, "scripts/check-design.ts"), join(copied, "design.json")], { encoding: "utf8" });
  rmSync(copied, { recursive: true, force: true });
  if (checked.status !== 0) no(`元の動画が、今の決まりに合わない。新しい注文にする\n${(checked.stdout + checked.stderr).trim()}`);
};

const setAsideOthers = (sha: string) => {
  const before = readOr<Status>(STATUS);
  const used = before && (startedWith(before.film) ?? before.order_sha);
  if (before && used && used !== sha) setAside(before.film, used);
};

/** 直しの作業を始める。job の記録を最後に書くので、途中で止まれば、次は初めから写し直す */
const startRevision = (film: string, given: ReviseOrder, sha: string, finished: boolean, fail: Fail) => {
  checkBase(film, given, fail);
  const { fixes } = given;
  const dir = given.base.project_dir;
  const removals = fixes.filter((f) => f.how === "remove").map((f) => f.scene_id);
  const { src, voice, images, design, progress } = paths(film);
  if (startedWith(film) !== sha) {
    const pointed = fixes.filter((f) => f.how !== "remove").map((f) => f.scene_id);
    const browser = findBrowser();
    if (removals.length && !(browser && existsSync(join(root, "node_modules/.bin/remotion")))) return fail("requirement_missing", "場面を外すには、絵を描く部品とブラウザが要る。このフォルダで pnpm install をし、FILM_BROWSER を渡して、もう一度始める");
    /** 作ってよい声は元の設計図で決める。直した設計図で決めると、文を移すだけで作り直せる */
    const locked = readJson<Design>(paths(film, dir).design)
      .scenes.filter((s) => !pointed.includes(s.scene_id))
      .flatMap((s) => s.lines.map((l) => l.line_id));
    const started = { pointed, locked };
    setAsideOthers(sha);
    if ([src, voice, images].some((d) => filesIn(d).length)) setAside(film, sha, true);
    /** 声の道具は注文を読まずにこれを見る。写す途中で止まっても、指していない場面の声は作り直せない */
    mkdirSync(src, { recursive: true });
    writeAtomic(progress, { job: started });
    copyBase(film, dir);
    if (inputsOf(film) !== readOr<Made>(paths(film, dir).made)?.inputs) return fail("order_invalid", "写した物が、元の動画を書き出した時の物と違う", "base.project_dir");
    carry(film, dir, started);
    try {
      removeScenes(film, removals, browser as string);
    } catch (e) {
      return fail("internal", (e as Error).message);
    }
    record(film, "job", { at: new Date().toISOString(), sha, ...started });
  }
  tryStatus(film);
  const scenes = readOr<Design>(design)?.scenes ?? [];
  const said = readOr<Difference[]>(join(src, "differences.json")) ?? [];
  const revise = {
    fixes,
    removed: removals.filter((id) => !scenes.some((s) => s.scene_id === id)),
    not_removed: said.filter((d) => d.field === `fixes.${d.ref}.remove`).map((d) => ({ scene_id: d.ref, why: d.why })),
  };
  console.log(JSON.stringify({ ok: true, film, order_id: given.order_id, material_dir: null, finished, revise }));
};

const start = async (film: string) => {
  const text = orderText();
  if (text === null) stop("注文が渡されていない（環境変数 WAKARIUM_ORDER）", 2, "order_invalid");
  hold();
  const fail: Fail = (kind, message, field = null) => {
    failure(kind, message, field);
    console.log(JSON.stringify({ ok: false, error: { kind, field, message } }));
    process.exit(1);
  };
  const sha = textSha(text) as string;
  const finished = rendered(film);
  if (!finished) rmSync(RESULT, { force: true });
  const { given, wrong } = parseOrder(text);
  if (wrong.length) fail("order_invalid", wrong.map((w) => w.message).join("、"), wrong[0].field);
  if (isRevision(given)) return startRevision(film, given, sha, finished, fail);
  const order = given as Order;
  const [lost] = materialFaults(order);
  if (lost) fail("order_invalid", lost.message, lost.field);

  /** 注文に誤りがあるうちは、前に作った物に手を付けない */
  const engine = engineAt();
  const down = (e: Error) => fail("voice_engine_down", e.message);
  const found = orderedVoice(order, await engine.voices().catch(down));
  if (!found) fail("voice_unavailable", "注文の声の番号と名前の組が、エンジンの一覧に無い", "voice");
  const voice = { speaker: (found as { speaker: string }).speaker, speed: order.speed ?? DEFAULT_SPEED, engine: await engine.name().catch(down) };

  /** 速さで場面の長さの検査が変わるので、台本を書く前に決めて測る。check-design.ts --fill が設計図へ写す */
  const path = join(paths(film).src, "voice.json");
  const kept = readOr<typeof voice & { beats_per_sec: number }>(path);
  /** 測り直すと値が少し揺れ、続きからのたびに場面の秒が変わる。同じ声なら、前の値を使う */
  const same = kept?.speaker === voice.speaker && kept.speed === voice.speed && kept.engine === voice.engine;
  const pace = same ? kept.beats_per_sec : await engine.pace(voice).catch(down);
  const slow = order.title === null ? null : titleTiming(order.title, pace).fault;
  if (slow) fail("order_invalid", slow, "title");

  setAsideOthers(sha);
  const { src } = paths(film);
  mkdirSync(src, { recursive: true });
  if (!same || !existsSync(path)) writeFileSync(path, `${JSON.stringify({ ...voice, beats_per_sec: pace })}\n`);
  writeFileSync(join(src, "banned.txt"), (order.avoid ?? []).map((w) => `${w}\n`).join(""));
  record(film, "job", { at: new Date().toISOString(), sha });
  tryStatus(film);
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
    failure(kind as Failure, readFileSync(file, "utf8").trim());
    console.log(`失敗を残した: ${kind} → ${RESULT}`);
    tryStatus(film);
  } else stop(usage);
}
