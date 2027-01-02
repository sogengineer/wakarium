import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { fakeRenderer, run, typescript, work } from "./helpers.mjs";

const project = join(work, "compared");
await run("new-project.ts", project);
fakeRenderer(project);
const { sceneShas } = await import(pathToFileURL(join(project, "scripts/scene-sha.ts")));
const skip = !existsSync(typescript) && "土台の pnpm install をしていない";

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

const FIGURE_CODE = `import type { FC } from "react";
import { Tag } from "../../parts/shapes";
import { Badge, LABEL } from "./bits";

const NOTE = "二の札";
const One: FC = () => <div>一の絵</div>;
const Two: FC = () => <Tag kind="main">{NOTE}</Tag>;
const Three: FC = () => <Badge />;
const Four: FC = () => <div>{LABEL}</div>;
const Five: FC = () => <div>五の絵</div>;

export const figures: Record<number, FC> = { 1: One, 2: Two, 3: Three, 4: Four, 5: Five };
export const roadmap = { labels: ["借りる", "待つ", "返す"], show: { scene: 2 }, at: { 2: 0, 3: 2, 4: 1 }, dim: [5], glow: { 3: [{ point: 2 }] } };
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
put(made, "src/films/demo/bits.tsx", 'import { Card } from "../../parts/shapes";\nexport const LABEL = "四の札";\nexport const Badge = () => <Card x={0} y={0}>三の札</Card>;\n');

let copies = 0;
const copied = (spoil = () => {}, from = made) => {
  const to = join(work, `copy-${++copies}`);
  cpSync(from, to, { recursive: true });
  spoil(to);
  return to;
};
const differs = (spoil, from = made, values = sceneShas) => {
  const before = values("demo", from);
  const after = values("demo", copied(spoil, from));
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
  場面の部品: [FIGURES, "五の絵", "五の別の絵", [5]],
  場面が使う値: [FIGURES, "二の札", "二の別の札", [2]],
  別のファイルの値: ["src/films/demo/bits.tsx", "四の札", "四の別の札", [4]],
  別のファイルの部品: ["src/films/demo/bits.tsx", "三の札", "三の別の札", [3]],
  使わない共有の部品: ["src/parts/shapes.tsx", "size = 48", "size = 40", []],
  使う共有の部品: ["src/parts/shapes.tsx", "borderRadius: 22", "borderRadius: 2", [3]],
  コメントと空白: [FIGURES, "const One: FC = () => <div>一の絵</div>;", "/* 覚え書き */\nconst One: FC = () =>    <div>一の絵{/* 中の覚え書き */}</div>; // 末尾", []],
  型の書き方だけ: [FIGURES, "const Two: FC = () =>", "const Two = (): null | unknown =>", []],
  returnの後の改行: [FIGURES, "const Five: FC = () => <div>五の絵</div>;", "const Five: FC = () => {\n  return\n  <div>五の絵</div>;\n};", [5]],
  全体の組み立て: ["src/parts/Film.tsx", "top: 920", "top: 900", IDS],
  部品の版: ["package.json", '"react": "19.2.0"', '"react": "19.2.1"', IDS],
};

test("絵を変えると、それを使う場面を見比べる値だけが変わる", { skip }, () => {
  for (const [name, [path, from, to, want]] of Object.entries(DRAWING))
    assert.deepEqual(
      differs((base) => edit(base, path, from, to)),
      want,
      name,
    );
});

const ROADS = {
  点の名前は出た後の場面: ['"返す"]', '"戻す"]', [2, 3, 4, 5]],
  出始める場面の中身: ["show: { scene: 2 }", "show: { scene: 2, at: 0.5 }", [2]],
  この場面だけの光り方: ["glow: { 3: [{ point: 2 }] }", "glow: { 3: [{ point: 1 }] }", [3]],
  薄くするのはその場面と次: ["dim: [5]", "dim: [4]", [4, 5]],
  書き方だけの違い: ["3: 2,", "3: { to: 2 },", []],
  最後の動き: ["4: 1 }", "4: 2 }", [4, 5]],
  戻った跡は後の場面に残る: ["3: 2,", "3: 1,", [3, 4, 5]],
};

test("道しるべを変えると、その状態が見える場面を見比べる値だけが変わる", { skip }, () => {
  for (const [name, [from, to, want]] of Object.entries(ROADS))
    assert.deepEqual(
      differs((base) => edit(base, FIGURES, from, to)),
      want,
      name,
    );
});

test("字だけでは使う部品が決まらない書き方なら、全部の場面が変わったと言う", { skip }, () => {
  const built = copied((base) => edit(base, FIGURES, "{ 1: One, 2: Two, 3: Three, 4: Four, 5: Five }", "Object.fromEntries([One, Two, Three, Four, Five].map((f, i) => [i + 1, f]))"));
  assert.deepEqual(
    differs((base) => edit(base, FIGURES, "五の絵", "五の別の絵"), built),
    IDS,
  );
  const computed = copied((base) => edit(base, FIGURES, 'labels: ["借りる", "待つ", "返す"]', 'labels: ["借りる", "待つ", "返す"].map((s) => s)'));
  assert.deepEqual(
    differs((base) => edit(base, FIGURES, "4: 1 }", "4: 2 }"), computed),
    IDS,
  );
});

test("読み込んだだけで働く文は、そのファイルの名前を使わない場面にも入る", { skip }, () => {
  const loaded = copied((base) => edit(base, "src/films/demo/bits.tsx", "export const LABEL", 'const marks: string[] = [];\nmarks.push("初め");\nexport const LABEL'));
  assert.deepEqual(
    differs((base) => edit(base, "src/films/demo/bits.tsx", '"初め"', '"後"'), loaded),
    IDS,
  );
});

const useWide = (base) => {
  edit(base, FIGURES, 'import { Badge, LABEL } from "./bits";', 'import { Badge, LABEL } from "./bits";\nimport { Wide } from "./wide";');
  edit(base, FIGURES, "const Five: FC = () => <div>五の絵</div>;", "const Five: FC = () => <Wide />;");
};
const WIDE = "export const Wide = () => <div>五の絵</div>;\n";
const EVERYWHERE = {
  画面に足す文: { "wide.tsx": `const style = document.createElement("style");\nstyle.textContent = "div { letter-spacing: 0.3em; }";\ndocument.head.append(style);\n${WIDE}` },
  名前の無い読み込み: { "wide.tsx": `import "./wide.css";\n${WIDE}`, "wide.css": "div { letter-spacing: 0.3em; }" },
  読み込んだ時に関数を呼ぶ定義: { "wide.tsx": "const half = () => 24;\nconst SIZE = half();\nexport const Wide = () => <div style={{ fontSize: SIZE }}>五の絵</div>;\n" },
  描く時に画面へ足す関数: { "wide.tsx": `const spread = () => document.head.append(document.createElement("style"));\nexport const Wide = () => {\n  spread();\n  return <div>五の絵</div>;\n};\n` },
  描いた要素から画面をたどる: { "wide.tsx": 'export const Wide = () => <div ref={(el) => el?.ownerDocument.body.setAttribute("class", "wide")}>五の絵</div>;\n' },
  絵の中のstyle要素: { "wide.tsx": 'export const Wide = () => (\n  <div>\n    <style>{"div { letter-spacing: 0.3em; }"}</style>五の絵\n  </div>\n);\n' },
  描く時に共有の値を書き換える: { "wide.tsx": 'const seen: string[] = [];\nexport const Wide = () => <div onLoad={() => seen.push("五")}>五の絵</div>;\n' },
  名前を付けて読み込んだCSS: { "wide.tsx": 'import css from "./wide.css";\nexport const Wide = () => <div className={String(css)}>五の絵</div>;\n', "wide.css": "div { letter-spacing: 0.3em; }" },
};

test("1つの場面だけが使う新しい部品でも、画面の全部に効く物を足せば、全部の場面が変わったと言う", { skip }, () => {
  for (const [name, files] of Object.entries(EVERYWHERE)) {
    const spoil = (base) => {
      for (const [file, text] of Object.entries(files)) put(base, `src/films/demo/${file}`, text);
      useWide(base);
    };
    assert.deepEqual(differs(spoil), IDS, name);
  }
});

test("画面の全部に効く物が無い新しい部品は、使う場面だけが変わったと言う", { skip }, () => {
  const spoil = (base) => {
    put(base, "src/films/demo/wide.tsx", WIDE.replace("五の絵", "五の広い絵"));
    useWide(base);
  };
  assert.deepEqual(differs(spoil), [5]);
});

test("絵のコードを読む部品が無ければ、絵のどこを変えても全部の場面が変わったと言う", async () => {
  /** 一度読み込んだ部品は消しても残るので、部品を入れていない別の場所の道具で確かめる */
  const bare = join(work, "uninstalled");
  await run("new-project.ts", bare);
  const plain = await import(pathToFileURL(join(bare, "scripts/scene-sha.ts")));
  assert.deepEqual(
    differs((base) => edit(base, FIGURES, "五の絵", "五の別の絵"), made, plain.sceneShas),
    IDS,
  );
});

test("値を作れない場面は null にする", () => {
  const broken = copied((base) => rmSync(join(base, "public/voice/demo/s02-1.wav")));
  const found = sceneShas("demo", broken);
  assert.equal(found.get(2), null);
  assert.match(found.get(3), /^[0-9a-f]{64}$/);
});

test("共有の部品が外へ出す名前と値の対応を入れ替えると、使う場面が変わったと言う", { skip }, () => {
  const swapped = copied((base) => {
    put(base, "src/films/demo/colors.ts", 'const x = "red";\nconst y = "blue";\nexport { x as A, y as B };\n');
    edit(base, FIGURES, 'import { Badge, LABEL } from "./bits";', 'import { Badge, LABEL } from "./bits";\nimport { A, B } from "./colors";');
    edit(base, FIGURES, "<div>五の絵</div>", "<div style={{ color: A, background: B }}>五の絵</div>");
  });
  assert.deepEqual(
    differs((base) => edit(base, "src/films/demo/colors.ts", "x as A, y as B", "y as A, x as B"), swapped),
    [5],
  );
});

test("部品の名前をまとめて読み込んでも、名前と値の対応を入れ替えると、使う場面が変わったと言う", { skip }, () => {
  const swapped = copied((base) => {
    put(base, "src/films/demo/colors.ts", 'const x = "red";\nconst y = "blue";\nexport { x as A, y as B };\n');
    edit(base, FIGURES, 'import { Badge, LABEL } from "./bits";', 'import { Badge, LABEL } from "./bits";\nimport * as colors from "./colors";');
    edit(base, FIGURES, "<div>五の絵</div>", "<div style={{ color: colors.A }}>五の絵</div>");
  });
  assert.deepEqual(
    differs((base) => edit(base, "src/films/demo/colors.ts", "x as A, y as B", "y as A, x as B"), swapped),
    [5],
  );
});

test("1つの const に並べた部品は、直した部品を使う場面だけが変わったと言う", { skip }, () => {
  const together = copied((base) => edit(base, FIGURES, "const One: FC = () => <div>一の絵</div>;", "const One: FC = () => <div>一の絵</div>,\n  Six: FC = () => <div>六の絵</div>;"));
  edit(together, FIGURES, "5: Five };", "5: Six };");
  assert.deepEqual(
    differs((base) => edit(base, FIGURES, "一の絵", "別の絵"), together),
    [1],
  );
});

test("CSS を読み込む順を入れ替えると、全部の場面が変わったと言う", { skip }, () => {
  const add = (base, order) => {
    for (const color of ["red", "blue"]) put(base, `src/films/demo/${color}.css`, `.x { color: ${color}; }`);
    edit(base, FIGURES, 'import type { FC } from "react";', `import type { FC } from "react";\n${order.map((c) => `import "./${c}.css";`).join("\n")}`);
  };
  const before = copied((base) => add(base, ["blue", "red"]));
  assert.deepEqual(
    differs((base) => edit(base, FIGURES, 'import "./blue.css";\nimport "./red.css";', 'import "./red.css";\nimport "./blue.css";'), before),
    IDS,
  );
});
