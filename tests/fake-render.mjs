/** 本物の描画の代わり。土台と動画の部品をそのまま動かし、画面に出る木と鳴る音を書き出す */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const FPS = 30;
const SEQUENCE = Symbol("Sequence");
const FREEZE = Symbol("Freeze");
const AUDIO = Symbol("Audio");
const FRAGMENT = Symbol("Fragment");
const COMPOSITION = Symbol("Composition");

/** 部品を読んで動かす。絵と音は、コマごとの字の並びにする */
const composition = (entry, publicDir, typescript) => {
  const ts = createRequire(import.meta.url)(typescript);
  let frame = 0;
  let heard = [];
  let root;
  const element = (type, props, key) => ({ type, props: props ?? {}, key });
  const ease = () => (t) => t;
  const interpolate = (x, from, to, { easing, extrapolateLeft, extrapolateRight } = {}) => {
    let i = 0;
    while (i < from.length - 2 && x > from[i + 1]) i++;
    let t = (x - from[i]) / (from[i + 1] - from[i]);
    if (t < 0 && extrapolateLeft === "clamp") t = 0;
    if (t > 1 && extrapolateRight === "clamp") t = 1;
    return to[i] + (to[i + 1] - to[i]) * (easing && t >= 0 && t <= 1 ? easing(t) : t);
  };
  const stubs = {
    react: {
      createContext: (value) => {
        const context = { value };
        context.Provider = { context };
        return context;
      },
      useContext: (context) => context.value,
      useRef: (current) => ({ current }),
      useLayoutEffect: () => {},
    },
    "react/jsx-runtime": { jsx: element, jsxs: element, Fragment: FRAGMENT },
    remotion: {
      registerRoot: (made) => (root = made),
      Composition: COMPOSITION,
      Sequence: SEQUENCE,
      Freeze: FREEZE,
      AbsoluteFill: (props) => element("div", props),
      Img: (props) => element("img", props),
      useCurrentFrame: () => frame,
      useVideoConfig: () => ({ fps: FPS, width: 1920, height: 1080 }),
      interpolate,
      Easing: { bezier: ease, out: ease, back: ease, linear: (t) => t },
      staticFile: (path) => `static:${path}`,
    },
    "@remotion/media": { Audio: AUDIO },
  };

  const modules = new Map();
  const load = (path) => {
    const file = [path, `${path}.ts`, `${path}.tsx`, join(path, "index.ts")].find((f) => existsSync(f) && statSync(f).isFile());
    if (!file) throw new Error(`読み込む物が無い: ${path}`);
    if (file.endsWith(".json")) return JSON.parse(readFileSync(file, "utf8"));
    if (file.endsWith(".css")) return {};
    const known = modules.get(file);
    if (known) return known.exports;
    const module = { exports: {} };
    modules.set(file, module);
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, fileName: file });
    new Function("require", "module", "exports", outputText)((name) => (name.startsWith(".") ? load(resolve(dirname(file), name)) : stubs[name]), module, module.exports);
    /** 図をまだ描いていない場面は、空の絵にする。書き出しの手順だけを見る試験がある */
    if (/[\\/]figures\.tsx$/.test(file) && module.exports.figures) module.exports = { ...module.exports, figures: new Proxy(module.exports.figures, { get: (all, id) => all[id] ?? (() => null) }) };
    return module.exports;
  };

  const file = (src) => (src.startsWith("static:") ? sha(readFileSync(join(publicDir, src.slice(7)))) : src);
  const walk = (node) => {
    if (node === null || node === undefined || typeof node === "boolean") return "";
    if (Array.isArray(node)) return node.map(walk).join("");
    if (typeof node !== "object") return String(node);
    const { type, props } = node;
    if (type === FRAGMENT) return walk(props.children);
    if (type === SEQUENCE) {
      const from = props.from ?? 0;
      if (frame < from || frame >= from + (props.durationInFrames ?? Number.POSITIVE_INFINITY)) return "";
      frame -= from;
      const inside = walk(props.children);
      frame += from;
      return inside;
    }
    if (type === FREEZE) {
      const kept = frame;
      frame = props.frame;
      const inside = walk(props.children);
      frame = kept;
      return inside;
    }
    if (type === AUDIO) {
      heard.push([file(props.src), frame, props.volume ?? 1]);
      return "";
    }
    if (type.context) {
      const { context } = type;
      const kept = context.value;
      context.value = props.value;
      const inside = walk(props.children);
      context.value = kept;
      return inside;
    }
    if (typeof type === "function") return walk(type(props));
    const { children, src, ...rest } = props;
    const inside = walk(children);
    /** 透けて見えない物は、本物の絵に出ない */
    if (rest.style?.opacity === 0) return "";
    return `<${type} ${JSON.stringify(rest)}${src ? ` ${file(src)}` : ""}>${inside}</${type}>`;
  };

  load(entry);
  const { component, durationInFrames, defaultProps } = root().props;
  return {
    length: durationInFrames,
    at: (n) => {
      frame = n;
      heard = [];
      /** 数の末尾の揺れは画素を変えないので、丸める */
      const seen = walk(element(component, defaultProps)).replace(/-?\d+\.\d+(e-?\d+)?/g, (x) => String(Number(Number(x).toFixed(6))));
      return { seen, sound: JSON.stringify(heard) };
    },
  };
};

