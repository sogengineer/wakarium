import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { engine, extra, fakeRenderer, node, picture, run, sample, tools, triedWav, whole, work } from "./helpers.mjs";
import { plugin, repo } from "./plugin.mjs";

const project = join(work, "gate");
await run("new-project.ts", project);
const gate = await import(pathToFileURL(join(project, "scripts/gate.ts")));
const { paths, scenesOf, writeEntry } = await import(pathToFileURL(join(project, "scripts/film.ts")));
const film = "demo";
const at = paths(film);
const script = (name, ...args) => node(join(project, "scripts", name), ...args);
const step = (...args) => script("step.ts", film, ...args);
const render = () => script("render.ts", film);
const edit = (path, change) => {
  const d = JSON.parse(readFileSync(path, "utf8"));
  change(d);
  writeFileSync(path, JSON.stringify(d));
};
const said = (words) => {
  const path = join(work, "said.txt");
  writeFileSync(path, words);
  return path;
};
const DRAWN = 'import "../../parts/theme";\nexport const figures = {};\n';
const secondsOf = (name) => String(scenesOf(name).reduce((sum, s) => sum + s.length, 0) / 30);

/** 絵と撮影の代わりに、道具が残す記録だけを作る */
const fakeShots = (problems = []) => gate.record(film, "shots", { of: gate.inputsOf(film), problems });
const fakeStill = (bytes) => {
  mkdirSync(join(project, "out"), { recursive: true });
  writeFileSync(at.still, bytes);
  gate.record(film, "still", { image: gate.shaOf(at.still), text: gate.titleText(JSON.parse(readFileSync(at.design, "utf8"))) });
};
const fakeRender = () => {
  writeFileSync(at.mp4, "mp4");
  writeFileSync(at.made, JSON.stringify({ inputs: gate.inputsOf(film), mp4: gate.shaOf(at.mp4) }));
};

const pick = async (url, design, speaker = "7") => {
  const out = join(work, "tried");
  await run("voice.ts", "try", "--url", url, "--design", design, "--line", "s02-1", "--speaker", speaker, "--out", out);
  return run("voice.ts", "pace", "--url", url, "--design", design, "--picked", triedWav(out, { speaker, engine: "にせ 1.0" }));
};
/** 音のファイル名は作り直すたびに替わるので、一覧から引く */
const wavOf = (i) => join(at.voice, JSON.parse(readFileSync(at.manifest, "utf8")).lines[i].file);
const make = (url, ...more) => run("voice.ts", "make", "--url", url, "--design", at.design, "--out", at.voice, ...more);

const finish = async (url) => {
  rmSync(at.images, { recursive: true, force: true });
  mkdirSync(at.src, { recursive: true });
  cpSync(join(sample, "facts.md"), join(at.src, "facts.md"));
  writeFileSync(at.design, JSON.stringify(whole()));
  writeFileSync(at.figures, DRAWN);
  await step("done", "viewer", said("何の動画かを言えた"));
  await step("done", "polish", said("無し"));
  assert.equal((await pick(url, at.design)).code, 0);
  await step("approve", "voice", said("7番がいい"));
  const made = await make(url);
  assert.equal(made.code, 0, made.out);
  await step("done", "readings", said("無し"));
  fakeStill("still");
  await step("approve", "title", said("これでいい"));
  fakeShots();
  await step("done", "frames", said("無し"));
  fakeRender();
};

/** 全部の文の声を、同じ秒にする。場面の長さは範囲の内のまま、合計だけを動かす */
const everyLine = (sec) => () => edit(at.manifest, (m) => (m.lines = m.lines.map((l) => ({ ...l, duration_sec: sec }))));
const sceneLine = (sec) => () => edit(at.manifest, (m) => (m.lines[1].duration_sec = sec));
const retitle = () => edit(at.design, (d) => (d.scenes[0].on_screen_text.subtext = "別の添え書き"));

const reword = (d) => {
  d.scenes[2].lines[0].caption = d.scenes[2].narration = "取り置きを頼んだ本は、ほかの人には貸し出しません。";
};

