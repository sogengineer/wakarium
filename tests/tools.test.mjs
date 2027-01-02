import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { beats, secondsOf } from "../plugins/wakarium/template/scripts/beats.ts";
import { checker, design, engine, extra, node, picture, run, sample, triedWav, whole, work } from "./helpers.mjs";

const check = async (d, { more = [], banned } = {}) => {
  const path = join(mkdtempSync(join(work, "design-")), "design.json");
  writeFileSync(path, JSON.stringify(d));
  cpSync(join(sample, "facts.md"), join(dirname(path), "facts.md"));
  if (banned) writeFileSync(join(dirname(path), "banned.txt"), banned);
  return node(checker, ...more, path);
};

test("見本の設計図は、短い物として通る", async () => {
  const { code, out } = await check(design(), { more: ["--short"] });
  assert.equal(code, 0, out);
});

test("役のそろった設計図は通る", async () => {
  const { code, out } = await check(whole());
  assert.equal(code, 0, out);
});

const speak =
  (text, speech = text) =>
  (d) => {
    const s = d.scenes[1];
    Object.assign(s.lines[0], { caption: text, speech });
    s.narration = text;
    s.duration_sec = secondsOf(s.lines, 8);
    d.meta.total_duration_sec = Math.round(d.scenes.reduce((sum, x) => sum + x.duration_sec, 0) * 10) / 10;
  };

const pictured = (more) => (d) => (d.images = [picture(more)]);

const BROKEN = {
  名前の一覧が無い: [(d) => delete d.audit.names, "audit.names（人・製品・場所などの名前の一覧）が無い"],
  一覧に無い製品の名前: [speak("本の貸し出しは、Reactの画面で受け付けます。", "本の貸し出しは、リアクトの画面で受け付けます。"), "「React」が audit.names に無い"],
  一覧の画像が無い: [(d) => (d.audit.names = [{ name: "React", image: "logo", why: null }]), "「React」の画像「logo」が images に無い"],
  画像の出どころが無い: [pictured({ page: "" }), "画像「hall」: page"],
  画像の作者が無い: [pictured({ author: "" }), "画像「hall」: author が無い"],
  画像のライセンスが無い: [pictured({ license: undefined }), "画像「hall」: license が無い"],
  画像の条件が分からない: [pictured({ license: "不明" }), "条件が分からない画像は使わない"],
  要る表示が無い: [pictured({ credit: null }), "credit（画面に出す出どころ）が無い"],
  表示に作者が無い: [pictured({ credit: "CC BY 4.0" }), "credit に作者"],
  表示にライセンスが無い: [pictured({ credit: "見本の作者" }), "credit にライセンス"],
  私人かもしれない人物: [pictured({ kind: "人物" }), "public_role"],
  画像を使う場面が無い: [pictured({ scene_ids: [99] }), "使う場面が無い"],
  画像の場所がフォルダの外: [pictured({ file: "images/demo/../x.png" }), "file「images/demo/../x.png」"],
  自作ではない画像: [pictured({ license: "自作ではない", credit: null }), "credit（画面に出す出どころ）が無い"],
  表示が長すぎる: [pictured({ credit: `見本の作者 / CC BY 4.0 / ${"あ".repeat(50)}` }), "60字まで"],
  声に括弧書き: [speak("取り置き（先に頼むこと）は、誰でも使えます。"), "s02-1 の声に括弧書きがある"],
  "漢字の後の、言い換えの括弧": [speak("取り置きの期限（リミット）は、その日の閉館です。"), "s02-1 の声に括弧書きがある"],
  "読みの文に、読み仮名の括弧": [speak("本棚の外（そと）に、取り置きの本を並べます。"), "s02-1 の声に括弧書きがある"],
  声に箇条書きの記号: [speak("・取り置きを頼んだ本は、貸し出されません。"), "s02-1 の声に箇条書きの記号がある"],
  声に番号の箇条書き: [speak("1. 取り置きを頼むと、本が棚から外れます。"), "s02-1 の声に箇条書きの記号がある"],
  声にコード: [speak("状態は book_status に、書き込まれています。", "状態はブックステータスに、書き込まれています。"), "s02-1 の声にコードの断片がある"],
  声に桁の多い数: [speak("この図書館には、12,480冊の本が置いてあります。"), "s02-1 の声に桁の多い数がある"],
  声に比べる数の並び: [speak("待ち時間は順に、12.5秒、8.3秒、5.1秒です。"), "s02-1 の声に数が並んでいる"],
  声に名前つきの数の並び: [speak("待つ時間は窓口12.5分、電話8.3分、画面5.1分です。"), "s02-1 の声に数が並んでいる"],
  知っている言葉を新しい言葉にする: [(d) => (d.meta.audience.knows = ["取り置き"]), "「取り置き」は、見る人がもう知っている"],
  見る人の欄が欠ける: [(d) => delete d.meta.audience.after, "meta.audience に who・knows"],
  題の場面が無い: [(d) => (d.scenes[0].role = "about"), "タイトルの1枚が0場面"],
  題が1行: [(d) => (d.scenes[0].title_lines = [d.meta.title]), "題が1行"],
  題が長い: [(d) => (d.meta.title = "あ".repeat(25)), "題が25字"],
  "題と meta.title が違う": [(d) => (d.meta.title = "行ったのに本が無いのはなぜ？"), "見出しが meta.title と違う"],
  添え書きが無い: [(d) => (d.scenes[0].on_screen_text.subtext = null), "添え書き（subtext）が無い"],
  題の案が少ない: [(d) => d.audit.title_options.pop(), "題の案が4つ"],
  何の動画かが無い: [(d) => (d.scenes[1].role = "overview"), "何の動画かが0場面"],
  概要が短い: [(d) => (d.scenes[5].role = d.scenes[6].role = "example"), "概要が合わせて15.9秒"],
  概要で具体例を出す: [(d) => (d.scenes[3].fact_ids = ["例"]), "具体例が、概要より前か途中に出ている"],
  具体例から始まる: [(d) => (d.scenes[1].role = "example"), "順番が戻った"],
  まとめが無い: [(d) => (d.scenes[9].role = d.scenes[10].role = "example"), "まとめが0場面"],
  最後の2場面で新しい言葉: [(d) => (d.audit.terms[0].scene_id = 11), "最後の2場面に出る"],
  見出しが長い: [(d) => (d.scenes[1].on_screen_text.headline = "あ".repeat(16)), "見出し16字"],
  補足が長い: [(d) => (d.scenes[1].on_screen_text.subtext = "あ".repeat(26)), "補足26字"],
  "narration が字幕と違う": [(d) => (d.scenes[1].narration = "違う文です。"), "narration と字幕の連結が違う"],
  読みに英字: [(d) => (d.scenes[1].lines[0].speech = "PR を出します。"), "読みに英字が残る"],
  "cues が無い": [(d) => (d.scenes[1].visual_spec.cues = []), "cues が無い"],
  部品が多い: [(d) => (d.scenes[1].visual_spec.elements = Array(7).fill("カード")), "部品が7つ"],
  秒が式と違う: [(d) => (d.scenes[1].duration_sec = 6), "式では"],
  合計が違う: [(d) => (d.meta.total_duration_sec = 90), "合計が 90"],
  表に無い事実: [(d) => (d.scenes[1].fact_ids = ["Z9"]), "事実の番号 Z9 が表に無い"],
  要点が4つ: [(d) => (d.meta.key_points = ["一", "二", "三", "四"]), "要点が4つ"],
  要点に場面が無い: [(d) => d.meta.key_points.push("場面の無い要点"), "要点2 と、その場面"],
  答える場面の無い問い: [(d) => (d.audit.questions[0].scene_ids = [99]), "答える場面が無い"],
  つなぎの言葉が違う: [(d) => (d.scenes[4].link = "そして"), "link「そして」"],
  つなぎの言葉が続けて無い: [(d) => (d.scenes[6].lines[0].caption = "取り置きの本は、棚の外に置きます。"), "場面6〜8 の声に、つなぎの言葉が無い"],
  結論が無い: [(d) => delete d.audit.conclusion, "audit.conclusion"],
  結論が後回し: [(d) => (d.audit.conclusion.scene_id = 10), "結論を言うのが場面10"],
  頼まれた長さが無い: [(d) => delete d.meta.target_sec, "meta.target_sec"],
  頼まれた長さより長い: [(d) => (d.meta.target_sec = [40, 45]), "頼まれた長さは 40〜45秒"],
  だれのことか分からない: [(d) => (d.scenes[4].on_screen_text.headline = "作る側が見る"), "分からない「側」"],
  声の速さで数えると長い: [(d) => (d.meta.voice = { beats_per_sec: 4 }), "式では 9.6"],
  "audit が無い": [(d) => delete d.audit, "audit.terms が無い"],
};
for (const [name, [spoil, want]] of Object.entries(BROKEN)) {
  test(`壊した設計図は落ちる: ${name}`, async () => {
    const d = whole();
    spoil(d);
    const { code, out } = await check(d);
    assert.equal(code, 1, out);
    assert.ok(out.includes(want), out);
  });
}

