import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { fakeRenderer, run, work } from "./helpers.mjs";

const project = join(work, "compared");
await run("new-project.ts", project);
const { FILM_BROWSER: browser } = fakeRenderer(project);
const load = (name) => import(pathToFileURL(join(project, name)));
const { sceneShas } = await load("scripts/scene-sha.ts");
const { drawAlone } = await load("scripts/pictures.ts");

const put = (base, path, text) => {
  mkdirSync(join(base, path, ".."), { recursive: true });
  writeFileSync(join(base, path), typeof text === "string" ? text : JSON.stringify(text));
};
const edit = (base, path, from, to) => {
  const text = readFileSync(join(base, path), "utf8");
  assert.ok(text.includes(from), `${path} に ${from} が無い`);
  writeFileSync(join(base, path), text.replace(from, to));
};
const change = (base, path, make) => {
  const value = JSON.parse(readFileSync(join(base, path), "utf8"));
  make(value);
  put(base, path, value);
};

const DESIGN = "src/films/demo/design.json";
const MANIFEST = "public/voice/demo/manifest.json";
const FIGURES = "src/films/demo/figures.tsx";
const IDS = [1, 2, 3, 4, 5];

/** にせの描画は、共通の部品・S番号の行・道しるべの進みを絵にする */
const FIGURE_CODE = `${IDS.map((id) => `const S${id}: FC = () => <div>絵${id}番</div>;`).join("\n")}
export const roadmap = { labels: ["借りる", "返す"], show: { scene: 2 }, at: { 2: 0, 4: 1 } };
`;

const made = join(work, "made");
cpSync(project, made, { recursive: true, filter: (f) => !f.includes("node_modules") && !f.includes("fake-bin") });
put(made, DESIGN, {
  meta: { title: "架空の題" },
  images: [{ id: "hall", shows: "架空の入口", file: "images/demo/hall.png", license: "CC BY 4.0", credit: "見本の作者", scene_ids: [4] }],
  scenes: IDS.map((id) => ({ scene_id: id, role: id === 1 ? "title" : "overview", ...(id === 1 ? { title_lines: ["架空の題"] } : {}), lines: [{ line_id: `s0${id}-1`, caption: `${id}の字幕` }], on_screen_text: { headline: `${id}の見出し`, subtext: `${id}の補足` } })),
});
put(made, MANIFEST, { lines: IDS.map((id) => ({ line_id: `s0${id}-1`, file: `s0${id}-1.wav`, duration_sec: 3 })) });
for (const id of IDS) put(made, `public/voice/demo/s0${id}-1.wav`, `声${id}`);
put(made, "public/images/demo/hall.png", "画像");
put(made, FIGURES, FIGURE_CODE);

const values = (base) => sceneShas("demo", base, drawAlone("demo", base, browser));
let copies = 0;
const differs = (spoil) => {
  const to = join(work, `copy-${++copies}`);
  cpSync(made, to, { recursive: true });
  spoil(to);
  const [before, after] = [values(made), values(to)];
  for (const id of IDS) assert.match(`${before.get(id)} ${after.get(id)}`, /^[0-9a-f]{64} [0-9a-f]{64}$/);
  return IDS.filter((id) => before.get(id) !== after.get(id));
};

test("置き場所と、前の場面の声の長さが違っても、ほかの場面を見比べる値は同じ", () => {
  assert.deepEqual(
    differs(() => {}),
    [],
  );
  assert.deepEqual(
    differs((base) => change(base, MANIFEST, (m) => (m.lines[1].duration_sec = 5))),
    [2],
  );
});

const OWN = {
  字幕: [(base) => change(base, DESIGN, (d) => (d.scenes[1].lines[0].caption = "別の字幕")), [2]],
  見出し: [(base) => change(base, DESIGN, (d) => (d.scenes[2].on_screen_text.headline = "別の見出し")), [3]],
  補足: [(base) => change(base, DESIGN, (d) => (d.scenes[3].on_screen_text.subtext = null)), [4]],
  題の行: [(base) => change(base, DESIGN, (d) => (d.scenes[0].title_lines = ["別の", "題"])), [1]],
  声: [(base) => put(base, "public/voice/demo/s05-1.wav", "別の声"), [5]],
  画像のファイル: [(base) => put(base, "public/images/demo/hall.png", "別の画像"), [4]],
  画像の出どころ: [(base) => change(base, DESIGN, (d) => (d.images[0].credit = "別の作者")), [4]],
};

test("字・声・画像を変えると、その場面を見比べる値だけが変わる", () => {
  for (const [name, [spoil, want]] of Object.entries(OWN)) assert.deepEqual(differs(spoil), want, name);
});

const DRAWING = {
  場面の部品: [FIGURES, "絵5番", "別の絵", [5]],
  共有の部品: ["src/parts/Film.tsx", "top: 920", "top: 900", IDS],
  道しるべ: [FIGURES, "4: 1", "3: 1", [3, 4, 5]],
};

test("描いた絵が変わると、その絵の場面を見比べる値だけが変わる", () => {
  for (const [name, [path, from, to, want]] of Object.entries(DRAWING))
    assert.deepEqual(
      differs((base) => edit(base, path, from, to)),
      want,
      name,
    );
});