const BROKEN = {
  題の了承が無い: [/まだ題の1枚を見て選んでいない/, () => edit(at.progress, (p) => delete p.title)],
  了承の後に題の見た目が変わった: [/題の1枚の見た目が変わった/, () => fakeStill("絵2")],
  声の了承が無い: [/まだ声を選んでいない/, () => edit(at.progress, (p) => delete p.voice)],
  了承の後に声の速さが変わった: [/声か速さかエンジンが変わった/, () => edit(at.design, (d) => (d.meta.voice.speed = 1.15))],
  了承の後にエンジンが変わった: [/声か速さかエンジンが変わった/, () => edit(at.design, (d) => (d.meta.voice.engine = "にせ 2.0"))],
  推敲していない: [/まだ推敲していない/, () => edit(at.progress, (p) => delete p.polish)],
  推敲の後に文が変わった: [/推敲の後に、声の文が変わった/, () => edit(at.design, reword)],
  字幕だけ直して声が古い: [
    /いまの設計図の文と違う: s03-1/,
    () => {
      edit(at.design, reword);
      gate.record(film, "polish", { of: gate.narrationOf(JSON.parse(readFileSync(at.design, "utf8"))) });
    },
  ],
  見せた後に見る人が変わった: [/見る人が変わった/, () => edit(at.design, (d) => (d.meta.audience.who = "図書館の職員"))],
  声のファイルが違う: [/いまの設計図の文と違う: s02-1/, () => cpSync(wavOf(0), wavOf(1))],
  一覧に声の無い文がある: [/まだ声の無い文がある: s02-1\n次: voice\.ts make を --only を付けずに流す（残りだけ作る）/, () => edit(at.manifest, (m) => m.lines.splice(1, 1))],
  声が無音: [/無音のまま/, () => edit(at.manifest, (m) => (m.lines[1].voice = null))],
  "1文だけ違う声": [/選んだ声と違う文がある: s02-1/, () => edit(at.manifest, (m) => (m.lines[1].voice.speaker = "8"))],
  読みを確かめていない: [/まだ確かめていない/, () => edit(at.manifest, (m) => (m.lines[1].kana = "チガウ"))],
  見せた後に話が変わった: [/見せた後に/, () => edit(at.design, (d) => (d.scenes[4].message = "別のこと"))],
  ほかの動画の部品を読む: [/ほかの動画の部品.*sample\/figures/, () => writeFileSync(at.figures, 'export { figures } from "../sample/figures";\n')],
  検査の後に絵が変わった: [/検査の後に/, () => writeFileSync(at.figures, "export const figures = {};\n")],
  コマを見ていない: [/まだ見終えていない/, () => edit(at.progress, (p) => delete p.frames)],
  読みの文だけ直して声が古い: [/いまの設計図の文と違う: s03-1/, () => edit(at.design, (d) => (d.scenes[2].lines[0].speech = d.scenes[2].lines[0].speech.replace("本は、", "本わ、")))],
  声を入れた場面が短い: [/秒の外の場面がある: 場面2（1\.7秒）/, sceneLine(1)],
  声を入れた場面が長い: [/秒の外の場面がある: 場面2（10\.7秒）/, sceneLine(10)],
  声を入れた合計が短い: [/声を入れた長さが [\d.]+秒で、頼まれた 50〜60秒の外/, everyLine(2.4)],
  声を入れた合計が長い: [/声を入れた長さが [\d.]+秒で、頼まれた 50〜60秒の外/, everyLine(7)],
  /** 題を変えると、先に「初めて見る人」で止まる。見せ直した後は、題の了承だけが古い */
  了承の後に添え書きが変わった: [
    /題か添え書きが変わった/,
    () => {
      retitle();
      gate.record(film, "viewer", { of: gate.storyOf(JSON.parse(readFileSync(at.design, "utf8"))) });
    },
  ],
  "MP4 が古い": [/MP4 が古い/, () => edit(at.made, (m) => (m.inputs = "前の物"))],
  "MP4 を別の物に替えた": [/MP4 が古い/, () => writeFileSync(at.mp4, "別の動画")],
  "MP4 の記録が無い": [/どの設計図と声から作った MP4 か分からない/, () => rmSync(at.made)],
};

test("手順がそろえば全部済み、1つ崩れれば、そこで止まって次の命令を言う", () =>
  engine(async (url) => {
    await finish(url);
    const all = await step();
    assert.equal(all.code, 0, all.out);
    assert.equal(JSON.parse(readFileSync(at.progress, "utf8")).title.words, "これでいい");
    for (const [name, [want, spoil]] of Object.entries(BROKEN)) {
      await finish(url);
      spoil();
      const { code, out } = await step();
      assert.equal(code, 1, name);
      assert.match(out, want, name);
      assert.match(out, /次: /, name);
      /** MP4 だけの崩れは、書き出し直せば直る */
      if (name.startsWith("MP4")) continue;
      const r = await render();
      assert.equal(r.code, 2, name);
      assert.match(r.out, want, name);
    }
  }));

test("絵が読む JSON・CSS・共通のコードを、検査の後に変えたら止まる", async () => {
  await engine(finish);
  const shared = join(project, "src/common");
  mkdirSync(shared, { recursive: true });
  const part = join(project, "src/parts/extra.ts");
  const read = { "data.json": join(at.src, "data.json"), "look.css": join(at.src, "look.css"), "box.ts": join(shared, "box.ts"), "parts/extra.ts": part };
  try {
    writeFileSync(at.figures, 'import data from "./data.json";\nimport "./look.css";\nimport { box } from "../../common/box";\nexport const figures = { data, box };\n');
    for (const path of Object.values(read)) writeFileSync(path, "{}");
    for (const [name, path] of Object.entries(read)) {
      const before = gate.inputsOf(film);
      writeFileSync(path, '{ "x": 1 }');
      assert.notEqual(gate.inputsOf(film), before, name);
    }
    const before = gate.inputsOf(film);
    writeFileSync(join(at.src, "narration.json"), "[]");
    assert.equal(gate.inputsOf(film), before, "絵が読まない JSON");
  } finally {
    for (const path of [shared, part, read["data.json"], read["look.css"], join(at.src, "narration.json")]) rmSync(path, { recursive: true });
  }
});

