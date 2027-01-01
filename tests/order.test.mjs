import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { checker, engine, extra, fakeRenderer, node, run, sample, typescript, whole, work } from "./helpers.mjs";
import { plugin } from "./plugin.mjs";

const project = join(work, "ordered");
await run("new-project.ts", project);
const load = (name) => import(pathToFileURL(join(project, name)));
const gate = await load("scripts/gate.ts");
const { paths, scenesOf } = await load("scripts/film.ts");
const { faults, splittable } = await load("scripts/order.ts");
const film = "demo";
const at = paths(film);
const script = (name, ...args) => node(join(project, "scripts", name), ...args);
const step = (...args) => script("step.ts", film, ...args);
const job = (...args) => script("job.ts", ...args);
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const put = (path, value) => writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
const edit = (path, change) => {
  const d = json(path);
  change(d);
  put(path, d);
};
const said = (words) => {
  const path = join(work, "said.txt");
  put(path, words);
  return path;
};
const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const STATUS = join(project, "status.json");
const RESULT = join(project, "result.json");
const LOCK = join(project, "job.lock");

const material = join(work, "material");
mkdirSync(material);
put(join(material, "pr.json"), { number: 1, title: "架空の変更", headRefOid: "0" });
put(join(material, "body.md"), "架空の本文");
put(join(material, "diff.patch"), "架空の差分");

const orderPath = join(work, "the-order.json");
const { title } = whole().meta;
const base = { version: 1, order_id: "a", kind: "new", material_dir: material, audience: { who: null, knows: null }, message: null, include: null, avoid: null, title, voice: { speaker: "7", name: "声A（ふつう）" }, speed: null, example: null, note: null, max_bytes: 9e6 };
const give = (more = {}) => put(orderPath, { ...base, ...more });

/** 注文を渡して起こされた所。持ち主のプロセスは、この試験 */
const ordered = async (url, use, more = {}) => {
  const env = { ...fakeRenderer(project), WAKARIUM_ORDER: orderPath, WAKARIUM_OWNER_PID: String(process.pid), TTS_URL: url, ...more };
  extra.env = env;
  try {
    await use(env);
  } finally {
    extra.env = process.env;
  }
};
const fresh = () => {
  for (const f of ["src/films/demo", "public/voice/demo", "out", "previous", "status.json", "result.json", "job.lock"]) rmSync(join(project, f), { recursive: true, force: true });
};

const DECIDED = ["audience.who", "audience.knows", "message", "include", "example", "length"].map((field) => ({ field, value: `${field} の値`, why: "架空の理由" }));

/** エージェントの代わりに、台本・声・記録をそろえる */
const written = async (url, change = () => {}) => {
  mkdirSync(at.src, { recursive: true });
  cpSync(join(sample, "facts.md"), join(at.src, "facts.md"));
  const d = whole();
  change(d);
  put(at.design, d);
  const filled = await script("check-design.ts", "--fill", at.design);
  assert.equal(filled.code, 0, filled.out);
  put(at.figures, 'import "../../parts/theme";\nexport const figures = {};\n');
  put(at.decisions, DECIDED);
  await step("done", "viewer", said("何の動画かを言えた"));
  await step("done", "polish", said("無し"));
  const approved = await step("approve", "voice", "--order");
  assert.equal(approved.code, 0, approved.out);
  const made = await run("voice.ts", "make", "--url", url, "--design", at.design, "--out", at.voice);
  assert.equal(made.code, 0, made.out);
  await step("done", "readings", said("無し"));
};
const finished = async (url, change) => {
  const started = await job("start", film);
  assert.equal(started.code, 0, started.out);
  await written(url, change);
  const titled = await script("title.ts", film);
  assert.equal(titled.code, 0, titled.out);
  assert.equal((await step("approve", "title", "--order")).code, 0);
  const shot = await script("shots.ts", film, join(work, "frames"));
  assert.equal(shot.code, 0, shot.out);
  assert.equal((await step("done", "frames", said("無し"))).code, 0);
};
const render = () => {
  extra.env = { ...extra.env, FAKE_SEC: String(scenesOf(film).reduce((sum, s) => sum + s.length, 0) / 30) };
  return script("render.ts", film);
};

const BAD_ORDERS = {
  欄が無い: [(o) => delete o.title, "title", /title が無い/],
  知らない欄: [(o) => (o.visibility = "public"), "visibility", /知らない欄 visibility/],
  入れ子の欄が無い: [(o) => delete o.audience.knows, "audience.knows", /audience\.knows が無い/],
  入れ子の知らない欄: [(o) => (o.voice.style = "x"), "voice.style", /知らない欄 voice\.style/],
  版が違う: [(o) => (o.version = 2), "version", /version が 1 でない/],
  直しの注文: [(o) => (o.kind = "revise"), "kind", /"new" でない/],
  上限が文字列: [(o) => (o.max_bytes = "10"), "max_bytes", /整数でない/],
  null_にできない: [(o) => (o.material_dir = null), "material_dir", /null にできない/],
  材料の場所が相対: [(o) => (o.material_dir = "material"), "material_dir", /始まる場所でない/],
  見る人が長い: [(o) => (o.audience.who = "あ".repeat(41)), "audience.who", /41字（40字まで）/],
  知っている言葉が多い: [(o) => (o.audience.knows = Array(11).fill("語")), "audience.knows", /11個（10個まで）/],
  伝えたいことが長い: [(o) => (o.message = "あ".repeat(61)), "message", /61字/],
  空の文字列: [(o) => (o.example = " "), "example", /空でない文字列でない/],
  入れることが多い: [(o) => (o.include = ["a", "b", "c", "d"].map((id) => ({ id, text: "x" }))), "include", /4個（3個まで）/],
  id_が重なる: [(o) => (o.include = ["a", "a"].map((id) => ({ id, text: "x" }))), "include", /id が重なる/],
  避ける言葉に改行: [(o) => (o.avoid = ["a\nb"]), "avoid", /改行/],
  題が短い: [(o) => (o.title = "あ".repeat(13)), "title", /題が13字/],
  題が長い: [(o) => (o.title = "あ".repeat(25)), "title", /題が25字/],
  題が分けられない: [(o) => (o.title = "Internationalization2の話"), "title", /分けられない/],
  速さが違う: [(o) => (o.speed = 1.2), "speed", /どれでもない/],
  避ける言葉が題にある: [(o) => (o.avoid = [o.title.slice(0, 3)]), "title", /触れないこと/],
  注文のメモが長い: [(o) => (o.note = "あ".repeat(301)), "note", /301字/],
};

