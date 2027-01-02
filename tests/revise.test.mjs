import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test as every } from "node:test";
import { pathToFileURL } from "node:url";
import { engine, extra, fakeRenderer, node, run, sample, typescript, whole, work } from "./helpers.mjs";
import { repo } from "./plugin.mjs";

/** 部品を実際に動かして見るので、部品の無い土台では確かめられない */
const uninstalled = !existsSync(typescript) && "土台の pnpm install をしていない";
const test = (name, use) => every(name, { skip: uninstalled }, use);

const first = join(work, "first");
const second = join(work, "second");
await run("new-project.ts", first);
await run("new-project.ts", second);
const load = (name) => import(pathToFileURL(join(second, name)));
const gate = await load("scripts/gate.ts");
const { sceneShas } = await load("scripts/scene-sha.ts");
const { drawAlone } = await load("scripts/pictures.ts");
const { paths } = await load("scripts/film.ts");
const { delegated, faults, HOWS } = await load("scripts/order.ts");
const film = "demo";
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const put = (path, value) => writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const orderPath = join(work, "the-order.json");

/** 元の作業フォルダの全ファイルの中身。直しは、ここを1バイトも変えない */
const contents = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.parentPath.includes("node_modules"))
    .map((e) => join(e.parentPath, e.name))
    .sort()
    .map((f) => [f, sha256(f)]);

const within = async (env, use) => {
  extra.env = env;
  try {
    return await use();
  } finally {
    extra.env = process.env;
  }
};
const envFor = (project, url) => ({ ...fakeRenderer(project), WAKARIUM_ORDER: orderPath, WAKARIUM_OWNER_PID: String(process.pid), TTS_URL: url });

const material = join(work, "material");
mkdirSync(material);
put(join(material, "pr.json"), { number: 1 });
put(join(material, "body.md"), "架空の本文");
put(join(material, "diff.patch"), "架空の差分");
const { title } = whole().meta;
const NEW = { version: 1, order_id: "order-1", kind: "new", material_dir: material, audience: { who: null, knows: null }, message: null, include: null, avoid: null, title, voice: { speaker: "7", name: "声A（ふつう）" }, speed: null, example: null, note: null, max_bytes: 9e6 };
const DECIDED = ["audience.who", "audience.knows", "message", "include", "example", "length"].map((field) => ({ field, value: `${field} の値`, why: "架空の理由" }));

/** 場面ごとの絵と、場面4で出て場面9で進む道しるべを持つ、架空の絵 */
const FIGURES = `import type { FC } from "react";
import { useCurrentFrame } from "remotion";
import { useScene } from "../../parts/motion";

${Array.from({ length: 11 }, (_, i) => `const S${i + 1}: FC = () => <div>絵${i + 1}番</div>;`).join("\n")}
/** FAKE_CLOCK の間は、場面の初めの短い間だけ、場面の始まる時刻で絵が決まる */
const Clocked: FC = () => <div>絵9番{process.env.FAKE_CLOCK && useCurrentFrame() < 14 ? useScene().from : ""}</div>;

export const figures: Record<number, FC> = { ${Array.from({ length: 11 }, (_, i) => `${i + 1}: ${i + 1 === 9 ? "Clocked" : `S${i + 1}`}`).join(", ")} };
export const roadmap = { labels: ["頼む", "待つ", "借りる"], show: { scene: 4 }, at: { 4: 0, 9: 1 } };
`;

/** 直しの元になる動画を、新しい注文で1本書き出す */
const firstArgs = join(work, "first-args.txt");
const makeFirst = () =>
  engine(async (url) => {
    put(orderPath, NEW);
    await within({ ...envFor(first, url), FAKE_ARGS: firstArgs }, async () => {
      const at = paths(film, first);
      const script = async (name, ...args) => {
        const { code, out } = await node(join(first, "scripts", name), ...args);
        assert.equal(code, 0, `${name} ${args.join(" ")}: ${out}`);
      };
      const said = join(work, "said.txt");
      put(said, "無し");
      await script("job.ts", "start", film);
      cpSync(join(sample, "facts.md"), join(at.src, "facts.md"));
      put(at.design, whole());
      await script("check-design.ts", "--fill", at.design);
      put(at.figures, FIGURES);
      put(at.decisions, DECIDED);
      await script("step.ts", film, "done", "viewer", said);
      await script("step.ts", film, "done", "polish", said);
      await script("step.ts", film, "approve", "voice", "--order");
      const voiced = await run("voice.ts", "make", "--url", url, "--design", at.design, "--out", at.voice);
      assert.equal(voiced.code, 0, voiced.out);
      await script("step.ts", film, "done", "readings", said);
      await script("title.ts", film);
      await script("step.ts", film, "approve", "title", "--order");
      await script("shots.ts", film, join(work, "frames"));
      await script("step.ts", film, "done", "frames", said);
      const timing = await import(pathToFileURL(join(first, "scripts/film.ts")));
      extra.env = { ...extra.env, FAKE_SEC: String(timing.scenesOf(film).reduce((sum, scene) => sum + scene.length, 0) / 30) };
      await script("render.ts", film);
    });
  });

await makeFirst();
const source = paths(film, first);
const made = join(first, "result.json");
const FIX = { scene_id: 5, how: "reading", note: "「行」は「ぎょう」と読む" };
const REVISE = { version: 1, order_id: "order-2", kind: "revise", base: { project_dir: first, order_id: "order-1", design_sha: json(made).design_sha }, fixes: [FIX, { scene_id: 8, how: "remove", note: null }], max_bytes: 9e6 };
const give = (change = () => {}) => {
  const order = structuredClone(REVISE);
  change(order);
  put(orderPath, order);
};

const BAD_ORDERS = {
  欄が無い: [(o) => delete o.fixes, "fixes", /fixes が無い/],
  元が無い: [(o) => delete o.base, "base", /base が無い/],
  入れ子の欄が無い: [(o) => delete o.base.design_sha, "base.design_sha", /が無い/],
  知らない欄: [(o) => (o.visibility = "public"), "visibility", /知らない欄 visibility/],
  元の知らない欄: [(o) => (o.base.extra = 1), "base.extra", /知らない欄/],
  直しの知らない欄: [(o) => (o.fixes[0].speed = 1), "fixes.speed", /知らない欄/],
  null_にできない: [(o) => (o.base = null), "base", /null にできない/],
  元の場所が相対: [(o) => (o.base.project_dir = "first"), "base.project_dir", /始まる場所でない/],
  空の並び: [(o) => (o.fixes = []), "fixes", /1つ以上/],
  並びでない: [(o) => (o.fixes = {}), "fixes", /1つ以上の並びでない/],
  中身がオブジェクトでない: [(o) => (o.fixes = [5]), "fixes", /オブジェクトでない/],
  場面の番号が文字列: [(o) => (o.fixes[0].scene_id = "5"), "fixes.scene_id", /整数でない/],
  知らない直し方: [(o) => (o.fixes[0].how = "color"), "fixes.how", /どれでもない/],
  書き足しが長い: [(o) => (o.fixes[0].note = "あ".repeat(301)), "fixes.note", /301字/],
  場面と直し方の重なり: [(o) => (o.fixes = [FIX, FIX]), "fixes", /重なる/],
  外すとほかの直し: [(o) => (o.fixes = [FIX, { ...FIX, how: "remove" }]), "fixes", /並べられない/],
  上限が文字列: [(o) => (o.max_bytes = "10"), "max_bytes", /整数でない/],
};