test("Finder が作る .DS_Store では止まらない", () =>
  engine(async (url) => {
    await withPicture(url);
    const made = [at.images, at.voice, at.src].map((dir) => join(dir, ".DS_Store"));
    try {
      for (const path of made) writeFileSync(path, "x");
      const { code, out } = await step();
      assert.equal(code, 0, out);
    } finally {
      for (const path of made) rmSync(path);
    }
  }));

const withPicture = async (url) => {
  await finish(url);
  edit(at.design, (d) => (d.images = [picture()]));
  await step("approve", "images", said("この1枚を使って"));
  mkdirSync(at.images, { recursive: true });
  writeFileSync(join(at.images, "hall.png"), "hall!");
  fakeShots();
  await step("done", "frames", said("無し"));
  fakeRender();
};

const BAD_PICTURE = {
  画像があるのに名前だけの場面がある: [/名前だけで出る場面がある: 「架空の図書館」（場面2）/, () => edit(at.design, (d) => d.scenes.find((s) => s.scene_id === 2).visual_spec.elements.push("架空の図書館"))],
  画像も理由も無い名前がある: [/画像も、使わない理由も無い名前がある: 架空の図書館/, () => edit(at.design, (d) => (d.audit.names = [{ name: "架空の図書館", image: null, why: null }]))],
  画像の了承が無い: [/まだ画像の一覧を了承していない/, () => edit(at.progress, (p) => delete p.images)],
  了承の後に一覧が変わった: [/画像の一覧が変わった/, () => edit(at.design, (d) => (d.images[0].page = "https://example.org/other"))],
  画像のファイルが無い: [/ファイルが無い: public\/images\/demo\/hall\.png/, () => rmSync(join(at.images, "hall.png"))],
  了承した物と大きさが違う: [/大きさが、了承した一覧と違う/, () => writeFileSync(join(at.images, "hall.png"), "ほかの画像")],
  一覧に無い画像がある: [/設計図に無い画像がある: public\/images\/demo\/other\.png/, () => writeFileSync(join(at.images, "other.png"), "x")],
  作者の欄が空: [/author が無い/, () => edit(at.design, (d) => (d.images[0].author = ""))],
  画像を直に描く: [/画像を直に描いている/, () => writeFileSync(at.figures, `${DRAWN}const src = staticFile("images/demo/hall.png");\n`)],
  出どころがコマに出ていない: [/出どころが出ていないコマがある/, () => fakeShots(["s04-3-mid: 画像の出どころが出ていない「見本の作者」"])],
  検査の後に画像が変わった: [/検査の後に/, () => writeFileSync(join(at.images, "hall.png"), "hill!")],
  /** 検査（check-design.ts）は形だけを見るので、ほかの動画のフォルダは関門が止める */
  画像がほかの動画のフォルダを指す: [
    /フォルダ（images\/demo\/）の外を指す/,
    () => {
      edit(at.design, (d) => (d.images[0].file = "images/other/hall.png"));
      gate.record(film, "images", { of: gate.imagesOf(JSON.parse(readFileSync(at.design, "utf8"))) });
      mkdirSync(join(project, "public/images/other"), { recursive: true });
      renameSync(join(at.images, "hall.png"), join(project, "public/images/other/hall.png"));
    },
  ],
};

test("画像は、了承・ファイル・出どころの表示がそろうまで書き出さない", () =>
  engine(async (url) => {
    await withPicture(url);
    const all = await step();
    assert.equal(all.code, 0, all.out);
    for (const [name, [want, spoil]] of Object.entries(BAD_PICTURE)) {
      await withPicture(url);
      spoil();
      for (const [{ code, out }, stopped] of [
        [await step(), 1],
        [await render(), 2],
      ]) {
        assert.equal(code, stopped, name);
        assert.match(out, want, name);
      }
    }
    await finish(url);
    assert.match((await step("approve", "images", said("いいね"))).out, /images が無い/);
  }));

/** 題とコマは、了承が無くても撮れる。設計図・画像・声・部品が崩れていれば、撮る前に止まる */
const BEFORE_SHOOTING = {
  事実の表が無い: [/facts\.md が無い/, () => rmSync(join(at.src, "facts.md"))],
  画像の了承が無い: [/まだ画像の一覧を了承していない/, () => edit(at.progress, (p) => delete p.images)],
  声のファイルが違う: [/いまの設計図の文と違う: s02-1/, () => cpSync(wavOf(0), wavOf(1))],
  ほかの動画の部品を読む: [/ほかの動画の部品/, () => writeFileSync(at.figures, 'export { figures } from "../sample/figures";\n')],
};

