/** 動画を作るのに要る物と版を、JSON で返す。何も導入せず、ダウンロードもしない */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { engineAt } from "./engine.ts";
import { root } from "./film.ts";
import { isRevision, orderText, parseOrder } from "./order.ts";
import { findBrowser } from "./stage.ts";

const MIN_NODE = "22.18";
const project = resolve(process.argv[2] ?? root);

const version = (command: string, args: string[]) => {
  try {
    /** corepack は、無い版の pnpm を取りに行く。止める */
    const env = { ...process.env, COREPACK_ENABLE_NETWORK: "0", COREPACK_ENABLE_DOWNLOAD_PROMPT: "0" };
    return execFileSync(command, args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .split("\n")[0]
      .match(/\d+(?:\.\d+)+|\d+/)?.[0];
  } catch {
    return undefined;
  }
};
const item = (name: string, found: string | null | undefined, ok = Boolean(found)) => ({ name, ok, version: found ?? null });

const [major, minor] = process.versions.node.split(".").map(Number);
const [needMajor, needMinor] = MIN_NODE.split(".").map(Number);
const browser = findBrowser(project);
/** 直しは、文を変えた時しか声を作らない。要る時は voice.ts がエンジンの停止を返すので、ここではつながない */
const revision = isRevision(parseOrder(orderText() ?? "").given);
const engine = revision
  ? null
  : await engineAt()
      .name()
      .catch(() => null);
const items = [
  item("node", process.versions.node, major > needMajor || (major === needMajor && minor >= needMinor)),
  item("ffmpeg", version("ffmpeg", ["-version"])),
  item("ffprobe", version("ffprobe", ["-version"])),
  item("pnpm", version("pnpm", ["--version"]) ?? version("corepack", ["pnpm", "--version"])),
  { name: "browser", ok: browser !== null, version: null },
  ...(revision ? [] : [item("engine", engine)]),
];
const missing = items.filter((i) => !i.ok).map((i) => i.name);
const kind = missing.some((n) => n !== "engine") ? "requirement_missing" : "voice_engine_down";
/** ブラウザは勝手に取りに行かないので、新しい作業フォルダでは、呼ぶ側が場所を渡す */
const hint = missing.includes("browser") ? "。呼ぶ側が、手元の Chrome Headless Shell の場所を環境変数 FILM_BROWSER で渡す" : "";
const error = missing.length ? { kind, field: null, message: `足りない物: ${missing.join("、")}${hint}` } : null;
console.log(JSON.stringify({ ok: !error, items, error }));
process.exit(error ? 1 : 0);