test("新しい注文の動画は、後で描き直す絵と同じように、1ページで順に書き出す", () => {
  const runs = readFileSync(firstArgs, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(runs.length, 3, "MP4 と、場面を見比べる値の絵と音");
  for (const args of runs) assert.ok(args.includes("--concurrency=1"), args.join(" "));
  assert.equal(json(source.made).one_page, true);
});

test("様子を読むだけの呼び出しは、絵を描かない", () =>
  engine(async (url) => {
    const project = await newProject("looking");
    give();
    const log = join(work, "looking-args.txt");
    await within({ ...envFor(project, url), FAKE_ARGS: log }, async () => {
      await begin(project);
      await reread(project, url);
      for (const what of ["viewer", "polish", "readings"]) await ok(project, "step.ts", film, "done", what, join(work, "said.txt"));
      rmSync(log, { force: true });
      const { out } = await script(project, "step.ts", film);
      assert.match(out, /まだ元の動画と比べていない/);
      assert.ok(!existsSync(log));
    });
  }));

test("直しの注文の形の誤りは、欄と理由を返す。正しい注文には、指摘が無い", () => {
  assert.deepEqual(faults(structuredClone(REVISE)), []);
  assert.deepEqual(faults({ ...structuredClone(REVISE), fixes: HOWS.map((how, i) => ({ scene_id: i + 2, how, note: null })) }), []);
  for (const [name, [spoil, field, want]] of Object.entries(BAD_ORDERS)) {
    const order = structuredClone(REVISE);
    spoil(order);
    const found = faults(order);
    assert.ok(
      found.some((f) => f.field === field && want.test(f.message)),
      `${name}: ${JSON.stringify(found)}`,
    );
  }
});

test("README の直しの注文の例は、そのまま形の検査に通る", () => {
  for (const file of ["README.md", "README.ja.md"]) {
    const blocks = [...readFileSync(join(repo, file), "utf8").matchAll(/^```json\n([\s\S]*?)^```$/gm)].map(([, body]) => JSON.parse(body));
    const examples = blocks.filter((o) => o.kind === "revise");
    assert.equal(examples.length, 1, file);
    assert.deepEqual(faults(examples[0]), [], file);
  }
});

test("直しの注文に声・速さ・見る人などを書くと、新しい注文にするよう欄ごとに返す", () => {
  const found = faults({ ...structuredClone(REVISE), voice: NEW.voice, speed: 1.1, audience: NEW.audience, title });
  for (const field of ["voice", "speed", "audience", "title"])
    assert.ok(
      found.some((f) => f.field === field && f.message.includes(`${field} を受けない`) && f.message.includes("新しい注文にする")),
      `${field}: ${JSON.stringify(found)}`,
    );
});

const check = async (url) => {
  const { out } = await within({ ...process.env, TTS_URL: url }, () => node(join(second, "scripts/order.ts"), "check", orderPath));
  return JSON.parse(out);
};
const start = async (url, project = second, name = film) => {
  const { code, out } = await within(envFor(project, url), () => node(join(project, "scripts/job.ts"), "start", name));
  assert.equal(code, 1, out);
  return JSON.parse(out).error;
};
/** 確かめる間だけ、ファイルを書き換える */
const spoiled = async (path, change, use) => {
  const kept = readFileSync(path);
  put(path, change(kept.toString()));
  try {
    await use();
  } finally {
    writeFileSync(path, kept);
  }
};
const recorded = (field, want) => {
  const { outcome, error } = json(join(second, "result.json"));
  assert.deepEqual([outcome, error.kind, error.field], ["failed", "order_invalid", field], error.message);
  assert.match(error.message, want);
};
const clear = () => {
  for (const f of ["src/films/demo", "public/voice/demo", "result.json", "status.json", "job.lock"]) rmSync(join(second, f), { recursive: true, force: true });
};

test("元の動画が注文の指した物と違えば、頼む前の検査も作業の開始も、欄と理由を返し、エンジンを呼ばない", () =>
  engine(async (url, asked) => {
    const before = contents(first);
    give();
    const fine = await check(url);
    assert.deepEqual([fine.ok, fine.order_id, fine.errors, fine.voice.checked], [true, "order-2", [], false]);

    const differs = async (field, want) => {
      const told = await check(url);
      assert.deepEqual(
        told.errors.map((e) => [e.kind, e.field]),
        [["order_invalid", field]],
        JSON.stringify(told.errors),
      );
      assert.match(told.errors[0].message, want);
      clear();
      await start(url);
      recorded(field, want);
    };
    for (const [change, field, want] of [
      [(o) => (o.base.order_id = "other"), "base.order_id", /注文の番号/],
      [(o) => (o.base.design_sha = "0"), "base.design_sha", /design_sha が/],
      [(o) => (o.base.project_dir = join(work, "none")), "base.project_dir", /result\.json が無い/],
      [(o) => (o.fixes[0].scene_id = 99), "fixes", /場面99 が、元の動画に無い/],
    ]) {
      give(change);
      await differs(field, want);
    }
    give();
    for (const [path, change, field, want] of [
      [made, (t) => t.replace('"made"', '"failed"'), "base.project_dir", /できていない/],
      [source.mp4, () => "other", "base.project_dir", /MP4/],
      /** 同じ設計図で絵だけ違う、後の書き出しの絵と記録が残った形 */
      [source.made, (t) => JSON.stringify({ ...JSON.parse(t), mp4: "0" }), "base.project_dir", /書き出しの記録/],
      [source.design, (t) => `${t}\n`, "base.design_sha", /設計図/],
      /** 1ページで順に描いた印の無い、前の道具の動画 */
      [source.made, (t) => JSON.stringify({ ...JSON.parse(t), one_page: undefined }), "base.project_dir", /新しい注文にする/],
    ])
      await spoiled(path, change, () => differs(field, want));
    assert.deepEqual(contents(first), before, "元の作業フォルダは読むだけ");
    assert.deepEqual(asked, [], "声のエンジンを呼ばない");
  }));

test("絵のコード・秒の数え方・今の決まり・動画の名前が合わなければ、作業を始めない", () =>
  engine(async (url, asked) => {
    give();
    const refused = async (want, name = film) => {
      clear();
      await start(url, second, name);
      recorded("base.project_dir", want);
    };
    await spoiled(
      source.figures,
      (t) => `${t}\n`,
      () => refused(/書き出した後に/),
    );
    await spoiled(
      join(first, "src/parts/timeline.ts"),
      (t) => `${t}\n`,
      () => refused(/秒の数え方が違う/),
    );
    await refused(/元と同じ「demo」/, "other");

    /** 今の検査に外れる設計図でも、書き出した時の記録とは合っている所を作る */
    const design = JSON.parse(readFileSync(source.design, "utf8"));
    design.scenes[1].on_screen_text.headline = "あ".repeat(60);
    await spoiled(
      source.design,
      () => JSON.stringify(design),
      () =>
        spoiled(
          made,
          (t) => t.replace(REVISE.base.design_sha, sha256(source.design)),
          () =>
            spoiled(
              source.made,
              (t) => JSON.stringify({ ...JSON.parse(t), inputs: gate.inputsOf(film, first) }),
              async () => {
                give((o) => (o.base.design_sha = sha256(source.design)));
                await refused(/今の決まりに合わない[\s\S]*見出し60字/);
              },
            ),
        ),
    );
    assert.deepEqual(asked, [], "声のエンジンを呼ばない");
  }));

test("元と同じ作業フォルダや、入れ子のフォルダでは始めず、元は何も変わらない", () =>
  engine(async (url, asked) => {
    give();
    const inner = join(first, "inner");
    await run("new-project.ts", inner);
    /** にせの道具を置くのは試験なので、中身を控える前に置く */
    for (const project of [first, inner]) fakeRenderer(project);
    const before = contents(first);
    for (const project of [first, inner]) {
      const error = await start(url, project);
      assert.deepEqual([error.kind, error.field], ["order_invalid", "base.project_dir"]);
      assert.match(error.message, /同じか、その中/);
    }
    const failed = await within(envFor(first, url), () => node(join(first, "scripts/job.ts"), "fail", film, "internal", orderPath));
    assert.equal(failed.code, 1, failed.out);
    assert.deepEqual(contents(first), before);
    assert.deepEqual(asked, []);
    rmSync(inner, { recursive: true, force: true });

    /** 元が作業フォルダの中にある向きは、元の外に結果を書けるので、理由を残して断る */
    const kept = join(second, "kept");
    cpSync(first, kept, { recursive: true, filter: (f) => !f.includes("node_modules") });
    const was = contents(kept);
    give((o) => (o.base.project_dir = kept));
    await start(url);
    recorded("base.project_dir", /作業フォルダの中にある/);
    assert.deepEqual(contents(kept), was);
    rmSync(kept, { recursive: true, force: true });
  }));

test("出力先などが元とリンクでつながっていれば始めず、元は何も変わらない", () =>
  engine(async (url) => {
    give();
    const LINKS = {
      出力のフォルダ: (p) => symlinkSync(join(first, "out"), join(p, "out")),
      動画の置き先: (p) => {
        mkdirSync(join(p, "out"));
        symlinkSync(source.mp4, paths(film, p).mp4);
      },
      声のフォルダ: (p) => {
        mkdirSync(join(p, "public/voice"), { recursive: true });
        symlinkSync(source.voice, paths(film, p).voice);
      },
      同じ実体の動画: (p) => {
        mkdirSync(join(p, "out"));
        linkSync(source.mp4, paths(film, p).mp4);
      },
    };
    for (const [name, link] of Object.entries(LINKS)) {
      const project = await newProject(`linked-${name}`);
      fakeRenderer(project);
      link(project);
      const before = contents(first);
      const error = await start(url, project);
      assert.deepEqual([error.kind, error.field], ["order_invalid", "base.project_dir"], name);
      assert.match(error.message, /リンクでつながっている/, name);
      assert.deepEqual(contents(first), before, name);
      assert.ok(!existsSync(join(project, "result.json")), `${name}: つながった先に書かないよう、何も書かない`);
      rmSync(project, { recursive: true, force: true });
    }
  }));

test("直しの途中で声や見る人が元と変わるか、頼まれずに場面が無くなれば、設計図の検査で止まる", async () => {
  const at = paths(film);
  clear();
  mkdirSync(join(second, "src/films"), { recursive: true });
  cpSync(source.src, at.src, { recursive: true });
  give();
  const checked = async (change) => {
    const design = JSON.parse(readFileSync(source.design, "utf8"));
    change(design);
    put(at.design, design);
    return within(envFor(second, ""), () => node(join(second, "scripts/check-design.ts"), "--fill", at.design));
  };
  const same = await checked(() => {});
  assert.equal(same.code, 0, same.out);
  for (const [change, want] of [
    [(d) => (d.meta.audience.who = `${d.meta.audience.who}と司書`), /見る人が、元の動画と違う/],
    [(d) => d.meta.audience.knows.push("蔵書"), /見る人が、元の動画と違う/],
    [(d) => d.scenes.splice(4, 1), /場面5 が、外すと頼まれていないのに無い/],
    [(d) => ([d.scenes[3], d.scenes[4]] = [d.scenes[4], d.scenes[3]]), /並びが元と違う/],
  ]) {
    const { code, out } = await checked(change);
    assert.equal(code, 1, out);
    assert.match(out, want);
  }
  /** 外すと頼まれた場面は、番号を詰めずに飛んでよい */
  const removed = await checked((d) => d.scenes.splice(7, 1));
  assert.doesNotMatch(removed.out, /scene_id|頼まれていないのに/);

  /** --fill は声を voice.json から写すので、そちらを変える */
  const voice = join(at.src, "voice.json");
  for (const more of [{ speaker: "8" }, { speed: 1.1 }]) {
    await spoiled(
      voice,
      (t) => JSON.stringify({ ...JSON.parse(t), ...more }),
      async () => {
        const { code, out } = await checked(() => {});
        assert.equal(code, 1, out);
        assert.match(out, /声か速さが、元の動画と違う/);
      },
    );
  }
});

const newProject = async (name) => {
  const project = join(work, name);
  await run("new-project.ts", project);
  return project;
};
const script = (project, name, ...args) => node(join(project, "scripts", name), ...args);
const ok = async (project, name, ...args) => {
  const { code, out } = await script(project, name, ...args);
  assert.equal(code, 0, `${name} ${args.join(" ")}: ${out}`);
  return out;
};
const begin = async (project) => JSON.parse(await ok(project, "job.ts", "start", film));
const calls = (asked) => asked.filter((a) => /audio_query|synthesis/.test(a)).length;
const voice = (project, url, ...more) => run("voice.ts", "make", "--url", url, "--design", paths(film, project).design, "--out", paths(film, project).voice, ...more);
const edit = (path, from, to) => {
  const text = readFileSync(path, "utf8");
  assert.ok(text.includes(from), `${path} に ${from} が無い`);
  writeFileSync(path, text.replace(from, to));
};
const change = (path, make) => {
  const value = json(path);
  make(value);
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};
const sceneOf = (design, id) => design.scenes.find((s) => s.scene_id === id);
const decide = (project, field, value) => change(paths(film, project).decisions, (d) => d.push({ field, value, why: "架空の理由" }));
const reread = async (project, url) => {
  change(paths(film, project).design, (d) => (sceneOf(d, 5).lines[0].speech = sceneOf(d, 5).lines[0].speech.replace("本は", "ほんは")));
  await ok(project, "check-design.ts", "--fill", paths(film, project).design);
  const made = await voice(project, url);
  assert.equal(made.code, 0, made.out);
  decide(project, "fixes.5.reading", "かなで書いた");
};
const finish = async (project) => {
  const said = join(work, "said.txt");
  for (const what of ["viewer", "polish", "readings"]) await ok(project, "step.ts", film, "done", what, said);
  await ok(project, "title.ts", film);
  await ok(project, "step.ts", film, "approve", "title", "--order");
  await ok(project, "shots.ts", film, join(work, "frames"));
  await ok(project, "step.ts", film, "done", "frames", said);
  const timing = await import(pathToFileURL(join(project, "scripts/film.ts")));
  extra.env = { ...extra.env, FAKE_SEC: String(timing.scenesOf(film).reduce((sum, scene) => sum + scene.length, 0) / 30) };
  await ok(project, "render.ts", film);
};
/** 音のファイル名には中身の指紋が入るので、一覧から引く */
const wavOf = (at, id) => join(at.voice, json(at.manifest).lines.find((l) => l.line_id === id).file);
const wavs = (project) =>
  readdirSync(paths(film, project).voice)
    .filter((f) => f.endsWith(".wav"))
    .map((f) => [f, sha256(join(paths(film, project).voice, f))]);

test("指した場面だけを直して外し、ほかの場面の番号・声・絵は元のまま書き出す", () =>
  engine(async (url, asked) => {
    const project = await newProject("revised");
    const before = contents(first);
    give();
    await within(envFor(project, url), async () => {
      const told = await begin(project);
      assert.deepEqual([told.finished, told.revise.removed, told.revise.not_removed], [false, [8], []]);
      assert.equal(calls(asked), 0, "始めるだけでは、声を作らない");
      const still = await voice(project, url);
      assert.equal(still.code, 0, still.out);
      assert.equal(calls(asked), 0, "文を変えていなければ、声を作らない");
      const early = await script(project, "shots.ts", film, join(work, "frames"));
      assert.match(early.out, /おまかせで決めた物と理由が無い: fixes\.5\.reading/);
      decide(project, "fixes.5.reading", "かなで書いた");
      const untouched = await script(project, "shots.ts", film, join(work, "frames"));
      assert.match(untouched.out, /場面5 の直し（reading）が入っていない/);
      change(paths(film, project).decisions, (d) => d.pop());
      await reread(project, url);
      assert.equal(calls(asked), 2, "変えた1文だけを作る");
      await finish(project);
    });
    const done = json(join(project, "result.json"));
    const old = json(made);
    assert.deepEqual([done.outcome, done.changed_scenes, done.order_id], ["made", [], "order-2"]);
    assert.deepEqual(
      done.scenes.map((s) => s.scene_id),
      old.scenes.map((s) => s.scene_id).filter((id) => id !== 8),
    );
    for (const s of done.scenes) {
      const was = old.scenes.find((o) => o.scene_id === s.scene_id).content_sha;
      assert.match(s.content_sha, /^[0-9a-f]{64}$/);
      assert.equal(s.content_sha === was, s.scene_id !== 5, `場面${s.scene_id}`);
    }
    assert.deepEqual(done.used, old.used);
    assert.deepEqual(
      done.decisions.map((d) => d.field),
      ["fixes.5.reading", "fixes.8.remove", "length"],
    );
    const was = new Map(wavs(first));
    assert.deepEqual(
      wavs(project).filter(([f, value]) => was.get(f) !== value),
      [[`${json(paths(film, project).manifest).lines.find((l) => l.line_id === "s05-1").sha}.wav`, sha256(join(paths(film, project).voice, json(paths(film, project).manifest).lines.find((l) => l.line_id === "s05-1").file))]],
    );
    assert.deepEqual(contents(first), before);

    await within(envFor(project, url), async () => assert.equal((await begin(project)).finished, true));
    assert.deepEqual(json(join(project, "result.json")), done);

    const SPOILS = {
      絵: [[2], (p) => edit(paths(film, p).figures, "絵2番", "別の絵")],
      字: [[3], (p) => change(paths(film, p).design, (d) => (sceneOf(d, 3).on_screen_text.headline = "別の見出し"))],
      声: [
        [6],
        (p) => {
          const { manifest } = paths(film, p);
          const wav = wavOf(paths(film, p), "s06-1");
          writeFileSync(wav, Buffer.concat([readFileSync(wav), Buffer.alloc(2)]));
          change(manifest, (m) => (m.lines.find((l) => l.line_id === "s06-1").sha = gate.shaOf(wav)));
        },
      ],
      /** 題の場面は字幕を描かない */
      共有の部品: [[2, 3, 4, 6, 7, 9, 10, 11], (p) => edit(join(p, "src/parts/Film.tsx"), "top: 920", "top: 900")],
      /** 声のファイルも絵も元のままで、鳴り方だけが変わる */
      鳴り方: [[6], (p) => edit(join(p, "src/parts/Film.tsx"), "<Audio src=", "<Audio volume={scene.id === 6 ? 0 : 1} src=")],
    };
    for (const [name, [want, spoil]] of Object.entries(SPOILS)) {
      const copy = join(work, `spoiled-${name}`);
      cpSync(project, copy, { recursive: true });
      spoil(copy);
      const says = new RegExp(`指していない場面が変わった: 場面${want.join("・")}\n`);
      await within({ ...envFor(copy, url), FAKE_SEC: extra.env.FAKE_SEC }, async () => {
        for (const [tool, ...args] of [
          ["shots.ts", film, join(work, "frames")],
          ["render.ts", film],
        ]) {
          const { code, out } = await script(copy, tool, ...args);
          assert.notEqual(code, 0, `${name}: ${out}`);
          assert.match(out, says, name);
        }
        const why = join(work, "why.txt");
        put(why, "直せない");
        await ok(copy, "job.ts", "fail", film, "check_failed", why);
      });
      const failed = json(join(copy, "result.json"));
      assert.deepEqual([failed.outcome, failed.changed_scenes], ["failed", want], name);
    }

    /** 絵に出ない書き換えでも、重なる間の絵は比べられないので、共有のファイルは元のままにする */
    const touched = join(work, "touched-shared");
    cpSync(project, touched, { recursive: true });
    const theme = join(touched, "src/parts/theme.ts");
    writeFileSync(theme, `${readFileSync(theme, "utf8")}\n`);
    const refused = await within(envFor(touched, url), () => script(touched, "shots.ts", film, join(work, "frames")));
    assert.notEqual(refused.code, 0, refused.out);
    assert.match(refused.out, /場面どうしで共有するファイルが変わった: src\/parts\/theme\.ts\n/);

    /** 声の一覧と合わない声は、絵を比べる前の手順で止まる。それでも番号を返す */
    const early = join(work, "stopped-early");
    cpSync(project, early, { recursive: true });
    const wav = wavOf(paths(film, early), "s06-1");
    writeFileSync(wav, Buffer.concat([readFileSync(wav), Buffer.alloc(2)]));
    await within(envFor(early, url), async () => {
      const { out } = await script(early, "shots.ts", film, join(work, "frames"));
      assert.match(out, /声が、いまの設計図の文と違う: s06-1/);
      await ok(early, "job.ts", "fail", film, "check_failed", join(work, "why.txt"));
    });
    assert.deepEqual(json(join(early, "result.json")).changed_scenes, [6]);

    for (const [name, more, says] of [
      ["engine", (d) => (d.meta.voice.engine = "別の版"), /声か速さかエンジンが、元の動画と違う/],
      ["audience", (d) => (d.meta.audience.who = `${d.meta.audience.who}と司書`), /見る人が、元の動画と違う/],
    ]) {
      const copy = join(work, `changed-${name}`);
      cpSync(project, copy, { recursive: true });
      change(paths(film, copy).design, more);
      const { code, out } = await within(envFor(copy, url), () => script(copy, "shots.ts", film, join(work, "frames")));
      assert.notEqual(code, 0, out);
      assert.match(out, says);
    }
  }));

test("指していない場面の声は、指定しても作り直さず、指定を忘れた変更があれば止まる", () =>
  engine(async (url, asked) => {
    const project = await newProject("voiced");
    give((o) => (o.fixes = [{ scene_id: 5, how: "picture", note: null }]));
    await within(envFor(project, url), async () => {
      await begin(project);
      const before = wavs(project);
      const beyond = await voice(project, url, "--only", "s02-1");
      assert.notEqual(beyond.code, 0);
      assert.match(beyond.out, /指していない場面の声は作り直さない: s02-1/);
      const silent = await voice(project, url, "--silent");
      assert.match(silent.out, /無音の声を作らない/);
      const idle = await voice(project, url);
      assert.equal(idle.code, 0, idle.out);
      change(paths(film, project).design, (d) => (sceneOf(d, 2).lines[0].speech = "別の読み"));
      const forgot = await voice(project, url);
      assert.notEqual(forgot.code, 0);
      assert.match(forgot.out, /作り直す物に入っていない: s02-1/);
      assert.equal(calls(asked), 0);
      assert.deepEqual(wavs(project), before);

      /** 出し先を元に取り違えても、元の声は書き換えない */
      const base = contents(first);
      change(paths(film, project).design, (d) => (sceneOf(d, 5).lines[0].speech = "別の読み"));
      const astray = await run("voice.ts", "make", "--url", url, "--design", paths(film, project).design, "--out", source.voice);
      assert.notEqual(astray.code, 0);
      assert.match(astray.out, /直しの元の作業フォルダの中にある/);
      const elsewhere = await run("voice.ts", "make", "--url", url, "--design", paths(film, project).design, "--out", paths(film, second).voice);
      assert.notEqual(elsewhere.code, 0);
      assert.match(elsewhere.out, /直しの声の出し先が、この作業フォルダの物でない/);
      assert.equal(calls(asked), 0);
      /** 設計図と出し先を両方とも元に取り違えても同じ */
      for (const more of [["--silent"], []]) {
        const both = await run("voice.ts", "make", "--url", url, "--design", source.design, "--out", source.voice, ...more);
        assert.notEqual(both.code, 0, both.out);
        assert.match(both.out, /直しの元の作業フォルダの中にある/);
      }
      assert.equal(calls(asked), 0);
      assert.deepEqual(contents(first), base);
    });
  }));

test("元の動画を書き出した後に部品の版が変わっていれば、作業を始めない", () =>
  engine(async (url, asked) => {
    give();
    await spoiled(
      join(first, "package.json"),
      (t) => t.replace('"react": "19.2.0"', '"react": "19.2.1"'),
      async () => assert.match((await start(url)).message, /部品の版が変わっている/),
    );
    assert.deepEqual(asked, []);
  }));

test("題の場面の言い方を直さなかったか、題を変えなければ、題の理由は要らない", () => {
  const revise = { fixes: [{ scene_id: 1, how: "wording" }], target_sec: undefined, used_title: "架空の題" };
  const order = { title: null, revise };
  assert.deepEqual(delegated(order, { meta: { title: "架空の題" }, scenes: [] }), ["fixes.1.wording"]);
  assert.deepEqual(delegated(order, { meta: { title: "別の題" }, scenes: [] }), ["fixes.1.wording", "title"]);
});

test("外すと決まりが壊れるか、残りの場面の絵が変わる場面は、外さずにわけを返す", () =>
  engine(async (url) => {
    const project = await newProject("removed");
    const asked = [1, 2, 3, 4, 9, 10, 8, 5, 6, 7];
    give((o) => (o.fixes = asked.map((scene_id) => ({ scene_id, how: "remove", note: null }))));
    await within(envFor(project, url), async () => {
      const { revise } = await begin(project);
      assert.deepEqual(revise.removed, [8, 5], JSON.stringify(revise.not_removed));
      const why = new Map(revise.not_removed.map((n) => [n.scene_id, n.why]));
      assert.deepEqual([...why.keys()], [1, 2, 3, 4, 9, 10, 6, 7]);
      assert.match(why.get(1), /題/);
      assert.match(why.get(2), /何の動画か/);
      assert.match(why.get(3), /結論/);
      assert.match(why.get(4), /絵を描けなくなる: Error: 道しるべ: 場面4 が無い$/);
      assert.match(why.get(9), /残りの場面10・11の絵か道しるべか音が変わる/);
      assert.match(why.get(10), /まとめ/);
      assert.match(why.get(6), /概要が合わせて/);
    });
    const differences = json(join(paths(film, project).src, "differences.json"));
    assert.deepEqual(
      differences.map((d) => [d.field, d.ref]),
      [1, 2, 3, 4, 9, 10, 6, 7].map((id) => [`fixes.${id}.remove`, id]),
    );
    const now = sceneShas(film, project, drawAlone(film, project, envFor(project, url).FILM_BROWSER));
    assert.deepEqual(
      [...now],
      json(made)
        .scenes.filter((s) => s.scene_id !== 8 && s.scene_id !== 5)
        .map((s) => [s.scene_id, s.content_sha]),
    );
  }));

test("写す途中・外す途中・記録の前・書き出しの途中で道具が落ちても、元は変わらず、始め直せる", () =>
  engine(async (url) => {
    const kill = join(work, "kill.cjs");
    put(
      kill,
      `const fs = require("node:fs");
for (const [name, at] of [["writeFileSync", 0], ["renameSync", 1]]) {
  const real = fs[name];
  fs[name] = (...args) => {
    const [tool, path, has] = (process.env.KILL ?? "").split("|");
    const body = () => (at ? fs.readFileSync(args[0], "utf8") : String(args[1]));
    if (tool && process.argv[1]?.endsWith(tool) && String(args[at]).endsWith(path) && (!has || body().includes(has))) process.kill(process.pid, "SIGKILL");
    return real(...args);
  };
}
require("node:module").syncBuiltinESMExports();
`,
    );
    const project = await newProject("killed");
    const before = contents(first);
    give();
    const dying = async (spot, tool, ...args) => {
      const env = extra.env;
      extra.env = { ...env, NODE_OPTIONS: `--require ${kill}`, KILL: spot };
      const { code, out } = await script(project, tool, ...args);
      extra.env = env;
      assert.notEqual(code, 0, `${spot}: ${out}`);
      assert.deepEqual(contents(first), before, spot);
    };
    await within(envFor(project, url), async () => {
      const removing = `job.ts|src/films/demo/decisions.json|"外した"`;
      for (const spot of [`job.ts|public/voice/demo/${basename(wavOf(source, "s03-1"))}`, "job.ts|src/films/demo/design.json", removing, `job.ts|src/films/demo/progress.json|"sha"`]) {
        await dying(spot, "job.ts", "start", film);
        assert.ok(!existsSync(paths(film, project).progress) || !json(paths(film, project).progress).job?.sha, spot);
        if (existsSync(paths(film, project).design)) {
          /** 注文が引き継がれずに声の道具だけを流しても、指していない場面は作り直せない */
          const was = wavs(project);
          const env = extra.env;
          for (const more of [[], ["--only", "s02-1"]]) {
            extra.env = process.env;
            const plain = await voice(project, url, ...more);
            extra.env = env;
            assert.notEqual(plain.code, 0, `${spot}: ${plain.out}`);
            assert.match(plain.out, /始めの手順が終わっていない/, spot);
          }
          assert.deepEqual(wavs(project), was, spot);
        }
        if (spot === removing) assert.ok(!json(paths(film, project).design).scenes.some((s) => s.scene_id === 8), "場面を外した後、記録を書く前に落ちる");
      }
      assert.deepEqual((await begin(project)).revise.removed, [8]);
      await reread(project, url);
      await finish(project);
      rmSync(join(project, "result.json"));
      rmSync(paths(film, project).made);
      await dying("render.ts|out/demo.json", "render.ts", film);
      await begin(project);
      await ok(project, "render.ts", film);
    });
    assert.equal(json(join(project, "result.json")).outcome, "made");
    assert.deepEqual(contents(first), before);
  }));

test("元の動画を書き出した後に描画の設定が変わっていれば、作業を始めない", () =>
  engine(async (url, asked) => {
    give();
    await spoiled(
      join(first, "remotion.config.ts"),
      (t) => `${t}\n// 変えた\n`,
      async () => assert.match((await start(url)).message, /描画の設定か部品の版が変わっている/),
    );
    assert.deepEqual(asked, []);
  }));

test("指した場面の絵も声も元と同じなら、コードの書き方が違っても、直したと言わない", () =>
  engine(async (url) => {
    const project = await newProject("same-picture");
    give((o) => (o.fixes = [{ scene_id: 5, how: "picture", note: null }]));
    await within(envFor(project, url), async () => {
      await begin(project);
      edit(paths(film, project).figures, "<div>絵5番</div>", '<div>{"絵5番"}</div>');
      assert.equal((await voice(project, url)).code, 0);
      decide(project, "fixes.5.picture", "書き方を変えた");
      await assert.rejects(finish(project), /場面5 の直し（picture）が入っていない/);
    });
  }));

test("文の番号が重なっていれば、直しでは声を1つも作らない", () =>
  engine(async (url, asked) => {
    const project = await newProject("twice");
    give();
    await within(envFor(project, url), async () => {
      await begin(project);
      const before = wavs(project);
      change(paths(film, project).design, (d) => sceneOf(d, 5).lines.push({ ...sceneOf(d, 2).lines[0], speech: "別の読み" }));
      const told = await voice(project, url);
      assert.notEqual(told.code, 0, told.out);
      assert.match(told.out, /文の番号が重なっている: s02-1/);
      assert.equal(calls(asked), 0);
      assert.deepEqual(wavs(project), before);
    });
  }));

test("コメントに書いた例は、読み込む物に数えない", () => {
  const file = join(work, "example.tsx");
  put(file, '// 例は import "../demo/figures"\n/* from "./old" */\nexport const note = "../demo/figures";\n');
  assert.deepEqual(gate.importsIn([file]), []);
});

test("直しだけの手順は、新しい注文と注文の無い使い方の一覧に出ない", async () => {
  const name = /指していない場面/;
  await within(envFor(first, ""), async () => {
    put(orderPath, NEW);
    assert.doesNotMatch((await script(first, "step.ts", film)).out, name);
  });
  assert.doesNotMatch((await script(first, "step.ts", film)).out, name);
  give();
  await within(envFor(second, ""), async () => {
    mkdirSync(paths(film).src, { recursive: true });
    assert.match((await script(second, "step.ts", film)).out, name);
  });
});

test("コードの字に出ない絵の違いも、書き出した絵を元と比べて止め、番号を返す", () =>
  engine(async (url) => {
    const project = await newProject("painted");
    const before = contents(first);
    give();
    await within(envFor(project, url), async () => {
      await begin(project);
      await reread(project, url);
      await finish(project);
      assert.equal(json(join(project, "result.json")).outcome, "made");

      rmSync(join(project, "result.json"));
      rmSync(paths(film, project).made);
      await begin(project);
      /** 指した場面5の次の場面6は、本番では初めに場面5の絵が重なる。そこの違いも見落とさない */
      extra.env = { ...extra.env, FAKE_PAINT: "6:3,7:60" };
      const stopped = await script(project, "render.ts", film);
      assert.notEqual(stopped.code, 0, stopped.out);
      assert.match(stopped.out, /指していない場面が変わった: 場面6・7\n/);
      const failed = json(join(project, "result.json"));
      assert.deepEqual([failed.outcome, failed.changed_scenes], ["failed", [6, 7]]);
      assert.ok(!existsSync(paths(film, project).mp4), "違う絵の MP4 は残さない");

      const again = await script(project, "shots.ts", film, join(work, "frames"));
      assert.match(again.out, /指していない場面が変わった: 場面6・7\n/, "中身が同じままなら、撮り直しも止まる");

      /** 前の部品をもう一度呼ぶ本番だけで違う絵も止める。直した場面5が重なる6の初めは、違って当たり前 */
      extra.env = { ...extra.env, FAKE_PAINT: "", FAKE_LATER: "6:3,7:60" };
      change(paths(film, project).progress, (p) => delete p.pictures);
      const later = await script(project, "render.ts", film);
      assert.notEqual(later.code, 0, later.out);
      assert.match(later.out, /指していない場面が変わった: 場面7\n/);
    });
    assert.deepEqual(contents(first), before);
  }));

test("直しの注文を渡したままでも、新しい作業フォルダを作れる", async () => {
  give();
  await within(envFor(second, ""), async () => {
    const made = await run("new-project.ts", join(work, "ordered"));
    assert.equal(made.code, 0, made.out);
  });
});

test("直しの途中で注文が読めなくなっても、指していない場面の声は作り直さない", () =>
  engine(async (url, asked) => {
    const project = await newProject("lost-order");
    give();
    await within(envFor(project, url), async () => {
      await begin(project);
      const before = wavs(project);
      rmSync(orderPath);
      const made = await voice(project, url);
      assert.notEqual(made.code, 0, made.out);
      assert.match(made.out, /注文のファイルが無い/);
      assert.equal(calls(asked), 0);
      assert.deepEqual(wavs(project), before);
    });
  }));

test("声の一覧を書いている途中で道具が落ちても、同じ注文で声を作り直せる", () =>
  engine(async (url) => {
    const project = await newProject("half-written");
    const half = join(work, "half.cjs");
    /** 書き込みの半分で落とす */
    put(
      half,
      `const fs = require("node:fs");
const real = fs.writeFileSync;
fs.writeFileSync = (path, data, ...rest) => {
  if (String(path).includes("manifest.json")) {
    real(path, String(data).slice(0, String(data).length / 2));
    process.kill(process.pid, "SIGKILL");
  }
  return real(path, data, ...rest);
};
require("node:module").syncBuiltinESMExports();
`,
    );
    give();
    await within(envFor(project, url), async () => {
      await begin(project);
      change(paths(film, project).design, (d) => (sceneOf(d, 5).lines[0].speech = sceneOf(d, 5).lines[0].speech.replace("本は", "ほんは")));
      const env = extra.env;
      extra.env = { ...env, NODE_OPTIONS: `--require ${half}` };
      const dead = await voice(project, url);
      extra.env = env;
      assert.notEqual(dead.code, 0, dead.out);
      await begin(project);
      const made = await voice(project, url);
      assert.equal(made.code, 0, made.out);
    });
  }));

test("直しの途中で声が失敗しても、できた声は残り、もう一度流すと指した場面の残りだけを作る", () => {
  const spoken = [];
  const failing = new Map();
  return engine(
    async (url) => {
      const project = await newProject("half-voiced");
      give((o) => (o.fixes = [5, 6].map((scene_id) => ({ scene_id, how: "reading", note: null }))));
      await within(envFor(project, url), async () => {
        await begin(project);
        const at = paths(film, project);
        const before = wavs(project);
        change(at.design, (d) => {
          for (const id of [5, 6]) sceneOf(d, id).lines[0].speech = `${sceneOf(d, id).lines[0].speech}${id}番です。`;
        });
        await ok(project, "check-design.ts", "--fill", at.design);
        const [five, six] = [5, 6].map((id) => sceneOf(json(at.design), id).lines[0].speech);
        failing.set(six, "refuse");
        const cut = await voice(project, url);
        assert.equal(cut.code, 1, cut.out);
        assert.match(cut.out, /s06-1「/);
        assert.match(cut.out, /次: 同じ命令をもう一度流す/);
        const ids = json(at.design).scenes.flatMap((s) => s.lines.map((l) => l.line_id));
        assert.deepEqual(
          json(at.manifest).lines.map((l) => l.line_id),
          ids.filter((id) => id !== "s06-1"),
        );
        const kept = wavOf(at, "s05-1");
        for (const id of [5, 6]) decide(project, `fixes.${id}.reading`, "かなで書いた");
        for (const what of ["viewer", "polish"]) await ok(project, "step.ts", film, "done", what, join(work, "said.txt"));
        assert.match((await script(project, "step.ts", film)).out, /まだ声の無い文がある: s06-1/);

        /** 残りを --only で外すと、作れる命令を言う */
        const partial = await voice(project, url, "--only", "s05-1");
        assert.match(partial.out, /作り直す物に入っていない: s06-1\n次: --only を付けずに流すと、残りだけ作る/);

        failing.clear();
        spoken.length = 0;
        const rest = await voice(project, url);
        assert.match(rest.out, /声の合計/, rest.out);
        assert.deepEqual(spoken, [six]);
        assert.equal(wavOf(at, "s05-1"), kept);

        /** 音が壊れていれば、文が同じでも、指した場面の物だけを作り直す */
        writeFileSync(kept, "壊れた音");
        spoken.length = 0;
        await voice(project, url);
        assert.deepEqual(spoken, [five]);
        for (const l of json(at.manifest).lines) assert.equal(gate.shaOf(join(at.voice, l.file)), l.sha, l.line_id);
        const now = new Map(wavs(project));
        for (const [file, value] of before) assert.equal(now.get(file), value, file);
      });
    },
    {
      fail: (text) => {
        spoken.push(text);
        return failing.get(text);
      },
    },
  );
});

test("直しで声を作り直した後の片付けは、直しの中で作った古い音だけを消す", () =>
  engine(async (url) => {
    const project = await newProject("tidied");
    give();
    await within(envFor(project, url), async () => {
      await begin(project);
      const at = paths(film, project);
      const before = wavs(project);
      const own = join(at.voice, `${"0".repeat(64)}.wav`);
      writeFileSync(own, "利用者が置いた音");
      await reread(project, url);
      const old = wavOf(at, "s05-1");
      change(at.design, (d) => (sceneOf(d, 5).lines[0].speech = `${sceneOf(d, 5).lines[0].speech}です。`));
      await ok(project, "check-design.ts", "--fill", at.design);
      const told = await voice(project, url);
      assert.match(told.out, /声の合計/, told.out);
      assert.ok(!existsSync(old), old);
      assert.equal(readFileSync(own, "utf8"), "利用者が置いた音");
      const now = new Map(wavs(project));
      for (const [file, value] of before) assert.equal(now.get(file), value, file);
      assert.equal(now.size, before.length + 2);
    });
  }));

test("外すと後の場面の絵だけが変わる場面は、書き出しを待たずに、外さずに残す", () =>
  engine(async (url) => {
    const project = await newProject("clocked");
    give();
    await within({ ...envFor(project, url), FAKE_CLOCK: "1" }, async () => {
      const { revise } = await begin(project);
      assert.deepEqual(revise.removed, []);
      assert.deepEqual(revise.not_removed, [{ scene_id: 8, why: "外すと、残りの場面9の絵か道しるべか音が変わる" }]);
    });
  }));

test("絵を比べている間にコードが変わったら、MP4 を残さず、できたと言わない", () =>
  engine(async (url) => {
    const project = await newProject("changing");
    give();
    await within(envFor(project, url), async () => {
      await begin(project);
      await reread(project, url);
      await finish(project);
      rmSync(join(project, "result.json"));
      rmSync(paths(film, project).made);
      await begin(project);
      const { figures } = paths(film, project);
      const reverted = join(work, "reverted.tsx");
      put(reverted, `${readFileSync(figures, "utf8")}\n`);
      extra.env = { ...extra.env, FAKE_DURING: `${reverted}\n${figures}` };
      const { code, out } = await script(project, "render.ts", film);
      assert.notEqual(code, 0, out);
      assert.match(out, /書き出している間に中身が変わった/);
      assert.ok(!existsSync(paths(film, project).mp4));
      assert.equal(json(join(project, "result.json")).outcome, "failed");
    });
  }));

test("直しの開始の確かめは、声のエンジンにつながない。新しい注文は、今までどおり確かめる", async () => {
  await engine(async (url, asked) => {
    give();
    await within(envFor(second, url), async () => {
      const told = JSON.parse((await script(second, "preflight.ts")).out);
      assert.ok(!told.items.some((i) => i.name === "engine"));
      assert.deepEqual(asked, []);
    });
  });
  put(orderPath, NEW);
  await within(envFor(second, "http://127.0.0.1:9"), async () => {
    const fresh = JSON.parse((await script(second, "preflight.ts")).out);
    assert.match(fresh.error.message, /engine/);
  });
});

test("結果の画像を切り出す間に絵のコードが変わったら、MP4 を残さず、できたと言わない", () =>
  engine(async (url) => {
    const project = await newProject("cutting");
    give();
    await within(envFor(project, url), async () => {
      await begin(project);
      await reread(project, url);
      await finish(project);
      rmSync(join(project, "result.json"));
      rmSync(paths(film, project).made);
      await begin(project);
      const { figures } = paths(film, project);
      const edited = join(work, "edited.tsx");
      put(edited, readFileSync(figures, "utf8").replace("絵2番", "別の絵"));
      extra.env = { ...extra.env, FAKE_CUT: `${edited}\n${figures}` };
      const { code, out } = await script(project, "render.ts", film);
      assert.notEqual(code, 0, out);
      assert.match(out, /書き出している間に中身が変わった/);
      assert.ok(!existsSync(paths(film, project).mp4));
      assert.equal(json(join(project, "result.json")).outcome, "failed");
    });
  }));

test("直しの MP4 と見比べる絵は、同じ条件で描く。倍率が違うと、部品の描き分けで変化が隠れる", () =>
  engine(async (url) => {
    const project = await newProject("conditions");
    give();
    const log = join(work, "render-args.txt");
    await within({ ...envFor(project, url), FAKE_ARGS: log }, async () => {
      await begin(project);
      await reread(project, url);
      rmSync(log, { force: true });
      await finish(project);
    });
    const runs = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line).slice(4));
    const shared = (args) => args.filter((a) => !/^--(sequence|image-format=|public-dir=)/.test(a));
    const [mp4, ...drawn] = [...runs.filter((a) => !a.includes("--sequence")), ...runs.filter((a) => a.includes("--sequence"))];
    /** 題の手前で1度、書き出しでもう1度、元と直した物を絵2通りと音で描く */
    assert.equal(drawn.length, 12);
    for (const args of drawn) assert.deepEqual(shared(args), shared(mp4));
  }));