test("題もコマも、撮る前に要る物が欠ければ止まる", () =>
  engine(async (url) => {
    const env = fakeRenderer(project);
    for (const [name, [want, spoil]] of Object.entries(BEFORE_SHOOTING)) {
      await withPicture(url);
      spoil();
      extra.env = env;
      try {
        for (const args of [
          ["title.ts", film],
          ["shots.ts", film, join(work, "early")],
        ]) {
          const { code, out } = await script(...args);
          assert.equal(code, 2, `${name}: ${args[0]}`);
          assert.match(out, want, `${name}: ${args[0]}`);
        }
      } finally {
        extra.env = process.env;
      }
    }
  }));

/** step.ts の記録の前提。[命令, 崩し方, 断る理由] */
const REFUSED = {
  題を撮った後に題の絵が替わった: [["approve", "title"], () => writeFileSync(at.still, "絵2"), /画像を作った後に題が変わった/],
  題を撮った後に添え書きが変わった: [["approve", "title"], retitle, /画像を作った後に題が変わった/],
  声を測っていない: [["approve", "voice"], () => edit(at.design, (d) => delete d.meta.voice), /選んだ声の速さをまだ測っていない/],
  無音の文が残る: [["done", "readings"], () => edit(at.manifest, (m) => (m.lines[1].voice = null)), /本物の声がまだ無い/],
  撮った後に絵が変わった: [["done", "frames"], () => writeFileSync(at.figures, "export const figures = {};\n"), /いまの中身のコマが無い/],
};

test("前提が欠けた了承と確かめは、記録しない", () =>
  engine(async (url) => {
    for (const [name, [args, spoil, want]] of Object.entries(REFUSED)) {
      await finish(url);
      spoil();
      const before = readFileSync(at.progress, "utf8");
      const { code, out } = await step(...args, said("見た"));
      assert.equal(code, 2, name);
      assert.match(out, want, name);
      assert.equal(readFileSync(at.progress, "utf8"), before, name);
    }
  }));

/** 全部済んだ所から、にせの撮影で道具を流す */
const shoot = async (more, ...args) => {
  extra.env = { ...fakeRenderer(project), FAKE_SEC: secondsOf(film), ...more };
  try {
    return await script(...args);
  } finally {
    extra.env = process.env;
  }
};

test("書き出しは、了承した題の絵と違えば止まる", async () => {
  await engine(finish);
  fakeStill("絵2");
  await step("approve", "title", said("これでいい"));
  const { code, out } = await shoot({}, "render.ts", film);
  assert.equal(code, 2, out);
  assert.match(out, /題の1枚が、利用者の了承した絵と違う/);
});

test("書き出した MP4 の長さが予定と違えば、指紋を残さず失敗する", async () => {
  await engine(finish);
  rmSync(at.made);
  const { code, out } = await shoot({ FAKE_SEC: "12" }, "render.ts", film);
  assert.equal(code, 1, out);
  assert.match(out, /× 長さ 12\.00秒/);
  assert.ok(!existsSync(at.made));
});

test("撮る間や書き出す間に中身が変われば、結果を残さない", async () => {
  await engine(finish);
  const before = readFileSync(at.progress, "utf8");
  const shot = await shoot({ FAKE_TOUCH: at.figures }, "shots.ts", film, join(work, "moving"));
  assert.equal(shot.code, 1, shot.out);
  assert.match(shot.out, /撮っている間に中身が変わった/);
  assert.equal(JSON.parse(readFileSync(at.progress, "utf8")).shots.of, JSON.parse(before).shots.of);
  await engine(finish);
  rmSync(at.made);
  const { code, out } = await shoot({ FAKE_TOUCH: at.figures }, "render.ts", film);
  assert.equal(code, 1, out);
  assert.match(out, /書き出している間に中身が変わった/);
  assert.ok(!existsSync(at.mp4) && !existsSync(at.made));
});

test("場面の長さは、下は3秒ちょうど、上は8秒を3コマ超えるまでが範囲の内", async () => {
  const { FPS, outsideScene, SCENE_SEC } = await import(pathToFileURL(join(project, "src/parts/timeline.ts")));
  const [least, most] = [SCENE_SEC.least * FPS, SCENE_SEC.most * FPS];
  assert.deepEqual([least - 1, least, most + 3, most + 4].map(outsideScene), ["short", null, null, "long"]);
});

test("import.meta.main が無い Node でも、直に起こせば題を撮り、読み込むだけでは撮らない", async () => {
  /** その版の代わりに、読み込むときに import.meta.main を undefined にする */
  const old = join(work, "no-main.mjs");
  writeFileSync(
    old,
    `import { registerHooks } from "node:module";
registerHooks({ load(url, context, next) { const r = next(url, context); return url.endsWith(".ts") ? { ...r, source: String(r.source).replaceAll("import.meta.main", "undefined") } : r; } });
`,
  );
  const link = join(work, "title-link.ts");
  symlinkSync(join(project, "scripts/title.ts"), link);
  const importer = join(work, "importer.mjs");
  writeFileSync(importer, `await import(${JSON.stringify(pathToFileURL(join(project, "scripts/title.ts")).href)});\n`);
  extra.env = fakeRenderer(project);
  try {
    for (const path of [join(project, "scripts/title.ts"), link]) {
      const { code, out } = await node("--import", pathToFileURL(old).href, path, "sample");
      assert.equal(code, 0, out);
      assert.match(out, /題の1枚 →/, path);
    }
    const imported = await node("--import", pathToFileURL(old).href, importer, "sample");
    assert.deepEqual(imported, { code: 0, out: "" });
  } finally {
    extra.env = process.env;
  }
});

