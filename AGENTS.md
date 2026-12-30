# このリポジトリで作業するときの決まり

人もエージェントも、このリポジトリを変えるときは、この決まりに従う。**返事・報告・問いは日本語で書く。**

## 言葉

- README.md・SKILL.md・licenses.md・pictures.md は英語を正本にする。README.ja.md は README.md の訳で、英語を変えたら同じ変更で直す。
- プロンプト（`references/*-prompt.md`）・設計図の形・道具の表示は日本語。日本語の字数を数える決まりなので、英語に訳さない。
- コミットの文は日本語。コードの識別子は英語。

## 変えるときに、一緒に直す所

| 変える物 | 一緒に直す物 |
|---|---|
| `check-design.ts` の決まり | `design-format.md` の表、壊した設計図の試験 |
| 手順・了承・止める条件 | `scripts/gate.ts`、SKILL.md の「The gate」、`tests/gate.test.mjs` の壊した見本 |
| 見本（`src/films/sample/`） | `gate.ts` の `SAMPLE`（値は `pnpm test` が言う）、README の `docs/sample.gif` |
| SKILL.md・プロンプト・README の命令 | `node …` の形で丸ごと書く。`pnpm test` が、書いてあるとおりに流す |
| 声の原稿の決まり | `polish-prompt.md`、`design-prompt.md` の「声の書き方」、`check-design.ts`（機械で確かに見分けられる物だけ）、`design-format.md` |
| 画像の決まり | `pictures.md`、`design-format.md`、`check-design.ts` の `checkImages`、`gate.ts` の `checkImages`、`src/parts/Photo.tsx`、`Probe.tsx` の `uncredited` |
| 秒の見積もり | `template/scripts/beats.ts`（検査と `voice.ts` が同じ物を読む）、`design-format.md` の `duration_sec`、見本の `design.json` |
| 設計図の項目 | `design-format.md`、`src/parts/timeline.ts`、`template/scripts/design.ts`、見本の `design.json` |
| 版 | `plugin.json` と `marketplace.json` の両方 |
| 利用条件 | 公式の文書を開いて確かめ、`licenses.md` の日付も直す |
| スキルの名前 | `plugins/<名前>`・`skills/<名前>` のフォルダ、`plugin.json`、`marketplace.json`、SKILL.md の `name`、README の入れ方。`pnpm test` が食い違いを見つける |

## 変えた後

`pnpm test` と `pnpm dlx @biomejs/biome@2.5.15 check .` を通す。型の検査は部品が無いと飛ばすので、先に `plugins/wakarium/template` で `pnpm install` する。道具（`template/scripts/`・`tools/`）は TypeScript で、ビルドせず Node の型を消す機能で動かす。相対 import は `.ts` まで書き、型だけなら `import type`、型を消すだけで動かない書き方（enum など）は使わない。土台を変えたら、見本の `shots.ts` と `render.ts` も流し、画像を目で見る。

## 入れない物

- 実際に作った動画の台本・事実の表・声・画像。見本は架空の題材にする。README の `docs/sample.gif` は、見本を書き出した物から作る。
- 声のモデル・書体・書き出した動画。Remotion の文書や、ほかの人の文書の写し（場所を指すだけにする）。
- 手元のパス・メールアドレス・非公開のリポジトリの名前。