test("指した場面の道しるべの残りが次の場面の初めに重なっても、次の場面が変わったとは言わない", () =>
  engine(async (url) => {
    const project = await newProject("lingering");
    give();
    await within(envFor(project, url), async () => {
      await begin(project);
      await reread(project, url);
      extra.env = { ...extra.env, FAKE_LATER: "6:20" };
      await finish(project);
    });
    assert.equal(json(join(project, "result.json")).outcome, "made");
  }));

test("読み込み先の前にコメントを挟んでも、読み込む物に数える", () => {
  const file = join(work, "commented.tsx");
  put(file, 'import data from /* 座標 */ "./commented.json";\nexport const at = data;\n');
  assert.deepEqual(
    gate.importsIn([file]).map(([, to]) => to),
    [join(work, "commented.json")],
  );
});

test("題の場面の言い方を頼まれて題を残したら、理由を differences に書けば題を認める", () =>
  engine(async (url) => {
    const project = await newProject("kept-title");
    give((o) => (o.fixes = [{ scene_id: 1, how: "wording", note: null }]));
    await within(envFor(project, url), async () => {
      await begin(project);
      const { src } = paths(film, project);
      put(join(src, "differences.json"), [{ field: "fixes.1.wording", ref: 1, asked: "題の言い方", did: "直さなかった", why: "架空の理由" }]);
      await ok(project, "title.ts", film);
      await ok(project, "step.ts", film, "approve", "title", "--order");
    });
  }));