test("共通の部品から直に描いた画像でも止まる。声の読み込みでは止めない", () =>
  engine(async (url) => {
    await finish(url);
    const part = join(project, "src/parts/Portrait.tsx");
    writeFileSync(part, 'import { Img as P, staticFile } from "remotion";\nexport const Portrait = () => <P src={staticFile("portrait")} />;\n');
    try {
      const { code, out } = await step();
      assert.equal(code, 1, out);
      assert.match(out, /画像を直に描いている: src\/parts\/Portrait\.tsx/);
    } finally {
      rmSync(part);
    }
  }));

test("画像の形を文に書くだけなら止めず、描く形なら止める", () =>
  engine(async (url) => {
    await finish(url);
    const drawn = async (body) => {
      writeFileSync(at.figures, `${DRAWN}${body}\n`);
      return /画像を直に描いている/.test((await step()).out);
    };
    for (const words of ["export const T = () => <b>photo.png を開く</b>;", 'const label = "写真.jpg と <img> と url(x)";', "// staticFile() で .png を読まない", `const label = \`保存先は \${1}.png\`;`, 'const s = { mask: "url(#fade)" };', 'const s = { mask: "url( #fade)" };', 'const label = "開くのは photo.png";'])
      assert.equal(await drawn(words), false, words);
    for (const code of [
      'import p from "./p.png";',
      'import p from "./my photo.png";',
      'const p = require("./my photo.png");',
      'export const T = () => React.createElement("img", { src: "/p.png" });',
      'export const T = () => React.createElement("img", { src: "data:image/png;base64,AA" });',
      `const p = \`/images/\${name}.JPG?v=1\`;`,
      "export const T = () => <img src={p} />;",
      'const s = { backgroundImage: "url(p)" };',
      `const s = { background: \`url(\${staticFile(p)})\` };`,
      'import { Img as P } from "remotion";',
      "export const T = () => <R.Img src={p} />;",
      'const s = { background: "linear-gradient(red, blue), url(p)" };',
      'const bg = "url(p)";',
      `const p = \`\${staticFile(x)}\`;`,
    ])
      assert.equal(await drawn(code), true, code);
  }));

test("前の版の数え方の速さが残る設計図には、測り直しだけを案内する", () =>
  engine(async (url) => {
    await finish(url);
    edit(at.design, (d) => (d.meta.voice = { ...d.meta.voice, beats_per_sec: undefined, chars_per_sec: 4 }));
    const { code, out } = await step();
    assert.equal(code, 1, out);
    assert.match(out, /^次: voice\.ts pace /m);
    assert.equal(out.match(/^次: /gm).length, 1, out);
  }));

test("撮った後に、描くための束を一時フォルダに残さない", async () => {
  const temp = join(work, "temp");
  mkdirSync(temp);
  extra.env = { ...fakeRenderer(project), TMPDIR: temp };
  const { code, out } = await script("title.ts", "sample");
  extra.env = process.env;
  assert.equal(code, 0, out);
  assert.deepEqual(readdirSync(temp), []);
});

test("了承が無くても、コマを見る所までは進め、書き出しは止まる", () =>
  engine(async (url) => {
    await finish(url);
    edit(at.progress, (p) => {
      delete p.title;
      delete p.voice;
    });
    extra.env = fakeRenderer(project);
    const shot = await script("shots.ts", film, join(work, "away"));
    extra.env = process.env;
    assert.equal(shot.code, 0, shot.out);
    assert.equal((await step("done", "frames", said("見た"))).code, 0);
    const { code, out } = await render();
    assert.equal(code, 2);
    assert.match(out, /まだ声を選んでいない/);
  }));

test("場面の切り替え中は、前の場面の画像の出どころも出す", async () => {
  const { creditsAt } = await import(pathToFileURL(join(project, "src/parts/timeline.ts")));
  const scene = (...credits) => ({ images: credits.map((credit) => ({ credit })) });
  assert.deepEqual(creditsAt(scene(), scene("甲")), ["甲"]);
  assert.deepEqual(creditsAt(scene("乙"), scene("甲")), ["乙", "甲"]);
  assert.deepEqual(creditsAt(scene("甲"), scene("甲")), ["甲"]);
  assert.deepEqual(creditsAt(scene(null)), []);
});

