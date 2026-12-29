# explainer-video

English: [README.md](README.md)

Claude Code で使うスキルです。題材を何も知らない人に向けた、日本語の声つきの解説動画を作ります。絵を描く前に話を固めるので、間違った説明や分かりにくい台本を、直しやすいうちに見つけられます。

## 先に話を確かめ、それから描く

```mermaid
flowchart LR
    Q["聞く<br/>だれに・何を・<br/>何のために・長さ"] --> F["事実の表<br/>動画で言えるのは<br/>これだけ"]
    F --> D["設計図<br/>題・概要・<br/>具体例・まとめ"]
    D --> C{"機械が照らす<br/>字数・順番・<br/>事実の番号"}
    C -- "外れあり" --> D
    C -- "外れなし" --> V{"初めて見る人の役<br/>題だけ、<br/>次に台本"}
    V -- "答えられない" --> D
    V -- "答えられた" --> S["声<br/>あなたが耳で選ぶ"]
    S --> B["描いて、<br/>全場面を見る"]
    B --> M["MP4 と<br/>サムネイル"]
    classDef check fill:#fff8c5,stroke:#9a6700,color:#3b2300
    classDef step fill:#ddf4ff,stroke:#0969da,color:#0a3069
    classDef out fill:#dafbe1,stroke:#1a7f37,color:#0f5323
    class C,V check
    class Q,F,D,S,B step
    class M out
```

## どの動画も、同じ順番で始まる

| 順 | 部分 | 役目 |
|---|---|---|
| 1 | 題の1枚 | 何の動画かを、初めて見る人に分かる言葉で伝え、見たいと思わせる。サムネイルにもなる |
| 2 | 何の動画か | だれに向けた物か、見終わると何が分かるか |
| 3 | 概要 | それは何か、何のためか、全体の地図 |
| 4 | 具体例 | 1つの例を、地図の上でたどる。困る場面が先、答えが後 |
| 5 | まとめ | 地図に戻り、問いの答えをもう一度言う |

## 入れ方

Node.js 22.18 以上と `ffmpeg` が要ります。声を作るには、VOICEVOX と同じ形の HTTP の口を持つ音声合成エンジン（[AivisSpeech](https://aivis-project.com/) など）が要ります。

```sh
git clone <このリポジトリ> explainer-video
claude plugin marketplace add ./explainer-video
claude plugin install explainer-video@explainer-video
```

## 使い方

Claude Code に頼みます。

> 図書館の取り置きの仕組みを、使ったことのない人に説明する2分の動画を作って。

足りないことを聞き、台本を見せ、声を耳で選んでもらってから、`out/<名前>.mp4` と `out/<名前>.jpg` を渡します。

付属の10秒の見本（無音。架空の図書館）を見るには、次のように流します。

```sh
T=explainer-video/plugins/explainer-video/tools
node $T/new-project.mjs my-video && cd my-video && npm install
node ../$T/voice.mjs make --silent --design src/films/sample/design.json --out public/voice/sample
node scripts/render.mjs sample
```

## 限り

- 声・プロンプト・道具の表示は日本語です。字数の決まりも、日本語の字数で数えます。
- 1本は、およそ50〜220秒です。横型（16:9、1920×1080、30fps）だけです。BGM は付けません。
- AI には音が聞こえません。アクセント・間・音の大きさは、あなたの耳で確かめてください。
- 照らしは、数えて比べるだけです。事実の表に書いたことが本当かどうかは分かりません。
- 試したのは macOS だけです。ふだんの書体は macOS に付いている物なので、ほかの OS では Noto Sans JP を入れてください。

## 使っている物の利用条件

Remotion は、個人と、3人までの会社なら無料です。それより大きい会社は、有料のライセンスが要ります。声は声ごとに条件が違い、商用に使えない声もあります。出どころと、確かめられなかったことは [licenses.md](plugins/explainer-video/skills/explainer-video/references/licenses.md)（英語）にあります。

## 直すとき

`npm test` で全部の検査が回ります（壊した設計図が落ちること、偽のエンジンでの声の道具、リンク、名前、型）。型の検査には `plugins/explainer-video/template` での `npm install` が要り、していなければ飛ばします。
