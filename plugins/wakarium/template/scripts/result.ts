/** 書き出した後の、注文の result.json の中身を作る。値は道具が残した物から取る */
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { FPS } from "../src/parts/timeline.ts";
import type { Design } from "./design.ts";
import { paths, readJson, root, scenesOf } from "./film.ts";
import { fileSha, readProgress } from "./gate.ts";
import { DEFAULT_SPEED, type Decision, delegated, type Order } from "./order.ts";
import { compared, sceneShas } from "./scene-sha.ts";

/** 道具が確かめられないことは、毎回そのまま伝える */
const ALWAYS_UNCHECKED = ["声の聞こえ方（アクセント・間・音量・自然さ）", "必ず入れること・伝えたいこと・具体例・ほかの注文が、意味として言えているか", "事実の表が、材料のとおりか", "絵が声と合っているか（機械は、はみ出しと重なりだけを見る）"];

const REVISED_UNCHECKED = "声の大きさは1本全体でそろえ直し、MP4 も圧縮し直すので、指していない場面の音量と画質がわずかに違うことがある";

/** from は、MP4 を作った中身がある所。直しは固めた写しを渡し、後の書き換えを結果に混ぜない */
export const madeResult = (film: string, order: Order, seconds: number, run: (cmd: string, args: string[]) => unknown, from = root) => {
  const { src, mp4, poster } = paths(film);
  const { design } = paths(film, from);
  const plan = readJson<Design>(design);
  const local = (path: string) => relative(root, path);
  const list = <T>(name: string): T[] => (existsSync(join(src, name)) ? readJson<T[]>(join(src, name)) : []);
  const { voice } = readProgress(film);
  const spoken = plan.meta.voice;
  const speed = order.speed ?? DEFAULT_SPEED;

  const chosen = list<Decision>("decisions.json");
  const decisions = [
    ...delegated(order, plan).flatMap((field) => chosen.filter((d) => d.field === field && (field !== "title" || d.value === plan.meta.title)).slice(-1)),
    ...(order.voice ? [] : [{ field: "voice", value: voice?.name ?? "", why: "注文が無指定なので、エンジンの一覧の初めの声" }]),
    ...(order.speed === null ? [{ field: "speed", value: String(speed), why: "注文が無指定なので、ふだんの速さ" }] : []),
  ];

  const stills = join(root, "out", `${film}-scenes`);
  mkdirSync(stills, { recursive: true });
  const shas = sceneShas(film, from);
  const scenes = scenesOf(film, from).map((timed) => {
    const scene = plan.scenes.find((s) => s.scene_id === timed.id) as Design["scenes"][number];
    const two = String(timed.id).padStart(2, "0");
    const still = join(stills, `s${two}.jpg`);
    run("ffmpeg", ["-v", "error", "-y", "-ss", String((timed.from + timed.length - 2) / FPS), "-i", mp4, "-frames:v", "1", "-q:v", "3", still]);
    return {
      scene_id: timed.id,
      role: scene.role,
      start_sec: Number((timed.from / FPS).toFixed(2)),
      end_sec: Number(((timed.from + timed.length) / FPS).toFixed(2)),
      caption: scene.lines.map((l) => l.caption).join(""),
      headline: scene.on_screen_text.headline,
      still: local(still),
      content_sha: shas.get(timed.id) ?? null,
    };
  });
  const revised = order.revise;
  const unread = scenes.filter((s) => s.content_sha === null).map((s) => s.scene_id);

  return {
    outcome: "made",
    design_sha: fileSha(design),
    video: { path: local(mp4), sha256: fileSha(mp4), bytes: statSync(mp4).size, seconds: Number(seconds.toFixed(2)) },
    title_card: { path: local(poster) },
    used: { title: plan.meta.title, voice: { speaker: spoken?.speaker, name: voice?.name ?? null, engine: spoken?.engine, license: voice?.license ?? null }, speed },
    decisions,
    differences: list("differences.json"),
    scenes,
    ...(revised ? { changed_scenes: compared(film, revised.project_dir, revised.fixes, from)?.changed ?? null } : {}),
    unchecked: [...ALWAYS_UNCHECKED, ...(revised ? [REVISED_UNCHECKED] : []), ...(unread.length ? [`場面${unread.join("・")}は、中身が前と同じかを見比べる値を作れなかった`] : []), ...list<string>("unchecked.json")],
    error: null,
  };
};