test("切り替え中のコマでも、出どころの欠けは指摘に残し、ほかは残さない", () =>
  engine(async (url) => {
    await finish(url);
    const shoot = async (found) => {
      extra.env = { ...fakeRenderer(project), FAKE_FOUND: found };
      const { out } = await script("shots.ts", film, join(work, "enter"), "4");
      extra.env = process.env;
      return out;
    };
    assert.match(await shoot("画像の出どころが出ていない「甲」"), /s04-1-enter: 画像の出どころが出ていない/);
    assert.doesNotMatch(await shoot("文字が重なった"), /s04-1-enter/);
  }));

test("自分の動画を sample と名付けても、了承は飛ばせない", () =>
  engine(async (url) => {
    await finish(url);
    const [src, voice, keepSrc, keepVoice] = [paths("sample").src, paths("sample").voice, join(work, "keep-src"), join(work, "keep-voice")];
    renameSync(src, keepSrc);
    renameSync(voice, keepVoice);
    cpSync(at.src, src, { recursive: true });
    cpSync(at.voice, voice, { recursive: true });
    edit(paths("sample").progress, (p) => delete p.title);
    const { code, out } = await script("render.ts", "sample");
    renameSync(src, join(work, "mine-src"));
    renameSync(voice, join(work, "mine-voice"));
    renameSync(keepSrc, src);
    renameSync(keepVoice, voice);
    assert.equal(code, 2, out);
    assert.match(out, /まだ題の1枚を見て選んでいない/);
  }));

test("付属の見本の中身が、gate.ts の控えと同じ", async () => {
  const { code, out } = await script("step.ts", "sample");
  assert.equal(code, 0, `見本を変えたら、SAMPLE を ${gate.contentOf("sample")} に替える\n${out}`);
});

test("声を替えて一部だけ作り直すと、新旧の声が混ざる前に止まる", () =>
  engine(async (url) => {
    await finish(url);
    await pick(url, at.design, "8");
    const { code, out } = await make(url, "--only", "s02-1");
    assert.equal(code, 2, out);
    assert.match(out, /作り直す物に入っていない: s01-1,s03-1/);
  }));

test("声を選んだ後にエンジンの版が変われば、作る前に止まる", () => {
  let version = "1.0";
  return engine(
    async (url) => {
      await finish(url);
      version = "2.0";
      const { code, out } = await make(url);
      assert.equal(code, 2, out);
      assert.match(out, /にせ 1\.0.*にせ 2\.0.*が違う/);
    },
    { version: () => version },
  );
});

for (const [name, pace, target, want] of [
  ["場面が短い", 40, [0, 999], /場面2 は [\d.]+秒で短い（3〜8秒の外）: s02-1/],
  ["合計だけが短い", 8, [90, 99], /動画の長さは [\d.]+秒で短い（頼まれた 90〜99秒の外）/],
  ["合計だけが長い", 8, [10, 20], /動画の長さは [\d.]+秒で長い（頼まれた 10〜20秒の外）/],
])
  test(`声の長さが外れたとき、長いか短いかを言う: ${name}`, () =>
    engine(
      async (url) => {
        const path = join(work, "length.json");
        const d = whole();
        d.meta.target_sec = target;
        writeFileSync(path, JSON.stringify(d));
        await pick(url, path);
        const { code, out } = await run("voice.ts", "make", "--url", url, "--design", path, "--out", join(work, "length"));
        assert.equal(code, 1, out);
        assert.match(out, want);
        assert.match(out, /文の長さを直し（SKILL\.md の手順7）/);
      },
      { pace },
    ));

test("声が長すぎれば、作った直後に、絵を描く前に止まる", () =>
  engine(
    async (url) => {
      const path = join(work, "slow.json");
      writeFileSync(path, JSON.stringify(whole()));
      await pick(url, path);
      const { code, out } = await run("voice.ts", "make", "--url", url, "--design", path, "--out", join(work, "slow"));
      assert.equal(code, 1, out);
      assert.match(out, /3〜8秒の外）: s02-1/);
    },
    { pace: 4 },
  ));

test("読みが分かれる字のある文を知らせる", () =>
  engine(async (url) => {
    const d = whole();
    d.scenes[2].lines[0].speech = "決めた所の外を触れば、やり直しです。";
    const path = join(work, "doubt.json");
    writeFileSync(path, JSON.stringify(d));
    await pick(url, path);
    const to = ["--url", url, "--design", path, "--out", join(work, "doubt")];
    await run("voice.ts", "make", ...to);
    assert.match((await run("voice.ts", "readings", ...to)).out, /s03-1 .*\n.*\n {2}読みが分かれる字: 外・触/);
  }));

test("利用者の言葉が無い了承と、見せていない題の了承は記録しない", async () => {
  await engine(finish);
  assert.equal((await step("approve", "title", said(" "))).code, 2);
  assert.match((await step("approve", "title", "これでいい")).out, /これでいい が無いか、空/);
  edit(at.progress, (p) => delete p.still);
  const { code, out } = await step("approve", "title", said("いいね"));
  assert.equal(code, 2);
  assert.match(out, /見せる画像が無い/);
});