for (const [name, text, speech] of [
  ["かぎかっこ", "棚の札に「取り置き」と書いて、本を分けておきます。"],
  ["字幕の読み仮名", "本棚の外（そと）に、取り置きの本を並べます。", "本棚のそとに、取り置きの本を並べます。"],
  ["英字の読み", "本の番号は ISBN（アイエスビーエヌ）で調べます。", "本の番号はアイエスビーエヌで調べます。"],
  ["名前の中の点", "レオナルド・ダ・ヴィンチの本を、取り置きます。"],
  ["年と日付", "取り置きは、2026年10月15日の夜まで続きます。"],
  ["月の並び", "休みの日は、10月、11月、12月に1日ずつあります。"],
  ["時刻の並び", "開くのは、10時30分、11時45分、12時15分です。"],
  ["斜線の日付", "期限は2026/10/15の夜までです。"],
  ["点の日付", "期限は2026.10.15の夜までです。"],
  ["規格の番号", "ISO 27001という規格を使います。", "アイエスオー27001という規格を使います。"],
  ["規格の番号の後に漢字", "ISO 27001規格に合わせて、作ります。", "アイエスオー27001規格に合わせて、作ります。"],
  ["通し番号", "この本は、第12480号として登録されました。"],
  ["記号で終わる英字の読み", "C++（シープラスプラス）を使って作ります。", "シープラスプラスを使って作ります。"],
  ["シャープで終わる英字の読み", "C#（シーシャープ）を使って作られました。", "シーシャープを使って作られました。"],
  ["章の並び", "読むのは、第10章、第11章、第12章の3つです。"],
  ["小数で始まる文", "1.5倍の本を、取り置けるようになりました。"],
])
  test(`声の原稿で、要る形は落とさない: ${name}`, async () => {
    const d = whole();
    d.audit.names = ["ISBN", "ISO"].map((n) => ({ name: n, image: null, why: "一般の番号の名前" }));
    speak(text, speech)(d);
    const { code, out } = await check(d);
    assert.equal(code, 0, out);
  });