test("注文の形の誤りは、欄と理由を返す。正しい注文には、指摘が無い", () => {
  assert.deepEqual(faults(structuredClone(base)), []);
  for (const [name, [spoil, field, want]] of Object.entries(BAD_ORDERS)) {
    const order = structuredClone(base);
    spoil(order);
    const found = faults(order);
    assert.ok(
      found.some((f) => f.field === field && want.test(f.message)),
      `${name}: ${JSON.stringify(found)}`,
    );
  }
  assert.deepEqual([splittable("あ".repeat(24)), splittable("Internationalization2の話"), splittable("あ".repeat(29))], [true, false, false]);
});

test("order.ts check は、エージェント無しで JSON を返し、エンジンが止まっていても残りを見る", async () => {
  const check = async (url) => {
    extra.env = { ...process.env, TTS_URL: url };
    try {
      const { code, out } = await node(join(plugin, "template/scripts/order.ts"), "check", orderPath);
      return { code, ...JSON.parse(out) };
    } finally {
      extra.env = process.env;
    }
  };
  give();
  await engine(async (url) => {
    const fine = await check(url);
    assert.deepEqual([fine.code, fine.ok, fine.order_id, fine.voice.checked, fine.errors], [0, true, "a", true, []]);
    assert.deepEqual([fine.limits.title.max, fine.limits.include], [24, 3]);
    give({ voice: { speaker: "7", name: "声B" } });
    assert.deepEqual(
      (await check(url)).errors.map((e) => e.kind),
      ["voice_unavailable"],
    );
    give({ voice: { speaker: "8", name: "声A（ふつう）" } });
    assert.deepEqual(
      (await check(url)).errors.map((e) => e.kind),
      ["voice_unavailable"],
    );
    give({ material_dir: join(work, "none") });
    assert.deepEqual(
      (await check(url)).errors.map((e) => [e.kind, e.field]),
      [["order_invalid", "material_dir"]],
    );
  });
  give();
  const down = await check("http://127.0.0.1:9");
  assert.deepEqual([down.code, down.ok, down.voice.checked], [0, true, false]);
  assert.match(down.voice.reason, /つながらない/);
  give({ speed: 2 });
  assert.equal((await check("http://127.0.0.1:9")).code, 1);
  for (const text of ["{", "[1]"]) {
    put(orderPath, text);
    const broken = await check("http://127.0.0.1:9");
    assert.deepEqual([broken.code, broken.ok, broken.errors[0].kind], [1, false, "order_invalid"]);
  }
});

test("作業を始めると、声と速さを測り、触れないことを banned.txt に写し、様子を残す", () =>
  engine(async (url) => {
    fresh();
    give({ speed: 1.1, avoid: ["架空語"] });
    await ordered(url, async () => {
      const before = await step("--json");
      assert.equal(JSON.parse(before.out).ok, false, before.out);
      mkdirSync(at.src, { recursive: true });
      assert.equal(JSON.parse((await step("--json")).out).step, "job");
      const { code, out } = await job("start", film);
      assert.equal(code, 0, out);
      assert.equal(readFileSync(join(at.src, "banned.txt"), "utf8"), "架空語\n");
      const voice = json(join(at.src, "voice.json"));
      assert.deepEqual([voice.speaker, voice.speed, voice.engine], ["7", 1.1, "にせ 1.0"]);
      assert.ok(voice.beats_per_sec > 8);
      const status = json(STATUS);
      assert.deepEqual([status.order_id, status.order_sha, status.step, status.done, status.scenes_total], ["a", sha256(orderPath), "reading", [], null]);
      assert.ok(!Number.isNaN(Date.parse(status.updated_at)));
      mkdirSync(at.src, { recursive: true });
      put(at.design, whole());
      await step();
      assert.deepEqual([json(STATUS).step, json(STATUS).done, json(STATUS).scenes_total], ["script", ["reading"], 11]);
      assert.deepEqual(
        readdirSync(project).filter((f) => f.endsWith(".part")),
        [],
      );
    });
  }));

test("始められない注文は、失敗の種類を result.json に残す", () =>
  engine(async (url) => {
    for (const [name, more, to, kind, resumable] of [
      ["形が違う", { speed: 2 }, url, "order_invalid", false],
      ["材料が無い", { material_dir: join(work, "none") }, url, "order_invalid", false],
      ["声が無い", { voice: { speaker: "7", name: "声B" } }, url, "voice_unavailable", false],
      ["エンジンが止まっている", {}, "http://127.0.0.1:9", "voice_engine_down", true],
    ]) {
      fresh();
      give(more);
      await ordered(to, async () => {
        const { code, out } = await job("start", film);
        assert.equal(code, 1, `${name}: ${out}`);
        const result = json(RESULT);
        assert.deepEqual([result.outcome, result.error.kind, result.error.resumable, result.order_id], ["failed", kind, resumable, "a"], name);
        assert.deepEqual([result.video, result.title_card, result.used, result.decisions, result.differences, result.scenes], Array(6).fill(null), name);
        assert.ok(!existsSync(LOCK), name);
      });
    }
  }));

test("作れないと決めたら、理由を result.json に残す。道具が見分ける種類は、渡せない", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async () => {
      await job("start", film);
      assert.equal((await job("fail", film, "too_large", said("x"))).code, 2);
      assert.ok(!existsSync(RESULT));
      const { code, out } = await job("fail", film, "material_insufficient", said("説明する事実が無い"));
      assert.equal(code, 0, out);
      assert.deepEqual(json(RESULT).error, { kind: "material_insufficient", field: null, message: "説明する事実が無い", resumable: false });
    });
  }));

