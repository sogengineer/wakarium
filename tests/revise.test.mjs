import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { engine, extra, fakeRenderer, node, run, sample, whole, work } from "./helpers.mjs";

const first = join(work, "first");
const second = join(work, "second");
await run("new-project.ts", first);
await run("new-project.ts", second);
const load = (name) => import(pathToFileURL(join(second, name)));
const gate = await load("scripts/gate.ts");
const { paths } = await load("scripts/film.ts");
const { faults, HOWS } = await load("scripts/order.ts");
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

/** 直しの元になる動画を、新しい注文で1本書き出す */
const makeFirst = () =>
  engine(async (url) => {
    put(orderPath, NEW);
    await within(envFor(first, url), async () => {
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
      put(at.figures, 'import "../../parts/theme";\nexport const figures = {};\n');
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
  for (const f of ["src/films/demo", "result.json", "status.json", "job.lock"]) rmSync(join(second, f), { recursive: true, force: true });
};

test("元の動画が注文の指した物と違えば、頼む前の検査も作業の開始も、欄と理由を返し、エンジンを呼ばない", () =>
  engine(async (url, asked) => {
    const before = contents(first);
    give();
    const fine = await check(url);
    assert.deepEqual([fine.ok, fine.order_id, fine.errors, fine.voice.checked], [true, "order-2", [], false]);
    /** 元に違いが無ければ、直して書き出す手順の所まで進む */
    clear();
    assert.match((await start(url)).message, /元の動画は確かめた/);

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
      [source.design, (t) => `${t}\n`, "base.design_sha", /設計図/],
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