test("見る人の欄が無い前の設計図は、知らせるだけで通す", async () => {
  const d = whole();
  delete d.meta.audience;
  const { code, out } = await check(d);
  assert.equal(code, 0, out);
  assert.match(out, /知らせ.*meta\.audience/);
  const path = join(work, "old.json");
  writeFileSync(path, JSON.stringify(d));
  for (const [tool, ...more] of [["print-design.ts"], ["viewer-copy.ts", join(work, "old-seen.json")]]) assert.equal((await run(tool, path, ...more)).code, 0, tool);
});

test("欄のそろった画像は通り、表示の要らない物と、確かめる条件を見分ける", async () => {
  const d = whole();
  d.images = [
    picture({ license: "CC BY-ND 4.0", credit: "見本の作者 / CC BY-ND 4.0" }),
    picture({ id: "own", file: "images/demo/own.png", license: "自作", page: undefined, credit: null }),
    picture({ id: "old", file: "images/demo/old.jpg", license: "Public Domain", credit: null }),
    picture({ id: "talk", file: "images/demo/talk.jpg", license: "非公開に限る", credit: "見本の作者" }),
  ];
  const { code, out } = await check(d);
  assert.equal(code, 0, out);
  assert.match(out, /知らせ.*「hall」の条件に ND/);
  assert.match(out, /知らせ.*「talk」は、公開の許可が無い/);
  const path = join(work, "pictured.json");
  writeFileSync(path, JSON.stringify(d));
  assert.match((await run("print-design.ts", path)).out, /画像 hall: 架空の図書館[\s\S]*名前が出るのに使わない場面: 無し[\s\S]*作者: 見本の作者[\s\S]*images\/demo\/hall\.png/);
  const named = JSON.parse(readFileSync(path, "utf8"));
  const other = named.scenes.find((s) => !named.images[0].scene_ids.includes(s.scene_id));
  other.narration += "架空の図書館です。";
  writeFileSync(path, JSON.stringify(named));
  assert.match((await run("print-design.ts", path)).out, new RegExp(`名前が出るのに使わない場面: ${other.scene_id}（理由がまだ無い）\\n`));
});

test("画像があるのに名前だけの場面は、理由を書くまで知らせる", async () => {
  const d = whole();
  speak("Goの本は、Googleの棚の隣に置いてあります。", "ゴーの本は、グーグルの棚の隣に置いてあります。")(d);
  const { scene_id } = d.scenes[1];
  d.images = [picture({ name: "公式のロゴ", scene_ids: [d.scenes[3].scene_id] })];
  d.audit.names = [
    { name: "Go", image: "hall", why: null },
    { name: "Google", image: null, why: "名前だけの登場" },
  ];
  const before = await check(d);
  assert.equal(before.code, 0, before.out);
  assert.match(before.out, new RegExp(`知らせ.*「公式のロゴ」（場面${scene_id}）は、画像があるのに`));
  d.audit.names[0].skip = [{ scene_ids: [scene_id], why: " " }];
  assert.match((await check(d)).out, /画像があるのに/);
  d.audit.names[0].skip[0].why = "棚の図を主役にする";
  assert.doesNotMatch((await check(d)).out, /画像があるのに/);
  d.audit.names = [
    { name: "Go", image: null, why: "名前だけの登場" },
    { name: "Google", image: "hall", why: null },
  ];
  speak("Goの本は、入口に近い棚に置いてあります。", "ゴーの本は、入口に近い棚に置いてあります。")(d);
  assert.doesNotMatch((await check(d)).out, /画像があるのに/);
});

test("名前は、一覧に書けば通り、画像も理由も無い物だけを知らせる", async () => {
  const d = whole();
  speak("AIとNode.jsとReactで、本の貸し出しを受けます。", "エーアイとノードとリアクトで、本の貸し出しを受けます。")(d);
  d.audit.names = [
    { name: "Node.js", image: null, why: "名前だけの登場" },
    { name: "React", image: null, why: "" },
  ];
  const { code, out } = await check(d);
  assert.equal(code, 0, out);
  assert.match(out, /知らせ.*「React」は、画像も、使わない理由も/);
  assert.doesNotMatch(out, /知らせ.*「Node\.js」/);
  const path = join(work, "names.json");
  writeFileSync(path, JSON.stringify(d));
  assert.match((await run("print-design.ts", path)).out, /画像の無い名前[\s\S]*Node\.js: 名前だけの登場\n {2}React: まだ探していない/);
});

test("同じ名前の画像が2枚あれば、どちらかを使う場面は知らせない", async () => {
  const d = whole();
  const [, a, b] = d.scenes;
  for (const s of [a, b]) s.visual_spec.elements.push("架空の図書館");
  d.images = [picture({ scene_ids: [a.scene_id] }), picture({ id: "new", file: "images/demo/new.png", scene_ids: [b.scene_id] })];
  assert.doesNotMatch((await check(d)).out, /画像があるのに/);
  d.images[1].scene_ids = [d.scenes[3].scene_id];
  assert.match((await check(d)).out, new RegExp(`（場面${b.scene_id}）は、画像があるのに`));
});