/** 台本が注文に沿わなければ、check-design.ts が落とし、手順も先へ進まない */
const AGAINST = {
  題が違う: [{}, (d) => (d.meta.title = d.scenes[0].narration = d.scenes[0].on_screen_text.headline = "別の題にした、架空の図書館の話"), /注文の題/],
  見る人が違う: [{ audience: { who: "架空の司書", knows: null } }, () => {}, /注文の見る人「架空の司書」/],
  知っている言葉が欠ける: [{ audience: { who: null, knows: ["蔵書点検"] } }, () => {}, /知っている言葉「蔵書点検」が無い/],
  知っている言葉は無いのに並ぶ: [{ audience: { who: null, knows: [] } }, (d) => (d.meta.audience.knows = ["本"]), /knows が空でない/],
  入れることの場面が無い: [{ include: [{ id: "i1", text: "架空の要点" }] }, () => {}, /「架空の要点」（id i1）を言う場面が/],
  入れることが題の場面だけ: [{ include: [{ id: "i1", text: "架空の要点" }] }, (d) => (d.audit.include = [{ id: "i1", scene_ids: [1] }]), /を言う場面が/],
  無い場面を指す: [{ include: [{ id: "i1", text: "架空の要点" }] }, (d) => (d.audit.include = [{ id: "i1", scene_ids: [99] }]), /を言う場面が/],
  声に避ける言葉: [{ avoid: ["ＶＩＰ"] }, (d) => (d.scenes[1].lines[0].speech += "vip"), /場面2に、触れないことの「ＶＩＰ」/],
  部品に避ける言葉: [{ avoid: ["秘密の棚"] }, (d) => d.scenes[1].visual_spec.elements.push("カード「秘密の棚」"), /触れないことの「秘密の棚」/],
  道しるべに避ける言葉: [{ avoid: ["秘密の棚"] }, (d) => (d.meta.path_labels = ["秘密の棚"]), /meta\.path_labelsに/],
};

test("台本が注文の include・avoid・題・見る人に沿わなければ落ちる", async () => {
  const path = join(work, "against", "design.json");
  mkdirSync(join(work, "against"), { recursive: true });
  cpSync(join(sample, "facts.md"), join(work, "against", "facts.md"));
  extra.env = { ...process.env, WAKARIUM_ORDER: orderPath };
  try {
    for (const [name, [more, spoil, want]] of Object.entries(AGAINST)) {
      give(more);
      const d = whole();
      spoil(d);
      put(path, d);
      const { code, out } = await node(checker, "--fill", path);
      assert.equal(code, 1, `${name}: ${out}`);
      assert.match(out, want, name);
    }
    give({ include: [{ id: "i1", text: "架空の要点" }] });
    const d = whole();
    d.audit.include = [{ id: "i1", scene_ids: [4] }];
    put(path, d);
    assert.equal((await node(checker, "--fill", path)).code, 0);
    delete d.audit.include;
    put(path, d);
    put(join(work, "against", "differences.json"), [{ field: "include", ref: "i1", asked: "架空の要点", did: "入れなかった", why: "事実が無い" }]);
    const told = await node(checker, "--fill", path);
    assert.equal(told.code, 0, told.out);
  } finally {
    extra.env = process.env;
  }
});

test("題が注文されていれば、題の案は求めない。おまかせなら、今までどおり5つ求める", async () => {
  const path = join(work, "against", "design.json");
  mkdirSync(join(work, "against"), { recursive: true });
  cpSync(join(sample, "facts.md"), join(work, "against", "facts.md"));
  rmSync(join(work, "against", "differences.json"), { force: true });
  const d = whole();
  d.audit.title_options = [];
  put(path, d);
  extra.env = { ...process.env, WAKARIUM_ORDER: orderPath };
  try {
    give();
    const ok = await node(checker, "--fill", path);
    assert.equal(ok.code, 0, ok.out);
    give({ title: null });
    assert.match((await node(checker, "--fill", path)).out, /題の案が0つ/);
    extra.env = process.env;
    assert.match((await node(checker, "--fill", path)).out, /題の案が0つ/);
  } finally {
    extra.env = process.env;
  }
});

test("注文で認めた了承だけが通り、エージェントが書いた了承と、作業フォルダの中の注文は通らない", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async (env) => {
      await job("start", film);
      await written(url);
      await script("title.ts", film);
      const state = async () => JSON.parse((await step("--json")).out);
      assert.equal((await state()).step, "title");
      assert.match((await state()).next, /approve title --order/);
      assert.match((await step("approve", "voice", said("これでいい"))).out, /言葉のファイルを了承に使えない/);
      assert.match((await step("approve", "title", said("これでいい"))).out, /言葉のファイルを了承に使えない/);

      /** 注文の環境を外して、言葉で書いた了承は、注文を戻すと通らない */
      const kept = readFileSync(at.progress, "utf8");
      extra.env = { ...env, WAKARIUM_ORDER: "" };
      assert.equal((await step("approve", "title", said("これでいい"))).code, 0);
      extra.env = env;
      assert.match((await state()).why, /注文によらない記録がある/);
      put(at.progress, kept);

      for (const [more, want] of [
        [{ voice: { speaker: "8", name: "声A（ふつう）" } }, /一覧に無い/],
        [{ voice: { speaker: "7", name: "声B" } }, /一覧に無い/],
        [{ speed: 0.9 }, /速さ 1 が、注文の 0\.9 と違う/],
      ]) {
        give(more);
        assert.match((await step("approve", "voice", "--order")).out, want);
      }
      give({ title: "別の題にした、架空の図書館の話" });
      assert.match((await step("approve", "title", "--order")).out, /注文の題/);
      give({ title: null });
      assert.match((await step("approve", "title", "--order")).out, /おまかせなのに/);
      put(at.decisions, [...DECIDED, { field: "title", value: title, why: "問いの形で、中身を言う" }]);
      give();
      assert.equal((await step("approve", "title", "--order")).code, 0);
      const { voice } = gate.readProgress(film);
      assert.deepEqual([voice.order, voice.name, voice.license], [gate.sha(readFileSync(orderPath)), "声A（ふつう）", "架空の利用条件 1.0"]);
      assert.equal((await state()).step, "shots");

      const own = join(project, "order.json");
      put(own, base);
      extra.env = { ...env, WAKARIUM_ORDER: own };
      const inside = await step("--json");
      assert.deepEqual([inside.code, JSON.parse(inside.out).error.kind], [2, "order_invalid"]);
      assert.match(inside.out, /作業フォルダの中/);
      rmSync(own);
      extra.env = { ...env, WAKARIUM_ORDER: "" };
      assert.match((await step("approve", "voice", "--order")).out, /注文が渡されていない/);
      assert.match((await state()).why, /いま注文が渡されていない/);
      extra.env = env;
    });
  }));