test("結果を作る途中で元の声が変わっても、指していない場面が変わったまま、できたと言わない", () =>
  engine(async (url) => {
    const project = await newProject("base-moving");
    give();
    await within(envFor(project, url), async () => {
      await begin(project);
      await reread(project, url);
      await finish(project);
      rmSync(join(project, "result.json"));
      rmSync(paths(film, project).made);
      await begin(project);
      const other = join(work, "other.wav");
      writeFileSync(other, "別の声");
      const wav = wavOf(source, "s02-1");
      extra.env = { ...extra.env, FAKE_CUT: `${other}\n${wav}` };
      /** spoiled は字として読み書きするので、声は生のまま控えて戻す */
      const kept = readFileSync(wav);
      try {
        await ok(project, "render.ts", film);
        assert.notDeepEqual(readFileSync(wav), kept, "結果を作る途中で、元の声が変わっている");
      } finally {
        writeFileSync(wav, kept);
      }
    });
    const done = json(join(project, "result.json"));
    assert.deepEqual([done.outcome, done.changed_scenes], ["made", []]);
  }));

test("直しの元の中には、新しい作業フォルダを作らず、元は何も変わらない", async () => {
  give();
  const before = contents(first);
  await within(envFor(second, ""), async () => {
    const made = await run("new-project.ts", join(first, "src/nested/deeper"));
    assert.equal(made.code, 1, made.out);
    assert.match(made.out, /直しの元の作業フォルダの中にある/);
  });
  assert.deepEqual(contents(first), before);
  assert.ok(!existsSync(join(first, "src/nested")));
});