test("使わない理由は、その名前の物だけを数え、名前の後の数字でも見落とさない", async () => {
  const d = whole();
  const [, s] = d.scenes;
  s.visual_spec.elements.push("架空の駅2階");
  d.images = [picture({ scene_ids: [d.scenes[3].scene_id] })];
  const skip = [{ scene_ids: [s.scene_id], why: "地図で示す" }];
  d.audit.names = [
    { name: "架空の塔", image: "hall", why: null, skip },
    { name: "架空の駅", image: "hall", why: null },
  ];
  assert.match((await check(d)).out, new RegExp(`（場面${s.scene_id}）は、画像があるのに`));
  d.audit.names[1].skip = skip;
  assert.doesNotMatch((await check(d)).out, /画像があるのに/);
});

test("推敲した原稿は、声の文だけを設計図に戻す", async () => {
  const [path, draft, polished] = ["polish.json", "draft.json", "polished.json"].map((f) => join(work, f));
  const before = design();
  writeFileSync(path, JSON.stringify(before));
  assert.equal((await run("narration.ts", "take", path, draft)).code, 0);
  const lines = JSON.parse(readFileSync(draft, "utf8"));
  assert.deepEqual(
    lines.map((l) => l.line_id),
    ["s02-1", "s03-1"],
  );
  const put = async (act, list) => {
    writeFileSync(polished, JSON.stringify(list));
    return run("narration.ts", act, path, draft, polished);
  };
  const text = "例えば朝にお願いし、夕方に借ります。";
  const next = [lines[0], { line_id: "s03-1", caption: text, speech: text, screen: ["混ぜない"], role: "title" }];
  const seen = await put("compare", next);
  assert.match(seen.out, /前: 例えば朝に頼み.*\n {2}後: 例えば朝にお願いし/);
  assert.match(seen.out, /「朝に頼み」が、文から消えた/);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), before);
  assert.match((await put("compare", [lines[0], { ...next[1], speech: lines[1].speech }])).out, /字幕だけが変わり/);
  for (const wrong of [[lines[0]], [lines[1], lines[0]], [lines[0], { ...lines[1], caption: " " }]]) assert.equal((await put("put", wrong)).code, 1);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), before);
  assert.equal((await put("put", next)).code, 0);
  Object.assign(before.scenes[2].lines[0], { caption: text, speech: text });
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), before);
});

test("推敲の間に設計図の文が変わっていれば、古い原稿で上書きしない", async () => {
  const [path, draft] = ["moved.json", "moved-draft.json"].map((f) => join(work, f));
  writeFileSync(path, JSON.stringify(design()));
  await run("narration.ts", "take", path, draft);
  const d = design();
  d.scenes[1].lines[0].caption = "取り置きは、本を先に押さえます。";
  writeFileSync(path, JSON.stringify(d));
  const { code, out } = await run("narration.ts", "put", path, draft, draft);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), d);
  assert.equal(code, 1, out);
  assert.match(out, /設計図の文が変わった: s02-1/);
});

test("原稿の書き出し先に設計図を渡しても、設計図を壊さない", async () => {
  const path = join(work, "same.json");
  writeFileSync(path, JSON.stringify(design()));
  const { code } = await run("narration.ts", "take", path, path);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), design());
  assert.equal(code, 2);
});

test("--fill は、秒・合計・narration を声の文から書き込む", async () => {
  const d = design();
  d.meta.total_duration_sec = 0;
  for (const s of d.scenes) Object.assign(s, { duration_sec: 0, narration: "" });
  const path = join(mkdtempSync(join(work, "fill-")), "design.json");
  cpSync(join(sample, "facts.md"), join(dirname(path), "facts.md"));
  writeFileSync(path, JSON.stringify(d));
  const { code, out } = await node(checker, "--fill", "--short", path);
  assert.equal(code, 0, out);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), design());
});

test("向きを言う「内側」は通し、「それ」は知らせるだけにする", async () => {
  const d = whole();
  d.scenes[1].on_screen_text.headline = "内側と両側";
  d.scenes[1].lines[0].caption = d.scenes[1].narration = "それを頼んだ本は、ほかの人には貸し出されないのです。";
  const { code, out } = await check(d);
  assert.equal(code, 0, out);
  assert.match(out, /知らせ.*「それ」/);
});

/** 本物の声では 3〜8秒を超えたのに、字数の見積もりでは通った形の文 */
for (const [name, lines] of [
  ["英字の名前の読み", [["PRには、変えた訳と、条件ごとの動作確認が載ります。", "ピーアールには、変えた訳と、条件ごとの動作確認が載ります。"], ["試していないことも書きます。"]]],
  ["読点と漢字が多い", [["受付の職員が、直す価値に点を付けます。"], ["点が低ければ、要求だけを、今回は見送る。"]]],
])
  test(`声にすると長すぎる場面を、作る前に見つける: ${name}`, async () => {
    const d = whole();
    const s = d.scenes[1];
    s.lines = lines.map(([caption, speech = caption], i) => ({ line_id: `s02-${i + 1}`, caption, speech }));
    s.visual_spec.cues = s.lines.map(({ line_id }) => ({ line_id, change: "動く" }));
    const path = join(mkdtempSync(join(work, "long-")), "design.json");
    writeFileSync(path, JSON.stringify(d));
    cpSync(join(sample, "facts.md"), join(dirname(path), "facts.md"));
    const { out } = await node(checker, "--fill", path);
    assert.match(out, /場面2: [\d.]+秒（3〜8秒）/);
  });

