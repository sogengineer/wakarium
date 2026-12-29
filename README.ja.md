# wakarium

English: [README.md](README.md)

日本語の声が付いた解説動画を作る、Claude Code のスキルです。題材を渡すと、確かめた事実から台本を書き、初めて見る人の役をする別の AI に台本を試し、Remotion で動画を描きます。

![付属の見本。題の1枚、概要、具体例の順に進む](docs/sample.gif)

これは付属の10秒の見本で、題材は架空の図書館です。完成した動画には声が付き、長さは50〜220秒です。

名前は「わかる」と「プラネタリウム」を合わせました。見ると分かる所、という意味です。

## 描く前に台本を確かめる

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

いちばん時間がかかるのは絵を描く所なので、このスキルは先に台本の間違いを探します。動画で言えるのは事実の表にあることだけで、表の各行には出どころを書きます。

## 手順が欠けると道具が止まる

いまどこまで済み、次に何を流せばよいかは、1つの命令で分かります。

```text
$ node scripts/step.mjs my-topic
○ 設計図
○ 初めて見る人の確かめ
× 声の了承（利用者）
...
足りない物: 声の了承（利用者）: 了承の後に、声か速さかエンジンが変わった
```

次のときは、書き出しも同じ形の文を出して止まります。

- 題の1枚か声を、あなたがまだ選んでいない。または、選んだ後に変わった。音声合成エンジンの版が変わったときも含む。
- 声が字幕と合わない。または、場面か動画全体が長すぎる。
- コマを検査した後に、台本・声・絵のどれかが変わった。

書き出した後に元の物が変わると、MP4 が古いことも知らせます。あなたが選んだときの言葉は、エージェントがそのまま記録します。本当にあなたが言った言葉かどうかは、道具には分かりません。

## どの動画も同じ順番で始まる

| 順 | 部分 | 役目 |
|---|---|---|
| 1 | 題の1枚 | 何の動画かを、初めて見る人に分かる言葉で伝える。サムネイルにもなる |
| 2 | 何の動画か | だれに向けた動画か、見終わると何が分かるか |
| 3 | 概要 | それは何か、何のためか、全体の地図 |
| 4 | 具体例 | 1つの例を地図の上でたどる。困る場面が先、答えが後 |
| 5 | まとめ | 地図に戻り、答えをもう一度言う |

## 入れ方

```sh
claude plugin marketplace add sogengineer/wakarium
claude plugin install wakarium@wakarium
```

ほかに、次の物が要ります。

- Node.js 22.18 以上と `ffmpeg`。
- VOICEVOX と同じ形の HTTP API を持つ音声合成エンジン。試したのは [AivisSpeech](https://aivis-project.com/) です。
- 初めて使うときのインターネット接続。`npm install` が Remotion をダウンロードします。Remotion には専用のブラウザも要り、スキルはダウンロードの前に聞きます。

## 使い方

Claude Code に頼みます。

> 図書館の取り置きの仕組みを、使ったことのない人に説明する2分の動画を作って。

スキルは足りないことを聞き、台本を見せます。声はあなたが耳で選びます。できあがるのは `out/<名前>.mp4` と、サムネイルの `out/<名前>.jpg` です。

付属の見本は、音声合成エンジンが無くても書き出せます。

```sh
git clone https://github.com/sogengineer/wakarium.git
node wakarium/plugins/wakarium/tools/new-project.mjs my-video
cd my-video
npm install
npx remotion browser ensure
node scripts/render.mjs sample
```

## 制限

- 声、プロンプト、道具の表示は日本語です。長さの決まりも日本語の字数で数えます。
- 動画は横型（16:9、1920×1080、30fps）で、BGM は付きません。
- AI には音が聞こえません。公開する前に、アクセント、間、音の大きさを耳で確かめてください。
- 照らしの道具がするのは、長さを数えることと、事実の番号を表と比べることです。表に書いた事実が本当かどうかは分かりません。
- 試したのは macOS だけです。初めの設定の書体は macOS に付いている物なので、ほかの OS では Noto Sans JP を入れてください。

## 利用条件

このスキルは [MIT License](LICENSE) です。使っている物には、それぞれの条件があります。

- Remotion は、個人と、3人までの会社なら無料です。それより大きい会社は有料のライセンスが要ります。
- 声は1つずつ条件が違い、商用に使えない声もあります。

条件の出どころと、確かめていない条件は [licenses.md](plugins/wakarium/skills/wakarium/references/licenses.md)（英語）にあります。

## 直すとき

`npm test` で試験が回ります。型の検査には `plugins/wakarium/template` での `npm install` が要り、していなければ飛ばします。直すときの決まりは [AGENTS.md](AGENTS.md) にあります。