test("おまかせの声は、エンジンの一覧の初めの声だけを認める", () =>
  engine(async (url) => {
    fresh();
    give({ voice: null });
    await ordered(url, async () => {
      await job("start", film);
      await written(url);
      assert.equal(gate.readProgress(film).voice.name, "声A（ふつう）");
      edit(at.design, (d) => (d.meta.voice.speaker = "8"));
      assert.match((await step("approve", "voice", "--order")).out, /声 8 が、注文の声 7/);
    });
  }));

test("--json は、フォルダ・名前・注文・設計図が壊れていても JSON で終わる", async () => {
  fresh();
  const read = async (...args) => {
    const { code, out } = await script("step.ts", ...args);
    const value = JSON.parse(out);
    assert.deepEqual([code, value.ok, typeof value.error.message], [2, false, "string"], out);
    return value.error.kind;
  };
  await read("無い/名前", "--json");
  await read("--json");
  await read("nowhere", "--json");
  extra.env = { ...process.env, WAKARIUM_ORDER: join(work, "none.json") };
  try {
    mkdirSync(at.src, { recursive: true });
    assert.equal(await read(film, "--json"), "order_invalid");
    extra.env = { ...process.env, WAKARIUM_ORDER: orderPath };
    put(orderPath, "{");
    assert.equal(await read(film, "--json"), "order_invalid");
  } finally {
    extra.env = process.env;
  }
  cpSync(join(sample, "facts.md"), join(at.src, "facts.md"));
  put(at.design, whole());
  put(at.progress, "{");
  await read(film, "--json");
});

test("書き出しまで通ると、result.json に使った物・決めた物・場面を返し、様子は全部済みになる", () =>
  engine(async (url) => {
    fresh();
    give({ voice: null });
    await ordered(url, async () => {
      await finished(url);
      put(join(at.src, "unchecked.json"), ["初めて見る人の、残った指摘"]);
      put(join(at.src, "differences.json"), [{ field: "title", ref: null, asked: title, did: "そのまま", why: "事実より強い" }]);
      put(at.decisions, [...DECIDED, { field: "title", value: "使わない", why: "注文にあるので返さない" }]);
      await step("done", "frames", said("無し"));
      const { code, out } = await render();
      assert.equal(code, 0, out);
      const result = json(RESULT);
      assert.deepEqual([result.version, result.order_id, result.order_sha, result.outcome, result.error], [1, "a", sha256(orderPath), "made", null]);
      assert.equal(result.design_sha, sha256(at.design));
      assert.deepEqual([result.video.path, result.video.sha256, result.title_card.path], ["out/demo.mp4", sha256(at.mp4), "out/demo.jpg"]);
      assert.deepEqual(result.used, { title, voice: { speaker: "7", name: "声A（ふつう）", engine: "にせ 1.0", license: "架空の利用条件 1.0" }, speed: 1 });
      assert.deepEqual(
        result.decisions.map((d) => d.field),
        ["audience.who", "audience.knows", "message", "include", "example", "length", "voice", "speed"],
      );
      assert.deepEqual([result.differences.length, result.unchecked.at(-1)], [1, "初めて見る人の、残った指摘"]);
      assert.equal(result.scenes.length, 11);
      for (const scene of result.scenes) {
        assert.ok(existsSync(join(project, scene.still)), scene.still);
        assert.ok(scene.end_sec > scene.start_sec && scene.caption && scene.headline);
        assert.match(scene.content_sha, /^[0-9a-f]{64}$/, "場面の中身が前と同じかを見比べる値がある");
      }
      assert.deepEqual([json(STATUS).step, json(STATUS).done], ["rendering", ["reading", "script", "voice", "drawing", "rendering"]]);
      assert.deepEqual([json(STATUS).scenes_done, json(STATUS).scenes_total], [11, 11]);
      assert.ok(!existsSync(LOCK));
    });
  }));

test("おまかせで決めた理由が欠けていれば、書き出しの前に止まる", () =>
  engine(async (url) => {
    fresh();
    give({ audience: { who: null, knows: null } });
    await ordered(url, async () => {
      await finished(url);
      for (const field of ["length", "message"]) {
        put(
          at.decisions,
          DECIDED.filter((d) => d.field !== field),
        );
        const { code, out } = await render();
        assert.equal(code, 2, out);
        assert.match(out, new RegExp(`決めた物と理由が無い: ${field}`));
      }
      put(at.decisions, DECIDED);
      edit(at.design, (d) => (d.audit.names = [{ name: "架空堂", image: null, why: "札で代える" }]));
      assert.match((await step()).out, /pictures/);
      edit(at.design, (d) => (d.audit.names = []));
      for (const [file, bad] of [
        ["differences.json", [{ field: "title" }]],
        ["unchecked.json", [1]],
        ["decisions.json", [{ field: "length", value: "1分" }]],
      ]) {
        put(join(at.src, file), bad);
        assert.match((await step()).out, new RegExp(`${file.replace(".", "\\.")}|並びでない`), file);
        put(join(at.src, file), file === "decisions.json" ? DECIDED : []);
      }
      assert.ok(!existsSync(at.mp4));
    });
  }));

test("絵に直に書いた、触れないことの言葉でも止まる", () =>
  engine(async (url) => {
    fresh();
    give({ avoid: ["秘密の棚"] });
    await ordered(url, async () => {
      await job("start", film);
      await written(url);
      for (const code of ['const label = "秘密の棚";', "export const T = () => <b>秘密の棚</b>;", "const t = `秘密の棚`;"]) {
        put(join(at.src, "Scene02.tsx"), `${code}\n`);
        assert.match((await step()).out, /絵に、触れないことの言葉がある: src\/films\/demo\/Scene02\.tsx の「秘密の棚」/, code);
      }
      put(join(at.src, "Scene02.tsx"), "// 秘密の棚は描かない\n");
      assert.doesNotMatch((await step()).out, /絵に、触れないこと/);
    });
  }));