test("範囲を添えた「知っている言葉」でも、説明する新しい言葉との重なりを見つける", async () => {
  const d = whole();
  d.meta.audience.knows = ["取り置き（窓口で頼む物だけ）"];
  const { code, out } = await check(d);
  assert.equal(code, 1, out);
  assert.match(out, /「取り置き」は、見る人がもう知っている/);
});

test("前の版の数え方で測った声の速さは、黙って無視せず、測り直しを言う", async () => {
  const d = whole();
  d.meta.voice = { speaker: "7", chars_per_sec: 4 };
  const { code, out } = await check(d);
  assert.equal(code, 2, out);
  assert.match(out, /voice\.ts pace --design/);
});

test("使わない言葉があれば落ちる", async () => {
  const { code, out } = await check(whole(), { banned: "取り置き\n" });
  assert.equal(code, 1);
  assert.match(out, /使わない言葉「取り置き」/);
});

test("見る人に渡す写しに、答えが残らない", async () => {
  const path = join(work, "seen.json");
  assert.equal((await run("viewer-copy.ts", join(sample, "design.json"), path)).code, 0);
  const text = readFileSync(path, "utf8");
  for (const key of ["audit", "audience", "key_points", "role", "purpose", "point", "link", "message", "fact_ids"]) assert.ok(!text.includes(`"${key}"`), key);
  assert.ok(text.includes("caption"));
});

test("設計図を読みやすく出す", async () => {
  const { code, out } = await run("print-design.ts", join(sample, "design.json"), "full");
  assert.equal(code, 0);
  assert.match(out, /見る人: 図書館を使うが/);
  assert.match(out, /取り置き/);
});

test("エンジン無しで、拍の数に合う長さの無音を作る", async () => {
  const out = join(work, "silent");
  assert.equal((await run("voice.ts", "make", "--silent", "--design", join(sample, "design.json"), "--out", out)).code, 0);
  const { lines } = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  const captions = design().scenes.flatMap((s) => s.lines);
  assert.equal(lines.length, captions.length);
  for (const [i, l] of lines.entries()) {
    assert.ok(Math.abs(l.duration_sec - beats(captions[i].speech) / 8) < 0.01);
    assert.ok(existsSync(join(out, l.file)));
  }
});

test("声の一覧・聞き比べ・全部の文を、エンジンに頼む", () =>
  engine(async (url, asked) => {
    assert.match((await run("voice.ts", "list", "--url", url)).out, /7\t声A（ふつう）/);
    const path = join(work, "voiced.json");
    writeFileSync(path, JSON.stringify(design()));
    const to = ["--url", url, "--design", path, "--out", join(work, "voice")];
    const early = await run("voice.ts", "make", ...to);
    assert.equal(early.code, 2);
    assert.match(early.out, /利用者が選んだ声が、設計図にまだ無い/);
    const tried = await run("voice.ts", "try", "--url", url, "--design", path, "--line", "s02-1", "--speaker", "7,8", "--speed", "1.1", "--out", join(work, "try"));
    assert.equal(tried.code, 0, tried.out);
    assert.ok(existsSync(triedWav(join(work, "try"), { speaker: "8", speed: 1.1, engine: "にせ 1.0" })));
    assert.equal((await run("voice.ts", "pace", "--url", url, "--design", path, "--picked", triedWav(join(work, "try"), { speaker: "7", speed: 1.1, engine: "にせ 1.0" }))).code, 0);
    const { voice } = JSON.parse(readFileSync(path, "utf8")).meta;
    assert.deepEqual([voice.speaker, voice.speed, voice.engine], ["7", 1.1, "にせ 1.0"]);
    assert.ok(Math.abs(voice.beats_per_sec - 8.8) < 0.1);
    const count = () => asked.filter((a) => a === "POST /synthesis 7").length;
    const start = count();
    assert.equal((await run("voice.ts", "make", ...to)).code, 0);
    assert.equal(count(), start + design().scenes.length);
    assert.equal((await run("voice.ts", "make", ...to, "--only", "s02-1")).code, 0);
    assert.equal(count(), start + 1 + design().scenes.length);
    assert.equal((await run("voice.ts", "make", ...to, "--only", "s99-1")).code, 2);
  }));

/** 文ごとに声の文が違う設計図。pick を通さず、声を選んだ形で書く */
const spoken = (name, change = () => {}) => {
  const d = whole();
  d.meta.target_sec = [0, 999];
  d.meta.voice = { speaker: "7", speed: 1, engine: "にせ 1.0", beats_per_sec: 8 };
  for (const [i, l] of d.scenes.flatMap((s) => s.lines).entries()) l.speech = `${i + 1}番。${l.speech}`;
  change(d);
  const dir = mkdtempSync(join(work, `${name}-`));
  const path = join(dir, "design.json");
  writeFileSync(path, JSON.stringify(d));
  const out = join(dir, "voice");
  return { path, out, lines: d.scenes.flatMap((s) => s.lines), to: (url) => ["--url", url, "--design", path, "--out", out] };
};
const listed = (out) => JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")).lines;
/** 一覧に載った声は、どれもその音と合う */
const matching = (out) => {
  const rows = listed(out);
  for (const l of rows)
    assert.equal(
      createHash("sha256")
        .update(readFileSync(join(out, l.file)))
        .update("\0")
        .digest("hex"),
      l.sha,
      l.line_id,
    );
  return rows;
};
/** asked は、エンジンに頼まれた声の文。failing の文は、断るかつながりを切る */
const speaking = async (use) => {
  const asked = [];
  const failing = new Map();
  await engine((url) => use(url, asked, failing), {
    fail: (text) => {
      asked.push(text);
      return failing.get(text);
    },
  });
};

