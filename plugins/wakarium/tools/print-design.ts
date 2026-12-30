import { readFileSync } from "node:fs";
import type { Design, Image } from "../template/scripts/design.ts";

const ROLE: Record<string, string> = { title: "タイトル", about: "何の動画か", overview: "概要", example: "具体例", summary: "まとめ" };
const [path, mode = "talk"] = process.argv.slice(2);
if (!path) {
  console.error("使い方: node print-design.ts <設計図> [talk|full]");
  process.exit(2);
}
const d: Design = JSON.parse(readFileSync(path, "utf8"));
console.log(`# ${d.meta.title}（${d.meta.total_duration_sec}秒）`);
const { audience } = d.meta;
if (audience) console.log(`見る人: ${audience.who}\nもう知っている言葉: ${audience.knows.join("、") || "無し"}\n見た後にできること: ${audience.after}`);
for (const p of d.meta.key_points) console.log(`要点: ${p}`);
for (const s of d.scenes) {
  const t = s.on_screen_text;
  console.log(`\n[${s.scene_id}] ${ROLE[s.role]} / ${s.link ?? "始め"} / 要点 ${s.point} / ${s.duration_sec}秒 / ${s.fact_ids.join(" ")}`);
  console.log(`  声: ${s.narration}`);
  console.log(`  見出し: ${[t.headline, t.subtext].filter(Boolean).join(" ／ ")}`);
  if (mode === "full") {
    const v = s.visual_spec;
    console.log(`  置き方: ${v.layout}`);
    console.log(`  残す: ${v.keeps.join("、") || "無し"}`);
    for (const e of v.elements) console.log(`  部品: ${e}`);
    for (const c of v.cues) console.log(`  ${c.line_id}: ${c.change}`);
  }
}
/** 名前（括弧の前）が声か画面に出るのに、画像を使わない場面。使い忘れを、了承の前に気づかせる */
const unused = (p: Image) => {
  const name = p.name.replace(/[（(].*$/, "").trim();
  return d.scenes.filter((s) => !p.scene_ids.includes(s.scene_id) && [s.narration, s.on_screen_text.headline, s.on_screen_text.subtext, ...s.visual_spec.elements].join(" ").includes(name)).map((s) => s.scene_id);
};
const bare = (d.audit.names ?? []).filter((n) => !n.image);
if (bare.length) console.log(`\n画像の無い名前（利用者に伝える）:${bare.map((n) => `\n  ${n.name}: ${n.why?.trim() || "まだ探していない"}`).join("")}`);
for (const p of d.images ?? [])
  console.log(
    `\n画像 ${p.id}: ${p.name}（${p.kind}）${p.public_role ? ` ${p.public_role}` : ""}\n  何の画像か: ${p.shows}\n  使う場面: ${p.scene_ids.join("・")}\n  名前が出るのに使わない場面: ${unused(p).join("・") || "無し"}\n  出どころ: ${p.page ?? "自作"}\n  作者: ${p.author}\n  ライセンス: ${p.license}\n  画面に出す文: ${p.credit ?? "無し"}\n  取り込むファイル: ${p.file}（${(p.bytes / 1000).toFixed(0)} KB）`,
  );
if (mode !== "full") {
  for (const o of d.audit.title_options ?? []) console.log(`\n題の案${o.chosen ? "（選んだ）" : ""}: ${o.title}\n  内容: ${o.content}\n  分かる: ${o.clear}\n  見たい: ${o.draw}`);
  for (const q of d.audit.questions) console.log(`\n問い: ${q.question}\n  答え: ${q.answer}（場面 ${q.scene_ids.join("・")}）`);
  console.log(`\n言葉: ${d.audit.terms.map((t) => `${t.term}(${t.scene_id})`).join("、") || "無し"}`);
  for (const k of ["missing_facts", "conflicts"] as const) for (const v of d.audit[k] ?? []) console.log(`${k}: ${v}`);
}