/** 16bit ステレオ 48kHz の WAV。1コマ分の 1600 標本を、そのコマで鳴る音の値で埋める */
const wavOf = (sounds) => {
  const per = (48000 / FPS) * 4;
  const wav = Buffer.alloc(44 + sounds.length * per);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + sounds.length * per, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(48000, 24);
  wav.writeUInt32LE(48000 * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(sounds.length * per, 40);
  for (const [i, sound] of sounds.entries()) wav.fill(createHash("sha256").update(sound).digest(), 44 + i * per, 44 + (i + 1) * per);
  return wav;
};

/** FAKE_PAINT の「場面:コマ」は直した側の絵、FAKE_LATER はその本番の絵だけを変え、FAKE_DURING は元を描く間に書き換える */
export const draw = async ([, entry, , out, ...more], typescript) => {
  const base = dirname(dirname(entry));
  const original = base.endsWith(join(".film", "base"));
  if (original && process.env.FAKE_DURING) writeFileSync(process.env.FAKE_DURING.split("\n")[1], readFileSync(process.env.FAKE_DURING.split("\n")[0]));
  const alone = entry.endsWith(".alone.tsx");
  const film = entry.replace(/^.*[\\/]/, "").replace(/(\.alone)?\.tsx$/, "");
  const read = (path) => JSON.parse(readFileSync(join(base, path), "utf8"));
  const { timeline, totalFrames } = await import(join(base, "src/parts/timeline.ts"));
  const scenes = timeline(read(`src/films/${film}/design.json`), read(`public/voice/${film}/manifest.json`), FPS);
  const total = totalFrames(scenes);
  const publicDir = more.find((a) => a.startsWith("--public-dir="))?.slice(13) ?? join(base, "public");
  /** 部品が入っていない土台では、部品を動かせないので、場面とコマの番号だけにする */
  const drawn = existsSync(typescript) ? composition(entry, publicDir, typescript) : { length: total, at: () => ({ seen: "", sound: "" }) };
  if (drawn.length !== total) throw new Error(`コマの数が違う: ${drawn.length} と ${total}`);
  if (out.endsWith(".wav")) return writeFileSync(out, wavOf(Array.from({ length: total }, (_, n) => drawn.at(n).sound)));
  const marks = (name) => (original ? [] : (process.env[name] ?? "").split(","));
  const [painted, later] = [marks("FAKE_PAINT"), marks("FAKE_LATER")];
  mkdirSync(out, { recursive: true });
  for (const s of scenes)
    for (let k = 0; k < s.length; k++) {
      const differs = painted.includes(`${s.id}:${k}`) || (!alone && later.includes(`${s.id}:${k}`));
      writeFileSync(join(out, `element-${String(s.from + k).padStart(6, "0")}.png`), `${s.id}:${k}${differs ? " painted" : ""}${drawn.at(s.from + k).seen}`);
    }
};
