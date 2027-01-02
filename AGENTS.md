# このリポジトリで作業するときの決まり

人もエージェントも、このリポジトリを変えるときは、この決まりに従う。**返事・報告・問いは日本語で書く。**

## 言葉

- README.md・SKILL.md・licenses.md・pictures.md は英語を正本にする。README.ja.md は README.md の訳で、英語を変えたら同じ変更で直す。
- プロンプト（`references/*-prompt.md`）・設計図の形・道具の表示は日本語。日本語の字数を数える決まりなので、英語に訳さない。
- コミットの文は日本語。コードの識別子は英語。

## 変えるときに、一緒に直す所

| 変える物 | 一緒に直す物 | 守る物 |
|---|---|---|
| 検査の決まりの数（`scripts/rules.ts`） | `design-format.md` の表、`design-prompt.md`、`polish-prompt.md` | `tests/repo.test.mjs`。`design-format.md` では表の全部の行の数、プロンプトでは試験に形を書いた数だけを照らす。ほかの文書（SKILL.md など）の数は目で見る |
| 検査の照らし方（数でない決まり） | `check-design.ts`、`design-format.md` の表の文、壊した設計図の試験 | `tests/tools.test.mjs` の壊した設計図。試験を足したか、表の文が合うかは目で見る |
| 秒とコマの数え方（`src/parts/timeline.ts`、声を作る前の見積もりは `scripts/beats.ts`） | `design-format.md` の `duration_sec`、見本の `design.json` | 描く部品・検査・`voice.ts` が、同じ値と関数を読む。式の数は `repo.test.mjs`、見本の秒は `tools.test.mjs`、場面の長さの判定は `tests/gate.test.mjs` |
| 手順・了承・止める条件 | `scripts/gate.ts`、SKILL.md の「The gate」、`tests/gate.test.mjs` の壊した見本 | `gate.test.mjs` は道具が止まることを見る。SKILL.md の文は目で見る |
| 見本（`src/films/sample/`） | `gate.ts` の `SAMPLE`（値は `pnpm test` が言う）、README の `docs/sample.gif` | `SAMPLE` は `gate.test.mjs`。`docs/sample.gif` は目で見る |
| SKILL.md・プロンプト・README の命令 | `node …` の形で丸ごと書く | `gate.test.mjs` が SKILL.md・`design-prompt.md`・`build-prompt.md`・README の命令を、書いてあるとおりに流す。ほかのプロンプトの命令は目で見る |
| 担当の名前・モデル・道具（`plugins/wakarium/agents/`） | SKILL.md の「Which model does what」 | 名前とモデルは `repo.test.mjs`。道具が足りるかは目で見る |
| 声の原稿の決まり | `polish-prompt.md`、`design-prompt.md` の「声の書き方」、`speakable.ts`（機械で確かに見分けられる物だけ。`check-design.ts` と、注文の題を見る `order.ts` が読む）、`design-format.md` | 字数の上限は `repo.test.mjs`、形の照らしは `tools.test.mjs`。言い回しの決まりは目で見る |
| 注文の欄と、返す `status.json`・`result.json` の形（`scripts/order.ts`・`job.ts`・`result.ts`） | SKILL.md の「When another program orders the video」、README の注文の節、`design-format.md` の「注文」の行 | 頼んだプログラムが読むので、欄の名前を黙って変えない。`tests/order.test.mjs` の壊した注文。SKILL.md の節の命令は `gate.test.mjs` が注文を渡して流す |
| 場面の中身が前と同じかを見比べる値（`scripts/scene-sha.ts`、絵を描く `pictures.ts`） | 字・声・画像で足した物は値に入れる（絵と道しるべは描いたコマから、鳴る音は本番の書き出しから取る）。土台の部品が remotion の新しい物を使うなら `tests/fake-render.mjs` に足す。README の `content_sha` の文 | `tests/scene-sha.test.mjs`（土台の部品を実際に動かすにせの描画。`pnpm install` していないと飛ぶ）。本物の描画で同じコードが同じ値になるかは、`pictures.ts` の描き方を変えたら手で流して見る。README の文は目で見る |
| 直しの注文（`scripts/order.ts`・`revise.ts`・`job.ts`、照らす `gate.ts`・`check-design.ts`、`tools/voice.ts`） | SKILL.md の「Revising a finished video」、README の直しの節、`design-format.md` の「注文」の行 | `tests/revise.test.mjs`。README の例は同じ試験が形を見る。文は目で見る |
| 画像の決まり | `pictures.md`、`design-format.md`、`check-design.ts` の `checkImages`、`gate.ts` の `checkImages`、`src/parts/Photo.tsx`、`Probe.tsx` の `uncredited` | 道具が止まることは `tools.test.mjs` と `gate.test.mjs`。指摘の文は `timeline.ts` の `UNCREDITED` の1か所。`pictures.md` が合うか、`Photo.tsx` と `uncredited` が画面で効くかは目で見る |
| 固有名詞の一覧（`audit.names`） | `check-design.ts` の `checkNames`、`design.ts` の `unsettled`・`forgotten`、`gate.ts` の `checkImages`、`rules.ts` の `GENERIC_WORDS`、`print-design.ts`、`design-format.md`、`design-prompt.md`、`pictures.md` | 英字の名前の漏れ、画像も理由も無い名前、画像があるのに名前だけの場面は `tools.test.mjs` と `gate.test.mjs`。仮名と漢字の名前、出どころが引用した人の漏れは目で見る |
| 設計図の項目 | `design-format.md`、`src/parts/timeline.ts`、`template/scripts/design.ts`、見本の `design.json` | `timeline.ts` と `design.ts` の型の食い違いは型の検査（`pnpm install` していないと飛ぶ）。`design-format.md` の形の例は目で見る |
| README.md | README.ja.md | 見出しの段の並びとコードの枠は `repo.test.mjs`。本文と表の訳は目で見る |
| 利用条件 | 公式の文書を開いて確かめ、`licenses.md` の日付も直す | 目で見る |

版とスキルの名前の食い違いは `repo.test.mjs` が見つけるので、表に書かない。

## 変えた後

`pnpm test` と `pnpm dlx @biomejs/biome@2.5.15 check .` を通す。型の検査は部品が無いと飛ばすので、先に `plugins/wakarium/template` で `pnpm install` する。道具（`template/scripts/`・`tools/`）は TypeScript で、ビルドせず Node の型を消す機能で動かす。相対 import は `.ts` まで書き、型だけなら `import type`、型を消すだけで動かない書き方（enum など）は使わない（`scripts/tsconfig.json` が止める。絵の部品には掛けない）。土台を変えたら、見本の `shots.ts` と `render.ts` も流し、画像を目で見る。

## 入れない物

- 実際に作った動画の台本・事実の表・声・画像。見本は架空の題材にする。README の `docs/sample.gif` は、見本を書き出した物から作る。
- 声のモデル・書体・書き出した動画。Remotion の文書や、ほかの人の文書の写し（場所を指すだけにする）。
- 手元のパス・メールアドレス・非公開のリポジトリの名前。
