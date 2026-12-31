/** 書き出した後に、注文の result.json を作る。値は道具が残した物から取る */
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { FPS } from "../src/parts/timeline.ts";
import type { Design } from "./design.ts";
import { paths, readJson, root, scenesOf } from "./film.ts";
import { readProgress, sha } from "./gate.ts";
import { fileSha, writeResult } from "./job.ts";
import { DEFAULT_SPEED, type Decision, delegated, type Order } from "./order.ts";

/** 道具が確かめられないことは、毎回そのまま伝える */
const ALWAYS_UNCHECKED = ["声の聞こえ方（アクセント・間・音量・自然さ）", "必ず入れること・伝えたいこと・具体例・ほかの注文が、意味として言えているか", "事実の表が、材料のとおりか", "絵が声と合っているか（機械は、はみ出しと重なりだけを見る）"];

export const madeResult = (film: string, order: Order, seconds: number, run: (cmd: string, args: string[]) => unknown) => {
  const { src, design, mp4, poster } = paths(film);
  const plan = readJson<Design>(design);
  const local = (path: string) => relative(root, path);
  const list = <T>(name: string): T[] => (existsSync(join(src, name)) ? readJson<T[]>(join(src, name)) : []);
  const { voice } = readProgress(film);
  const spoken = plan.meta.voice;
  const speed = order.speed ?? DEFAULT_SPEED;

  const chosen = list<Decision>("decisions.json");
  const decisions = [
    ...delegated(order, plan).flatMap((field) => chosen.filter((d) => d.field === field).slice(-1)),
    ...(order.voice ? [] : [{ field: "voice", value: voice?.name ?? "", why: "注文が無指定なので、エンジンの一覧の初めの声" }]),
    ...(order.speed === null ? [{ field: "speed", value: String(speed), why: "注文が無指定なので、ふだんの速さ" }] : []),
  ];

  const stills = join(root, "out", `${film}-scenes`);
  mkdirSync(stills, { recursive: true });
  const scenes = scenesOf(film).map((timed) => {
    const scene = plan.scenes.find((s) => s.scene_id === timed.id) as Design["scenes"][number];
    const two = String(timed.id).padStart(2, "0");
    const still = join(stills, `s${two}.jpg`);
    run("ffmpeg", ["-v", "error", "-y", "-ss", String((timed.from + timed.length - 2) / FPS), "-i", mp4, "-frames:v", "1", "-q:v", "3", still]);
    const own = join(src, `Scene${two}.tsx`);
    return {
      scene_id: timed.id,
      role: scene.role,
      start_sec: Number((timed.from / FPS).toFixed(2)),
      end_sec: Number(((timed.from + timed.length) / FPS).toFixed(2)),
      caption: scene.lines.map((l) => l.caption).join(""),
      headline: scene.on_screen_text.headline,
      still: local(still),
      content_sha: sha(JSON.stringify([scene.role, scene.lines, scene.on_screen_text, scene.visual_spec]), existsSync(own) ? readFileSync(own, "utf8") : ""),
    };
  });

  writeResult({
    outcome: "made",
    design_sha: fileSha(design),
    video: { path: local(mp4), sha256: fileSha(mp4), bytes: statSync(mp4).size, seconds: Number(seconds.toFixed(2)) },
    title_card: { path: local(poster) },
    used: { title: plan.meta.title, voice: { speaker: spoken?.speaker, name: voice?.name ?? null, engine: spoken?.engine, license: voice?.license ?? null }, speed },
    decisions,
    differences: list("differences.json"),
    scenes,
    unchecked: [...ALWAYS_UNCHECKED, ...list<string>("unchecked.json")],
    error: null,
  });
};