test("指していない場面の文を指した場面へ移して読みを変えても、声は作り直さない", () =>
  engine(async (url, asked) => {
    const project = await newProject("moved-line");
    give();
    await within(envFor(project, url), async () => {
      await begin(project);
      const before = wavs(project);
      change(paths(film, project).design, (d) => {
        const [line] = sceneOf(d, 2).lines.splice(0, 1);
        sceneOf(d, 5).lines.push({ ...line, speech: "別の読み" });
      });
      for (const more of [[], ["--only", "s02-1"]]) {
        const told = await voice(project, url, ...more);
        assert.notEqual(told.code, 0, told.out);
      }
      assert.match((await voice(project, url, "--only", "s02-1")).out, /指していない場面の声は作り直さない: s02-1/);
      assert.equal(calls(asked), 0);
      assert.deepEqual(wavs(project), before);
    });
  }));

test("文の番号の書き方が違っても、直しで作る声は、ほかの文の声に上書きしない", () =>
  engine(async (url) => {
    const project = await newProject("collide");
    give();
    await within(envFor(project, url), async () => {
      await begin(project);
      const before = wavs(project);
      change(paths(film, project).design, (d) => Object.assign(sceneOf(d, 5).lines[0], { line_id: "./s06-1", speech: "別の読み" }));
      const told = await voice(project, url);
      assert.match(told.out, /声の合計/, told.out);
      const now = new Map(wavs(project));
      for (const [file, value] of before) assert.equal(now.get(file), value, file);
    });
  }));

test("直しの注文を渡している間は、元の作業フォルダのファイルを引数に指しても書かない", () =>
  engine(async (url) => {
    const project = await newProject("aimed");
    give();
    const before = contents(first);
    const source = paths(film, first);
    await within(envFor(project, url), async () => {
      const aimed = [
        await node(join(project, "scripts/check-design.ts"), "--fill", source.design),
        await node(join(project, "scripts/shots.ts"), film, source.voice),
        await node(join(project, "scripts/shots.ts"), film, join(first, "not/made/yet")),
        await run("viewer-copy.ts", paths(film, second).design, source.design),
        await run("narration.ts", "take", paths(film, second).design, source.design),
        await run("voice.ts", "sample", "--url", url, "--speaker", "7", "--out", wavOf(source, "s02-1")),
        await run("voice.ts", "try", "--url", url, "--design", paths(film, second).design, "--line", "s02-1", "--speaker", "7", `--out=${source.voice}`),
      ];
      for (const told of aimed) {
        assert.notEqual(told.code, 0, told.out);
        assert.match(told.out, /直しの元の作業フォルダには書かない/);
      }
    });
    assert.deepEqual(contents(first), before);
  }));