test("描画用のブラウザがプロジェクトに無ければ、取りに行かずに止まる", async () => {
  fakeRenderer(project);
  const { code, out } = await script("title.ts", "sample");
  assert.equal(code, 2);
  assert.match(out, /勝手には取りに行かない/);
});

test("書き出しは、名の似たほかの動画の MP4 を消さず、使った物の指紋を残す", async () => {
  await engine(finish);
  extra.env = { ...fakeRenderer(project), FAKE_SEC: secondsOf(film) };
  try {
    const other = paths(`${film}-raw`).mp4;
    writeFileSync(other, "できあがった動画");
    const { code, out } = await render();
    assert.equal(code, 0, out);
    assert.equal(readFileSync(other, "utf8"), "できあがった動画");
    assert.equal((await step()).code, 0);
    writeFileSync(wavOf(0), "替えた");
    assert.equal((await step()).code, 1);
  } finally {
    extra.env = process.env;
  }
});

test("公開の許可が無い画像があれば、書き出した後に知らせる", async () => {
  await engine(async (url) => {
    await finish(url);
    edit(at.design, (d) => (d.images = [picture({ license: "非公開に限る", credit: "見本の作者" })]));
    await step("approve", "images", said("自分で見るだけ"));
    mkdirSync(at.images, { recursive: true });
    writeFileSync(join(at.images, "hall.png"), "hall!");
    fakeShots();
    await step("done", "frames", said("無し"));
  });
  const { code, out } = await shoot({}, "render.ts", film);
  assert.equal(code, 0, out);
  assert.match(out, /公開の許可が無い画像がある: hall。/);
});

test("入口は動画の名から作るので、写した元の声を指さない", async () => {
  await engine(finish);
  writeFileSync(join(at.src, "entry.tsx"), 'import voice from "../../../public/voice/sample/manifest.json";\n');
  writeEntry(film);
  const entry = readFileSync(at.entry, "utf8");
  for (const [, name] of entry.matchAll(/(?:voice|films)\/([\w-]+)/g)) assert.equal(name, film);
});

test("線が字の上を通ることと、枠の重なりを見つけ、短い矢印の先を小さくする", async () => {
  const { arrowHead, crosses, overlaps } = await import(pathToFileURL(join(project, "src/parts/geometry.ts")));
  const words = { l: 100, t: 100, r: 300, b: 150 };
  assert.ok(
    crosses(
      [
        [90, 125],
        [200, 125],
      ],
      words,
    ),
  );
  assert.ok(
    !crosses(
      [
        [90, 90],
        [200, 90],
      ],
      words,
    ),
  );
  assert.ok(overlaps({ l: 280, t: 80, r: 400, b: 200 }, words));
  assert.ok(!overlaps({ l: 310, t: 80, r: 400, b: 200 }, words));
  assert.equal(arrowHead(10, 4), 4);
  assert.equal(arrowHead(10, 400), 31);
});

const modules = process.env.TEMPLATE_NODE_MODULES ?? join(plugin, "template/node_modules");
const uninstalled = !existsSync(join(modules, "typescript")) && "土台の pnpm install をしていない";
test("型の検査は、ほかの動画の作りかけで止めず、自分の誤りでは止める", { skip: uninstalled }, async () => {
  const typed = join(work, "typed");
  await run("new-project.ts", typed);
  symlinkSync(modules, join(typed, "node_modules"));
  const check = () => node("--input-type=module", "-e", `(await import(${JSON.stringify(pathToFileURL(join(typed, "scripts/gate.ts")).href)})).typecheck("sample")`);
  const wrong = 'export const figures: number = "a";\n';
  mkdirSync(join(typed, "src/films/half"));
  writeFileSync(join(typed, "src/films/half/figures.tsx"), wrong);
  const fine = await check();
  assert.equal(fine.code, 0, fine.out);
  /** 道具だけに掛ける、型を消すための決まりで、絵の部品を止めない */
  const drawn = join(typed, "src/films/sample/figures.tsx");
  writeFileSync(drawn, readFileSync(drawn, "utf8").replace("import type { FC }", "import { FC }"));
  const plain = await check();
  assert.equal(plain.code, 0, plain.out);
  writeFileSync(drawn, wrong);
  assert.equal((await check()).code, 2);
});