test("注文が変わったら、台本から後を全部作り直す。前の物は previous に残る", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async (env) => {
      await finished(url);
      assert.equal((await render()).code, 0);
      put(join(at.src, "brief.md"), "題材");

      const measured = readFileSync(join(at.src, "voice.json"), "utf8");
      put(join(at.src, "voice.json"), measured.replace(/"beats_per_sec":[\d.]+/, '"beats_per_sec":7.5'));
      assert.equal((await job("start", film)).code, 0);
      assert.ok(existsSync(RESULT) && existsSync(at.design), "同じ注文で始め直しても、何も消さない");
      assert.match(readFileSync(join(at.src, "voice.json"), "utf8"), /7\.5/, "同じ声は測り直さない");

      give({ message: "別の伝えたいこと" });
      const state = JSON.parse((await step("--json")).out);
      assert.equal(state.step, "job");
      const title2 = await script("title.ts", film);
      assert.equal(title2.code, 2, title2.out);

      /** 始め直さずに記録だけ新しくしても、古い注文の記録は通らない */
      const kept = readFileSync(at.progress, "utf8");
      gate.record(film, "job", { at: "" });
      const stale = await step("--json");
      assert.match(JSON.parse(stale.out).why, /認めた後に、注文が変わった|注文/);
      for (const key of ["viewer", "polish", "voice", "readings", "title", "shots", "frames"]) assert.equal(gate.readProgress(film)[key].order, JSON.parse(kept)[key].order, key);
      put(at.progress, kept);

      /** 誤りのある注文や、止まったエンジンでは、前に作った物に手を付けない */
      for (const [more, broken] of [
        [{ speed: 2 }, env],
        [{ message: "別の伝えたいこと" }, { ...env, TTS_URL: "http://127.0.0.1:9" }],
      ]) {
        give(more);
        extra.env = broken;
        assert.equal((await job("start", film)).code, 1);
        assert.ok(existsSync(at.design) && existsSync(at.mp4) && !existsSync(join(project, "previous")));
      }
      give({ message: "別の伝えたいこと" });
      extra.env = env;
      const again = await job("start", film);
      assert.equal(again.code, 0, again.out);
      for (const gone of [at.design, at.figures, at.decisions, at.voice, at.mp4, RESULT, join(at.src, "brief.md"), join(at.src, "facts.md")]) assert.ok(!existsSync(gone), gone);
      const [aside] = readdirSync(join(project, "previous"));
      for (const f of ["design.json", "brief.md", "facts.md", "demo.mp4", "voice/manifest.json"]) assert.ok(existsSync(join(project, "previous", aside, f)), f);
    });
  }));

/** 注文の印は、記録ごとに照らす。1つだけ前の注文の物が残っても、その手順で止まる */
test("記録のどれか1つが前の注文の物なら、その手順で止まる", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async () => {
      await finished(url);
      const kept = readFileSync(at.progress, "utf8");
      for (const [key, stopped] of [
        ["viewer", "viewer"],
        ["polish", "polish"],
        ["voice", "voice-choice"],
        ["readings", "readings"],
        ["title", "title"],
        ["shots", "shots"],
        ["frames", "frames"],
      ]) {
        edit(at.progress, (p) => (p[key].order = "前の注文"));
        assert.equal(JSON.parse((await step("--json")).out).step, stopped, key);
        put(at.progress, kept);
      }
    });
  }));

test("同じ作業フォルダは、生きているほかの実行が使っている間は書けない。終わっていれば引き継ぐ", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async (env) => {
      assert.equal((await job("start", film)).code, 0);
      assert.equal(json(LOCK).pid, process.pid);
      const before = readFileSync(STATUS, "utf8");
      extra.env = { ...env, WAKARIUM_OWNER_PID: String(process.ppid) };
      const second = await job("start", film);
      assert.equal(second.code, 2, second.out);
      assert.match(second.out, /ほかの実行/);
      assert.equal((await job("fail", film, "internal", said("x"))).code, 2);
      await step();
      assert.deepEqual([readFileSync(STATUS, "utf8"), existsSync(RESULT)], [before, false]);
      assert.equal(json(LOCK).pid, process.pid);
      put(LOCK, { pid: 2 ** 22 + 1 });
      assert.equal((await job("start", film)).code, 0);
      assert.equal(json(LOCK).pid, process.ppid);
      extra.env = env;
    });
  }));

/** 書き出した後の大きさを、にせの ffmpeg で決める */
test("大きさの上限を超えたら詰め直し、収まらなければ too_large で MP4 を残さない", () =>
  engine(async (url) => {
    fresh();
    give({ max_bytes: 4_000_000 });
    await ordered(url, async (env) => {
      await finished(url);
      const log = join(work, "ffmpeg.log");
      const seconds = scenesOf(film).reduce((sum, s) => sum + s.length, 0) / 30;
      const shrink = async (more) => {
        rmSync(log, { force: true });
        rmSync(RESULT, { force: true });
        extra.env = { ...env, FAKE_LOG: log, ...more };
        const done = await render();
        return { ...done, log: readFileSync(log, "utf8") };
      };
      const under = await shrink({ FAKE_BYTES: "3000000" });
      assert.equal(under.code, 0, under.out);
      assert.doesNotMatch(under.log, /-pass 2/);

      const over = await shrink({ FAKE_BYTES: "5000000", FAKE_SMALL: "3900000" });
      assert.equal(over.code, 0, over.out);
      assert.match(over.out, /詰めた/);
      assert.match(over.log, new RegExp(`-b:v ${Math.floor((4_000_000 * 0.95 * 8) / seconds - 165_000)} .*-pass 2`));
      assert.deepEqual([json(RESULT).outcome, json(RESULT).video.bytes], ["made", 3_900_000]);

      const still = await shrink({ FAKE_BYTES: "5000000", FAKE_SMALL: "4500000" });
      assert.equal(still.code, 1, still.out);
      assert.deepEqual([json(RESULT).error.kind, json(RESULT).error.resumable], ["too_large", true]);
      assert.ok(!existsSync(at.mp4));

      /** 字が読める画質の下限を割る上限は、詰めずに断る */
      give({ max_bytes: 1_000_000 });
      extra.env = env;
      await job("start", film);
      await written(url);
      await script("title.ts", film);
      await step("approve", "title", "--order");
      await script("shots.ts", film, join(work, "frames"));
      await step("done", "frames", said("無し"));
      const low = await shrink({ FAKE_BYTES: "2000000" });
      assert.equal(low.code, 2, low.out);
      assert.ok(!existsSync(at.mp4), "上限を超えた MP4 を残さない");
      assert.doesNotMatch(low.log, /-pass 2/);
      assert.equal(json(RESULT).error.kind, "too_large");
    });
  }));