for (const [name, how, code, reason] of [
  ["断られた", "refuse", 1, /audio_query 422: 読めない文/],
  ["つながりが切れた", "cut", 2, /声のエンジンにつながらない/],
  ["音の受け取り中に切れた", "drop", 2, /声のエンジンにつながらない/],
  ["途中で切れた音を返された", "short", 1, /WAV が途中で切れている/],
  ["長さを読めない音を返された", "mute", 1, /WAV の長さを読めない/],
])
  test(`途中の1文が${name}ら、文を言って止まり、もう一度流すと残りだけ作る`, () =>
    speaking(async (url, asked, failing) => {
      const { out, lines, to } = spoken("stop");
      failing.set(lines[4].speech, how);
      const first = await run("voice.ts", "make", ...to(url));
      assert.equal(first.code, code, first.out);
      assert.match(first.out, new RegExp(`s05-1「${lines[4].speech}」`));
      assert.match(first.out, reason);
      assert.match(first.out, /次: 同じ命令をもう一度流す/);
      const done = matching(out);
      assert.ok(done.length >= 4 && done.length < lines.length && !done.some((l) => l.line_id === "s05-1"), first.out);
      const wavs = done.map((l) => readFileSync(join(out, l.file)));
      failing.clear();
      asked.length = 0;
      const second = await run("voice.ts", "make", ...to(url));
      assert.equal(second.code, 0, second.out);
      const rest = lines.filter((l) => !done.some((m) => m.line_id === l.line_id)).map((l) => l.speech);
      assert.deepEqual(asked.toSorted(), rest.toSorted());
      for (const [i, l] of done.entries()) assert.deepEqual(readFileSync(join(out, l.file)), wavs[i]);
      assert.deepEqual(
        matching(out).map((l) => l.line_id),
        lines.map((l) => l.line_id),
      );
      asked.length = 0;
      assert.equal((await run("voice.ts", "make", ...to(url))).code, 0);
      assert.equal(asked.length, lines.length);
    }));

test("一部の作り直しが途中で止まっても一覧は音と合い、--only を付けずに流すと残りだけ作る", () =>
  speaking(async (url, asked, failing) => {
    const { out, lines, to } = spoken("partial");
    assert.equal((await run("voice.ts", "make", ...to(url))).code, 0);
    const before = readFileSync(join(out, "manifest.json"), "utf8");
    const only = [...to(url), "--only", "s02-1,s03-1"];

    failing.set(lines[1].speech, "refuse").set(lines[2].speech, "refuse");
    const none = await run("voice.ts", "make", ...only);
    assert.equal(none.code, 1, none.out);
    assert.match(none.out, /s02-1「/);
    assert.match(none.out, /次: 同じ命令をもう一度流す/);
    assert.equal(readFileSync(join(out, "manifest.json"), "utf8"), before);
    matching(out);

    failing.delete(lines[1].speech);
    const one = await run("voice.ts", "make", ...only);
    assert.equal(one.code, 1, one.out);
    assert.match(one.out, /次: --only を付けずに流す/);
    assert.equal(matching(out).length, lines.length - 1);

    const blocked = await run("voice.ts", "make", ...to(url), "--only", "s02-1");
    assert.equal(blocked.code, 2, blocked.out);
    assert.match(blocked.out, /作り直す物に入っていない: s03-1\n次: --only を付けずに流すと、残りだけ作る/);

    failing.clear();
    asked.length = 0;
    assert.equal((await run("voice.ts", "make", ...to(url))).code, 0);
    assert.deepEqual(asked, [lines[2].speech]);
    assert.equal(matching(out).length, lines.length);
  }));

/** k 回目のファイルの書き込みか改名の、前・後・書きかけで強制終了させる。throw は、その操作だけを失敗させる */
const KILL = `
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const [at, when] = process.env.KILL_AT.split(":");
let count = 0;
for (const name of ["writeFileSync", "renameSync"]) {
  const real = fs[name];
  fs[name] = (...args) => {
    if (++count !== Number(at)) return real(...args);
    if (when === "throw") throw new Error("改名できない");
    if (when === "half" && name === "writeFileSync") real(args[0], args[1].slice(0, args[1].length >> 1));
    if (when === "after") real(...args);
    process.kill(process.pid, "SIGKILL");
  };
}
syncBuiltinESMExports();
`;