/** 文書にある命令を、上から順に、書いてあるとおりに流す */
const commandsOf = (text) => [...new Set([...text.matchAll(/`(node [^`\n]+)`|^(node .+)$/gm)].map((m) => m[1] ?? m[2]))];
const commandsIn = (file) => commandsOf(readFileSync(file, "utf8"));
const ORDER_SECTION = "\n## When another program orders the video\n";
const commandsAfter = (file) => commandsOf(readFileSync(file, "utf8").split(ORDER_SECTION)[1].split("\n## ")[0]);
const fillIn = (command, map) =>
  Object.entries(map)
    .reduce((c, [from, to]) => c.replaceAll(from, to), command)
    .split(" ")
    .slice(1);

test("SKILL.md とプロンプトの命令は、書いてあるとおりに流せる", () =>
  engine(async (url) => {
    await withPicture(url);
    const tried = join(work, "tried");
    const words = said("無し");
    const map = {
      "<root>": plugin,
      "{{TOOLS}}": tools,
      "<new folder>": join(work, "documented"),
      "<name>": film,
      "{{FILM}}": film,
      "{{SHOTS}}": join(work, "shots"),
      "<folder>": tried,
      "<ids>": "7,8",
      /** try を流す前は名が分からないので、その命令を埋めるときに探す */
      "<picked.wav>": () => triedWav(tried, { speaker: "7", engine: "にせ 1.0" }),
      "<words.txt>": words,
      "<viewer.json>": join(work, "viewer.json"),
      "<narration.json>": join(work, "narration.json"),
      "<polished.json>": join(work, "narration.json"),
    };
    extra.cwd = project;
    extra.env = { ...fakeRenderer(project), FAKE_SEC: secondsOf(film), TTS_URL: url };
    const skill = join(plugin, "skills/wakarium");
    try {
      /** 注文の節の命令は、注文を渡して流す（次の試験） */
      const ordered = new Set(commandsAfter(join(skill, "SKILL.md")));
      const all = ["SKILL.md", "references/design-prompt.md", "references/build-prompt.md"].flatMap((f) => commandsIn(join(skill, f)).map((c) => [f, c])).filter(([, c]) => !ordered.has(c));
      assert.ok(all.length >= 15, `命令が ${all.length} つしか見つからない`);
      for (const [file, command] of all) {
        const args = fillIn(command, map);
        assert.ok(!/[<{]/.test(args.join(" ")), `${file}: 差し込み口が残る「${command}」`);
        const { code, out } = await node(...args);
        assert.equal(code, 0, `${file}:「${command}」\n${out}`);
      }
    } finally {
      extra.cwd = undefined;
      extra.env = process.env;
    }
  }));

test("README の見本の命令は、書いてあるとおりに流せる", async () => {
  for (const file of ["README.md", "README.ja.md"]) {
    const there = join(work, file);
    mkdirSync(there);
    const [first, ...rest] = commandsIn(join(repo, file));
    extra.cwd = there;
    const made = await node(...fillIn(first, { "wakarium/plugins/wakarium": plugin }));
    assert.equal(made.code, 0, made.out);
    extra.cwd = join(there, "my-video");
    extra.env = { ...fakeRenderer(extra.cwd), FAKE_SEC: secondsOf("sample") };
    try {
      assert.ok(rest.length > 0);
      for (const command of rest) {
        const { code, out } = await node(...fillIn(command, {}));
        assert.equal(code, 0, `${file}:「${command}」\n${out}`);
      }
      assert.ok(existsSync(join(extra.cwd, "out/sample.mp4")));
    } finally {
      extra.cwd = undefined;
      extra.env = process.env;
    }
  }
});

test("SKILL.md の注文の節の命令は、注文を渡せば、書いてあるとおりに流せる", () =>
  engine(async (url) => {
    await finish(url);
    const commands = commandsAfter(join(plugin, "skills/wakarium/SKILL.md"));
    assert.ok(commands.length >= 6, commands.join("\n"));
    const material = join(work, "documented-material");
    mkdirSync(material, { recursive: true });
    for (const f of ["pr.json", "body.md", "diff.patch"]) writeFileSync(join(material, f), "{}");
    const path = join(work, "documented-order.json");
    const { title } = JSON.parse(readFileSync(at.design, "utf8")).meta;
    writeFileSync(path, JSON.stringify({ version: 1, order_id: "a", kind: "new", material_dir: material, audience: { who: null, knows: null }, message: null, include: null, avoid: null, title, voice: null, speed: null, example: null, note: null, max_bytes: 9e6 }));
    const map = { "<root>": plugin, "<new folder>": join(work, "documented-ordered"), "<name>": film, "<kind>": "material_insufficient", "<words.txt>": said("事実が無い") };
    extra.cwd = project;
    extra.env = { ...fakeRenderer(project), TTS_URL: url, WAKARIUM_ORDER: path, WAKARIUM_OWNER_PID: String(process.pid) };
    try {
      for (const command of commands) {
        /** 承認は、声を写した設計図と、撮った題の1枚が要る */
        if (command.includes("approve voice")) assert.equal((await script("check-design.ts", "--fill", at.design)).code, 0);
        if (command.includes("approve title")) fakeStill("still");
        const args = fillIn(command, map);
        assert.ok(!/[<{]/.test(args.join(" ")), `差し込み口が残る「${command}」`);
        const { code, out } = await node(...args);
        assert.equal(code, 0, `「${command}」\n${out}`);
      }
    } finally {
      extra.cwd = undefined;
      extra.env = process.env;
      for (const f of ["status.json", "result.json", "job.lock"]) rmSync(join(project, f), { force: true });
    }
  }));