test("声の一覧は JSON でも出せ、聞くための1本は、設計図が無くても決まった1文で作る", () =>
  engine(async (url, asked) => {
    const listed = JSON.parse((await run("voice.ts", "list", "--json", "--url", url)).out);
    assert.deepEqual(listed, { ok: true, engine: "にせ 1.0", voices: [{ speaker: "7", name: "声A（ふつう）", license: "架空の利用条件 1.0" }] });
    const out = join(work, "sample.wav");
    const { code, out: said1 } = await run("voice.ts", "sample", "--url", url, "--speaker", "7", "--speed", "0.9", "--out", out);
    assert.equal(code, 0, said1);
    const made = JSON.parse(said1);
    assert.deepEqual([made.ok, made.file, made.speaker, made.speed, made.name], [true, out, "7", 0.9, "声A（ふつう）"]);
    assert.ok(made.seconds > 0 && existsSync(out));
    assert.equal(asked.filter((a) => a === "POST /synthesis 7").length, 1);
    for (const [args, kind] of [
      [["sample", "--url", url, "--speaker", "99", "--out", out], "voice_unavailable"],
      [["sample", "--url", "http://127.0.0.1:9", "--speaker", "7", "--out", out], "voice_engine_down"],
      [["list", "--json", "--url", "http://127.0.0.1:9"], "voice_engine_down"],
      [["sample", "--url", url], "internal"],
      [["list", "--json", "--nope"], "internal"],
    ]) {
      const failed = await run("voice.ts", ...args);
      assert.notEqual(failed.code, 0, failed.out);
      assert.equal(JSON.parse(failed.out).error.kind, kind, failed.out);
    }
  }));

test("要る物の点検は JSON で返し、足りない物の種類を分ける", () =>
  engine(async (url) => {
    const env = fakeRenderer(project);
    const flight = async (more) => {
      extra.env = { ...env, TTS_URL: url, ...more };
      try {
        const { code, out } = await script("preflight.ts");
        return { code, ...JSON.parse(out) };
      } finally {
        extra.env = process.env;
      }
    };
    const ok = await flight({});
    assert.deepEqual([ok.code, ok.ok, ok.error], [0, true, null], JSON.stringify(ok));
    assert.deepEqual(
      ok.items.map((i) => i.name),
      ["node", "ffmpeg", "ffprobe", "pnpm", "browser", "engine"],
    );
    assert.equal((await flight({ TTS_URL: "http://127.0.0.1:9" })).error.kind, "voice_engine_down");
    const bare = await flight({ FILM_BROWSER: join(work, "no-browser") });
    assert.deepEqual([bare.code, bare.error.kind], [1, "requirement_missing"]);
    assert.match(bare.error.message, /FILM_BROWSER/);
    assert.ok(!existsSync(join(project, "node_modules/.remotion")));
  }));

test("後片付けは、部品と一時の物だけを消し、動画と結果を残す", () =>
  engine(async (url) => {
    fresh();
    const refused = await script("clean.ts");
    assert.equal(refused.code, 2, refused.out);
    assert.ok(existsSync(join(project, "node_modules")));
    give();
    await ordered(url, async (env) => {
      await finished(url);
      assert.equal((await render()).code, 0);
      put(LOCK, { pid: process.ppid });
      assert.equal((await script("clean.ts")).code, 2);
      assert.ok(existsSync(join(project, "node_modules")));
      rmSync(LOCK);
      extra.env = env;
      const { code, out } = await script("clean.ts");
      assert.equal(code, 0, out);
      for (const gone of ["node_modules", ".film", "out/demo-title.png", "job.lock"]) assert.ok(!existsSync(join(project, gone)), gone);
      for (const kept of ["out/demo.mp4", "out/demo.jpg", "out/demo-scenes/s01.jpg", "result.json", "status.json", "src/films/demo/design.json", "public/voice/demo/manifest.json"]) assert.ok(existsSync(join(project, kept)), kept);
    });
  }));

test("書き出しの間に注文が差し替わったら、made も MP4 も残さず、始めた注文の失敗にする", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async (env) => {
      await finished(url);
      const started = sha256(orderPath);
      const other = join(work, "other-order.json");
      put(other, { ...base, order_id: "b" });
      extra.env = { ...env, FAKE_SWAP: `${other}\n${orderPath}` };
      const { code, out } = await render();
      assert.equal(code, 1, out);
      const result = json(RESULT);
      assert.deepEqual([result.outcome, result.error.kind, result.error.resumable, result.order_id, result.order_sha], ["failed", "internal", true, "a", started]);
      assert.ok(!existsSync(at.mp4) && !existsSync(at.made) && !existsSync(LOCK));
    });
  }));

test("check と start は、台本の検査で必ず落ちる題を、頼む前に断る", () =>
  engine(async (url) => {
    const long = "蔵書点検期間中予約取置制度運用手順確認事項";
    const check = async (to = url) => {
      extra.env = { ...process.env, TTS_URL: to };
      try {
        return JSON.parse((await node(join(plugin, "template/scripts/order.ts"), "check", orderPath)).out);
      } finally {
        extra.env = process.env;
      }
    };
    for (const [bad, want] of [
      ["図書館の取り置き（予約）の使い方", /括弧書き/],
      ["図書館には本が12,480冊もあるのはなぜ？", /桁の多い数/],
      ["こちら側の図書館で、本を取り置くには？", /分からない/],
    ]) {
      give({ title: bad });
      const found = await check();
      assert.ok(!found.ok && found.errors.some((e) => e.field === "title" && want.test(e.message)), `${bad}: ${JSON.stringify(found.errors)}`);
    }
    give({ title: long });
    const slow = await check();
    assert.ok(!slow.ok && slow.errors.some((e) => e.field === "title" && /秒/.test(e.message)), JSON.stringify(slow));
    assert.ok(slow.title.checked && slow.title.seconds > 5);
    const down = await check("http://127.0.0.1:9");
    assert.deepEqual([down.ok, down.title.checked, typeof down.title.reason], [true, false, "string"]);
    give();
    const fine = await check();
    assert.deepEqual([fine.ok, fine.title.checked], [true, true], JSON.stringify(fine));
    fresh();
    give({ title: long });
    await ordered(url, async () => {
      assert.equal((await job("start", film)).code, 1);
      assert.deepEqual([json(RESULT).error.kind, json(RESULT).error.field], ["order_invalid", "title"]);
    });
  }));