/** パスのまま渡すと、空白で分かれて前置きを読めない */
const killing = (at) => {
  const preload = join(work, "kill.mjs");
  writeFileSync(preload, KILL);
  return { ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`, KILL_AT: at };
};

test("一覧の保存に失敗した文は、もう片方の保存でも一覧に載らず、残った数と合う", () =>
  speaking(async (url) => {
    const { out, lines, to } = spoken("unsaved");
    extra.env = killing("3:throw");
    const first = await run("voice.ts", "make", ...to(url));
    extra.env = process.env;
    assert.equal(first.code, 1, first.out);
    assert.match(first.out, /改名できない/);
    assert.match(first.out, /この実行でできて残った声: 1文/);
    assert.equal(matching(out).length, 1);
    assert.equal((await run("voice.ts", "make", ...to(url))).code, 0);
    assert.equal(matching(out).length, lines.length);
  }));

test("一部の作り直しで音を書き込めなければ、前の一覧と音がそのまま残る", () =>
  speaking(async (url) => {
    const { out, to } = spoken("unwritten");
    assert.equal((await run("voice.ts", "make", ...to(url))).code, 0);
    const before = readFileSync(join(out, "manifest.json"), "utf8");
    extra.env = killing("1:throw");
    const cut = await run("voice.ts", "make", ...to(url), "--only", "s02-1");
    extra.env = process.env;
    assert.equal(cut.code, 1, cut.out);
    assert.match(cut.out, /この実行でできて残った声: 0文/);
    assert.equal(readFileSync(join(out, "manifest.json"), "utf8"), before);
    matching(out);
  }));

for (const [name, more] of [
  ["全部作る", []],
  ["一部を作り直す", ["--only", "s02-1,s03-1"]],
])
  test(`声を作る道具がどこで強制終了しても、一覧は音と合い、流し直せば完成する: ${name}`, () =>
    speaking(async (url) => {
      const { out, lines, to } = spoken("kill", (d) => (d.scenes.length = 3));
      const again = spoken("kill-changed", (d) => {
        d.scenes.length = 3;
        d.scenes[1].lines[0].speech = "作り直した2番の文です。";
        d.scenes[2].lines[0].speech = "作り直した3番の文です。";
      });
      const args = more.length ? ["--url", url, "--design", again.path, "--out", out] : to(url);
      let stopped = 0;
      for (const when of ["before", "half", "after"])
        for (let k = 1; ; k++) {
          rmSync(out, { recursive: true, force: true });
          if (more.length) assert.equal((await run("voice.ts", "make", ...to(url))).code, 0);
          extra.env = killing(`${k}:${when}`);
          const cut = await run("voice.ts", "make", ...args, ...more);
          extra.env = process.env;
          if (cut.code === 0) break;
          assert.equal(cut.signal, "SIGKILL", cut.out);
          stopped++;
          if (existsSync(join(out, "manifest.json"))) matching(out);
          const rest = await run("voice.ts", "make", ...args);
          assert.equal(rest.code, 0, `${k}:${when} ${rest.out}`);
          assert.equal(matching(out).length, lines.length);
          assert.deepEqual(readdirSync(out).filter((f) => !f.startsWith(".")).length, lines.length + 1);
        }
      assert.ok(stopped >= 9, String(stopped));
    }));

test("書きかけの名前にリンクが置かれていても、指す先の音や別のファイルを上書きしない", () =>
  speaking(async (url) => {
    const { out, lines, to } = spoken("linked");
    assert.equal((await run("voice.ts", "make", ...to(url))).code, 0);
    const outside = join(work, "linked-outside.txt");
    writeFileSync(outside, "利用者のファイル");
    symlinkSync(outside, join(out, ".manifest.json.part"));
    const again = spoken("linked-changed", (d) => (d.scenes[1].lines[0].speech = "作り直した2番の文です。"));
    const remade = await run("voice.ts", "make", "--url", url, "--design", again.path, "--out", out, "--only", "s02-1");
    assert.equal(remade.code, 0, remade.out);
    assert.equal(readFileSync(outside, "utf8"), "利用者のファイル");
    assert.ok(!lstatSync(join(out, "manifest.json")).isSymbolicLink());
    assert.equal(matching(out).length, lines.length);
  }));

test("作り直しの片付けは道具が作った古い音だけを消し、利用者が置いた音は残す", () =>
  speaking(async (url) => {
    const { out, lines, to } = spoken("own");
    assert.equal((await run("voice.ts", "make", ...to(url))).code, 0);
    const own = [`${lines[0].line_id}.wav`, `${lines[0].line_id}.2.wav`, `${lines[0].line_id}.0123456789abcdef.wav`];
    for (const name of own) writeFileSync(join(out, name), "聞き比べ用");
    /** 読めない物が置かれていても、声は完成する */
    symlinkSync(join(out, "no-such.wav"), join(out, "preview.wav"));
    mkdirSync(join(out, `${lines[0].line_id}.fedcba9876543210.wav`));
    const old = listed(out)[1].file;
    const again = spoken("own-changed", (d) => (d.scenes[1].lines[0].speech = "作り直した2番の文です。"));
    assert.equal((await run("voice.ts", "make", "--url", url, "--design", again.path, "--out", out, "--only", "s02-1")).code, 0);
    assert.equal((await run("voice.ts", "make", "--url", url, "--design", again.path, "--out", out)).code, 0);
    for (const name of own) assert.equal(readFileSync(join(out, name), "utf8"), "聞き比べ用", name);
    assert.ok(!existsSync(join(out, old)), old);
    matching(out);
  }));

const twoEngines = (first, second, use) => engine((a) => engine((b) => use(a, b), second), first);
const tryInto = async (url, dir) => {
  const { code, out } = await run("voice.ts", "try", "--url", url, "--design", join(sample, "design.json"), "--line", "s02-1", "--speaker", "7", "--out", dir);
  assert.equal(code, 0, out);
  return out.trim();
};
const wavs = (dir) => readdirSync(dir).filter((f) => f.endsWith(".wav"));
const unpicked = (name) => {
  const path = join(work, name);
  writeFileSync(path, JSON.stringify(design()));
  return path;
};
const paceWith = (url, path, picked) => run("voice.ts", "pace", "--url", url, "--design", path, "--picked", picked);
/** 出す行の、ファイルの場所 */
const fileOf = (line) => line.slice(0, line.indexOf(" エンジン: "));

test("別のエンジンの同じ番号の声は両方残り、先の声を選べば先のエンジンだけが通る", () =>
  twoEngines({}, { version: () => "2.0", pace: 4 }, async (a, b) => {
    const dir = join(work, "both");
    await tryInto(a, dir);
    const first = join(dir, wavs(dir)[0]);
    const before = readFileSync(first);
    await tryInto(b, dir);
    assert.equal(wavs(dir).length, 2);
    assert.deepEqual(readFileSync(first), before);
    const path = unpicked("both.json");
    const wrong = await paceWith(b, path, first);
    assert.equal(wrong.code, 2, wrong.out);
    assert.match(wrong.out, /にせ 1\.0.*にせ 2\.0/);
    assert.equal((await paceWith(a, path, first)).code, 0);
    assert.equal(JSON.parse(readFileSync(path, "utf8")).meta.voice.engine, "にせ 1.0");
  }));

test("聞き比べの出す行だけで、ファイルとエンジンと声の番号が分かる", () =>
  twoEngines({ uuid: "aaaaaaaa-1" }, { version: () => "2.0" }, async (a, b) => {
    const dir = join(work, "shown");
    for (const [url, label, version] of [
      [a, "にせ 1.0（識別子 aaaaaaaa-1）", "にせ 1.0"],
      [b, "にせ 2.0", "にせ 2.0"],
    ]) {
      const line = await tryInto(url, dir);
      const file = triedWav(dir, { speaker: "7", engine: version });
      assert.ok(line.startsWith(`${file} エンジン: ${label} 声: 7 `), line);
    }
  }));

test("同じエンジンの声の作り直しは、間に別のエンジンを挟んでも1つにまとまる", () =>
  twoEngines({}, { version: () => "2.0" }, async (a, b) => {
    const dir = join(work, "again");
    const first = fileOf(await tryInto(a, dir));
    await tryInto(b, dir);
    assert.equal(fileOf(await tryInto(a, dir)), first);
    assert.equal(wavs(dir).length, 2);
  }));

test("前の版の名の聞き比べの声も選べて、新しく作っても変わらない", () =>
  engine(
    async (url) => {
      const dir = join(work, "old");
      mkdirSync(dir);
      const old = join(dir, "voice-7-x1.wav");
      await tryInto(url, join(work, "old-source"));
      const made = readFileSync(triedWav(join(work, "old-source"), { speaker: "7", engine: "にせ 1.0" }));
      const record = JSON.stringify({ speaker: "7", speed: 1, engine: "にせ 1.0" });
      writeFileSync(old, made);
      writeFileSync(`${old}.json`, record);
      const path = unpicked("old.json");
      const paced = await paceWith(url, path, old);
      assert.equal(paced.code, 0, paced.out);
      const { voice } = JSON.parse(readFileSync(path, "utf8")).meta;
      assert.deepEqual([voice.speaker, voice.speed, voice.engine], ["7", 1, "にせ 1.0"]);
      assert.equal(voice.engine_uuid, undefined);
      await tryInto(url, dir);
      assert.equal(wavs(dir).length, 2);
      assert.deepEqual(readFileSync(old), made);
      assert.equal(readFileSync(`${old}.json`, "utf8"), record);
    },
    { uuid: "aaaaaaaa-1" },
  ));

test("名と版が同じで識別子の違うエンジンは、声が両方残り、違う方では止まる", () =>
  twoEngines({ uuid: "aaaaaaaa-1" }, { uuid: "aaaaaaaa-2" }, async (a, b) => {
    const dir = join(work, "same-name");
    const [first, second] = [await tryInto(a, dir), await tryInto(b, dir)];
    assert.equal(wavs(dir).length, 2);
    assert.match(first, /識別子 aaaaaaaa-1）/);
    assert.match(second, /識別子 aaaaaaaa-2）/);
    const path = unpicked("same-name.json");
    const wrong = await paceWith(b, path, fileOf(first));
    assert.equal(wrong.code, 2, wrong.out);
    assert.match(wrong.out, /識別子 aaaaaaaa-1）.*識別子 aaaaaaaa-2）/);
    assert.equal((await paceWith(a, path, fileOf(first))).code, 0);
    const make = await run("voice.ts", "make", "--url", b, "--design", path, "--out", join(work, "same-name-voice"));
    assert.equal(make.code, 2, make.out);
    assert.match(make.out, /いまのエンジン/);
  }));

test("読める字にすると同じ名になるエンジンでも、声は両方残る", () =>
  twoEngines({ brand: "に せ" }, { brand: "に/せ" }, async (a, b) => {
    const dir = join(work, "alike");
    await tryInto(a, dir);
    await tryInto(b, dir);
    assert.equal(wavs(dir).length, 2);
  }));

test("エンジンが起きていなければ、そう言って止まる", async () => {
  const { code, out } = await run("voice.ts", "list", "--url", "http://127.0.0.1:9");
  assert.equal(code, 2);
  assert.match(out, /声のエンジンにつながらない/);
});

test("新しいフォルダを作り、中身のあるフォルダには書かない", async () => {
  const to = join(work, "project");
  assert.equal((await run("new-project.ts", to)).code, 0);
  assert.ok(existsSync(join(to, "src/films/sample/design.json")));
  assert.ok(existsSync(join(to, "public/voice/sample/manifest.json")));
  assert.ok(!existsSync(join(to, "node_modules")));
  assert.equal((await run("new-project.ts", to)).code, 1);
});
