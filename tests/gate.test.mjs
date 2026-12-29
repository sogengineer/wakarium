import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { engine, node, run, sample, whole, work } from "./helpers.mjs";

const project = join(work, "gate");
await run("new-project.mjs", project);
const gate = await import(pathToFileURL(join(project, "scripts/gate.mjs")));
const { paths } = await import(pathToFileURL(join(project, "scripts/film.mjs")));
const film = "demo";
const at = paths(film);
const step = (...args) => node(join(project, "scripts/step.mjs"), film, ...args);
const render = () => node(join(project, "scripts/render.mjs"), film);
const edit = (path, change) => {
  const d = JSON.parse(readFileSync(path, "utf8"));
  change(d);
  writeFileSync(path, JSON.stringify(d));
};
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

const finish = async (url) => {
  mkdirSync(at.src, { recursive: true });
  cpSync(join(sample, "facts.md"), join(at.src, "facts.md"));
  writeFileSync(at.design, JSON.stringify(whole()));
  for (const f of ["entry.tsx", "figures.tsx"]) writeFileSync(join(at.src, f), 'import "../../parts/theme";\n');
  await step("done", "viewer", "何の動画かを言えた");
  const voice = ["--url", url, "--speaker", "7", "--design", at.design, "--out", at.voice];
  assert.equal((await run("voice.mjs", "pace", ...voice)).code, 0);
  await step("approve", "voice", "7番がいい");
  const made = await run("voice.mjs", "make", ...voice);
  assert.equal(made.code, 0, made.out);
  await step("done", "readings", "無し");
  fakeStill("絵1");
  await step("approve", "title", "これでいい");
  fakeShots();
  await step("done", "frames", "無し");
  fakeRender();
};

const stops = async (want, spoil) => {
  await spoil();
  const { code, out } = await step();
  assert.equal(code, 1, out);
  assert.match(out, want);
  assert.match(out, /次: /);
};

test("手順がそろえば全部済み、1つ崩れれば、そこで止まって次の命令を言う", () =>
  engine(async (url) => {
    await finish(url);
    const all = await step();
    assert.equal(all.code, 0, all.out);
    assert.equal(JSON.parse(readFileSync(at.progress, "utf8")).title.words, "これでいい");

    const BROKEN = {
      題の了承が無い: [/まだ題の1枚を見て選んでいない/, () => edit(at.progress, (p) => delete p.title), true],
      了承の後に題の見た目が変わった: [/題の1枚の見た目が変わった/, () => fakeStill("絵2"), true],
      声の了承が無い: [/まだ声を選んでいない/, () => edit(at.progress, (p) => delete p.voice), true],
      了承の後に声の速さが変わった: [/声か速さが変わった/, () => edit(at.design, (d) => (d.meta.voice.speed = 1.15)), true],
      字幕だけ直して声が古い: [/いまの設計図の文と違う: s03-1/, () => edit(at.design, (d) => (d.scenes[2].lines[0].caption = d.scenes[2].narration = "取り置きを頼んだ本は、ほかの人には貸し出しません。")), true],
      声のファイルが違う: [/いまの設計図の文と違う: s02-1/, () => cpSync(join(at.voice, "s01-1.wav"), join(at.voice, "s02-1.wav")), true],
      声が無音: [/無音のまま/, () => edit(at.manifest, (m) => (m.speaker = null)), true],
      読みを確かめていない: [/まだ確かめていない/, () => edit(at.manifest, (m) => (m.lines[1].kana = "チガウ")), true],
      見せた後に話が変わった: [/見せた後に/, () => edit(at.design, (d) => (d.scenes[4].message = "別のこと")), true],
      ほかの動画の部品を読む: [/ほかの動画の部品.*sample\/figures/, () => writeFileSync(join(at.src, "figures.tsx"), 'import { figures } from "../sample/figures";\n'), true],
      検査の後に絵が変わった: [/検査の後に/, () => writeFileSync(join(at.src, "figures.tsx"), "export {};\n"), true],
      コマを見ていない: [/まだ見終えていない/, () => edit(at.progress, (p) => delete p.frames), true],
      "MP4 が古い": [/MP4 が古い/, () => edit(at.made, (m) => (m.inputs = "前の物")), false],
    };
    for (const [name, [want, spoil, blocksRender]] of Object.entries(BROKEN)) {
      await finish(url);
      await stops(want, spoil).catch((e) => {
        throw new Error(`${name}: ${e.message}`);
      });
      if (!blocksRender) continue;
      const r = await render();
      assert.equal(r.code, 2, name);
      assert.match(r.out, want, name);
    }
  }));

test("声が長すぎれば、作った直後に、絵を描く前に止まる", () =>
  engine(async (url) => {
    mkdirSync(at.src, { recursive: true });
    const d = whole();
    d.meta.voice = { speaker: "7", speed: 1, chars_per_sec: 6 };
    const path = join(work, "slow.json");
    writeFileSync(path, JSON.stringify(d));
    const { code, out } = await run("voice.mjs", "make", "--url", url, "--speaker", "7", "--design", path, "--out", join(work, "slow"));
    assert.equal(code, 1, out);
    assert.match(out, /3〜8秒の外）: s02-1/);
  }, 3));

test("読みが分かれる字のある文を知らせる", () =>
  engine(async (url) => {
    const d = whole();
    d.meta.voice = { speaker: "7", speed: 1, chars_per_sec: 6 };
    d.scenes[2].lines[0].speech = "決めた所の外を触れば、やり直しです。";
    const path = join(work, "doubt.json");
    writeFileSync(path, JSON.stringify(d));
    const to = ["--url", url, "--speaker", "7", "--design", path, "--out", join(work, "doubt")];
    await run("voice.mjs", "make", ...to);
    assert.match((await run("voice.mjs", "readings", ...to)).out, /s03-1 .*\n.*\n {2}読みが分かれる字: 外・触/);
  }));

test("利用者の言葉が空の了承と、見せていない題の了承は記録しない", async () => {
  await engine(finish);
  assert.equal((await step("approve", "title", " ")).code, 2);
  edit(at.progress, (p) => delete p.still);
  const { code, out } = await step("approve", "title", "いいね");
  assert.equal(code, 2);
  assert.match(out, /見せる画像が無い/);
});

test("描画用のブラウザがプロジェクトに無ければ、取りに行かずに止まる", async () => {
  const { code, out } = await node(join(project, "scripts/title.mjs"), "sample");
  assert.equal(code, 2);
  assert.match(out, /勝手には取りに行かない/);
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