test("書き出し直しがどこで止まっても、前の made は残らず、lock を放す", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async (env) => {
      await finished(url);
      assert.equal((await render()).code, 0);
      const good = readFileSync(RESULT, "utf8");
      const progress = readFileSync(at.progress, "utf8");
      const figures = readFileSync(at.figures, "utf8");
      for (const [name, more, spoil, kind] of [
        ["ブラウザが無い", { FILM_BROWSER: join(work, "no-browser") }, () => {}, "requirement_missing"],
        ["撮影が投げる", { FAKE_THROW: "撮れない" }, () => {}, "internal"],
        ["中身が変わる", { FAKE_TOUCH: at.figures }, () => {}, "internal"],
      ]) {
        put(RESULT, good);
        put(at.progress, progress);
        put(at.figures, figures);
        spoil();
        extra.env = { ...env, ...more };
        const { code, out } = await render();
        assert.notEqual(code, 0, `${name}: ${out}`);
        const result = json(RESULT);
        assert.deepEqual([result.outcome, result.error.kind], ["failed", kind], `${name}: ${out}`);
        assert.ok(!existsSync(LOCK), name);
      }
    });
  }));

test("finished は、結果と同じ MP4 があるときだけ", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async () => {
      await finished(url);
      assert.equal((await render()).code, 0);
      const start = async () => JSON.parse((await job("start", film)).out).finished;
      assert.equal(await start(), true);
      put(at.mp4, "別の動画");
      assert.deepEqual([await start(), existsSync(RESULT)], [false, false]);
    });
  }));

test("書き出した後に、決めた物・違う所・確かめていないことが変わったら、書き出し直す。コマは撮り直さない", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async () => {
      await finished(url);
      assert.equal((await render()).code, 0);
      const kept = readFileSync(at.decisions, "utf8");
      for (const [file, value] of [
        ["differences.json", [{ field: "title", ref: null, asked: title, did: "そのまま", why: "事実より強い" }]],
        ["unchecked.json", ["後で気づいたこと"]],
        ["decisions.json", [...DECIDED, { field: "pictures", value: "札", why: "架空の理由" }]],
      ]) {
        const path = join(at.src, file);
        const before = existsSync(path) ? readFileSync(path, "utf8") : null;
        put(path, value);
        assert.equal(JSON.parse((await step("--json")).out).step, "render", file);
        if (before === null) rmSync(path);
        else put(path, before);
        assert.equal(JSON.parse((await step("--json")).out).done, true, file);
      }
      assert.equal(readFileSync(at.decisions, "utf8"), kept);
    });
  }));

test("手書きの JSON が壊れていても、失敗は残せて、始め直しも止まらない", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async () => {
      await job("start", film);
      await written(url);
      put(at.decisions, "[");
      const again = await job("start", film);
      assert.equal(again.code, 0, again.out);
      assert.equal(JSON.parse(again.out.trim().split("\n").at(-1)).ok, true);
      const failed = await job("fail", film, "check_failed", said("直せない"));
      assert.equal(failed.code, 0, failed.out);
      assert.equal(json(RESULT).error.kind, "check_failed");
    });
  }));

test("死んだ持ち主の lock は、同時に来ても1つだけが引き継ぐ", { timeout: 60_000 }, async () => {
  fresh();
  const taker = join(work, "take.mjs");
  put(taker, `const { hold } = await import(${JSON.stringify(pathToFileURL(join(project, "scripts/job.ts")).href)});\nwhile (Date.now() < Number(process.argv[2])) {}\nhold();\n`);
  const take = (owner, at) => new Promise((done) => spawn(process.execPath, [taker, String(at)], { env: { ...process.env, WAKARIUM_OWNER_PID: String(owner) }, stdio: "ignore" }).on("close", done));
  const rounds = [];
  for (let i = 0; i < 30; i++) {
    put(LOCK, { pid: 2 ** 22 + 1, at: String(i) });
    const start = Date.now() + 250;
    rounds.push(await Promise.all([take(process.pid, start), take(process.ppid, start)]));
  }
  assert.deepEqual([rounds.filter((r) => r.every((code) => code === 0)).length, rounds.filter((r) => r.every((code) => code !== 0)).length], [0, 0], JSON.stringify(rounds));
  assert.deepEqual(
    readdirSync(project).filter((f) => f.startsWith("job.lock")),
    ["job.lock"],
  );
  rmSync(LOCK);
});

test("番号が同じでも、開始時刻が違う持ち主は、終わったと見る", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async (env) => {
      put(LOCK, { pid: process.ppid, started: "Mon Jan  1 00:00:00 2001", at: "0" });
      const taken = await job("start", film);
      assert.equal(taken.code, 0, taken.out);
      assert.ok(json(LOCK).started);
      extra.env = { ...env, WAKARIUM_OWNER_PID: String(process.ppid) };
      assert.equal((await job("start", film)).code, 2, "開始時刻まで同じ持ち主が生きていれば、引き継がない");
      extra.env = env;
    });
  }));

test("JSX の波かっこの隣・共通の部品・読み込む JSON の、触れないことの言葉でも止まる", { skip: !existsSync(typescript) && "土台の pnpm install をしていない" }, () =>
  engine(async (url) => {
    fresh();
    give({ avoid: ["秘密の棚"] });
    await ordered(url, async () => {
      await job("start", film);
      await written(url);
      const scene = join(at.src, "Scene02.tsx");
      const part = join(project, "src/parts/Extra.tsx");
      const data = join(at.src, "words.json");
      const says = async () => (await step()).out;
      try {
        for (const code of ["export const T = ({ n }) => <b>秘密の棚{n}</b>;", "export const T = ({ n }) => <b>{n}秘密の棚</b>;", "export const T = ({ n }) => <b>{n}秘密の棚{n}です</b>;", "export const T = ({ n }) => <b>{n > 1}<i />秘密の棚</b>;"]) {
          put(scene, `${code}\n`);
          assert.match(await says(), /Scene02\.tsx の「秘密の棚」/, code);
        }
        put(scene, "// 秘密の棚\n");
        put(part, "export const T = () => <b>秘密の棚</b>;\n");
        assert.match(await says(), /src\/parts\/Extra\.tsx の「秘密の棚」/);
        rmSync(part);
        put(data, { labels: ["秘密の棚"] });
        put(scene, 'import words from "./words.json";\nexport const T = () => <b>{words.labels[0]}</b>;\n');
        assert.match(await says(), /words\.json の「秘密の棚」/);
        put(data, { labels: ["取り置き"] });
        assert.doesNotMatch(await says(), /絵に、触れないこと/);
      } finally {
        rmSync(part, { force: true });
      }
    });
  }),
);

test("注文があるときは、付属の見本と同じ中身でも、短い検査にしない", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async () => {
      await job("start", film);
      for (const f of ["design.json", "facts.md", "figures.tsx"]) cpSync(join(sample, f), join(at.src, f));
      const state = JSON.parse((await step("--json")).out);
      assert.equal(state.step, "design", JSON.stringify(state));
    });
  }));

test("おまかせの題は、使った題と合う理由の行を返し、合う行が無ければ止まる", () =>
  engine(async (url) => {
    fresh();
    give({ title: null });
    await ordered(url, async () => {
      const chosen = { field: "title", value: title, why: "問いの形" };
      await job("start", film);
      await written(url);
      assert.match((await step()).out, /決めた物と理由が無い: title/);
      put(at.decisions, [...DECIDED, { ...chosen, value: "使わなかった題" }]);
      assert.match((await step()).out, /決めた物と理由が無い: title/);
      put(at.decisions, [...DECIDED, chosen, { ...chosen, value: "使わなかった題" }]);
      await script("title.ts", film);
      assert.equal((await step("approve", "title", "--order")).code, 0);
      await script("shots.ts", film, join(work, "frames"));
      await step("done", "frames", said("無し"));
      const { code, out } = await render();
      assert.equal(code, 0, out);
      assert.deepEqual(
        json(RESULT).decisions.filter((d) => d.field === "title"),
        [chosen],
      );
    });
  }));

test("result.json が無ければ、書き出しは済んでいない。書き直しが失敗した後も、強制終了の後も", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async (env) => {
      await finished(url);
      assert.equal((await render()).code, 0);
      const state = async () => JSON.parse((await step("--json")).out);
      const start = async () => JSON.parse((await job("start", film)).out).finished;
      rmSync(RESULT);
      assert.deepEqual([(await state()).step, await start(), (await state()).step], ["render", false, "render"]);
      assert.equal((await render()).code, 0);
      extra.env = { ...env, FILM_BROWSER: join(work, "no-browser") };
      assert.notEqual((await render()).code, 0);
      extra.env = env;
      assert.deepEqual([(await state()).step, await start(), (await state()).step], ["render", false, "render"]);
    });
  }));

test("書き出した後に、決めた物・違う所・確かめていないことを変えると、finished でない", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async () => {
      await finished(url);
      for (const [file, value] of [
        ["differences.json", [{ field: "title", ref: null, asked: title, did: "そのまま", why: "事実より強い" }]],
        ["unchecked.json", ["後で気づいたこと"]],
        ["decisions.json", [...DECIDED, { field: "pictures", value: "札", why: "架空の理由" }]],
      ]) {
        assert.equal((await render()).code, 0, file);
        put(join(at.src, file), value);
        assert.equal(JSON.parse((await job("start", film)).out).finished, false, file);
      }
    });
  }));

test("手順が欠けて書き出しを断ったときは、lock を持ったまま、前の結果にも手を付けない", () =>
  engine(async (url) => {
    fresh();
    give();
    await ordered(url, async () => {
      await finished(url);
      assert.equal((await render()).code, 0);
      const good = readFileSync(RESULT, "utf8");
      await job("start", film);
      edit(at.progress, (p) => delete p.frames);
      const { code, out } = await render();
      assert.equal(code, 2, out);
      assert.equal(readFileSync(RESULT, "utf8"), good);
      assert.ok(existsSync(LOCK));
    });
  }));

test("画面に出ない文字（配った部品の中身、throw の文、スタイルの値）では、止めない", { skip: !existsSync(typescript) && "土台の pnpm install をしていない" }, () =>
  engine(async (url) => {
    fresh();
    give({ avoid: ["画像", "音声", "sans-serif", "center", "秘密の棚"] });
    await ordered(url, async () => {
      await job("start", film);
      await written(url);
      const scene = join(at.src, "Scene02.tsx");
      const film_ = join(project, "src/parts/Film.tsx");
      const shipped = readFileSync(film_, "utf8");
      const says = async () => (await step()).out;
      try {
        put(scene, 'const box = { justifyContent: "center" };\nexport const T = ({ n }: { n?: "center" }) => {\n  if (!n) throw new Error(`秘密の棚の画像が無い`);\n  if (n) Error("音声");\n  return <svg textAnchor="center" style={{ ...box, textAlign: n ? "center" : "left", fontFamily: "sans-serif" }} />;\n};\n');
        assert.doesNotMatch(await says(), /絵に、触れないこと/);
        put(scene, "export const T = () => <b>center</b>;\n");
        assert.match(await says(), /Scene02\.tsx の「center」/);
        rmSync(scene);
        put(film_, `${shipped}export const Added = () => <b>秘密の棚</b>;\n`);
        assert.match(await says(), /src\/parts\/Film\.tsx の「秘密の棚」/);
      } finally {
        put(film_, shipped);
      }
    });
  }),
);

test("英字を含む題は、読みが決まるまで秒で断らない", () =>
  engine(async (url) => {
    const latin = "WebAssembly動画編集高速化の仕組み？";
    const { titleTiming } = await load("scripts/order.ts");
    assert.deepEqual([titleTiming(latin, 7.2).fault, titleTiming(latin, 7.2).seconds], [null, null]);
    assert.ok(titleTiming("蔵書点検期間中予約取置制度運用手順確認事項", 7.2).fault);
    give({ title: latin, speed: 0.9 });
    extra.env = { ...process.env, TTS_URL: url };
    try {
      const found = JSON.parse((await node(join(plugin, "template/scripts/order.ts"), "check", orderPath)).out);
      assert.deepEqual([found.ok, found.title.checked], [true, false], JSON.stringify(found));
      assert.match(found.title.reason, /英字/);
    } finally {
      extra.env = process.env;
    }
  }));
