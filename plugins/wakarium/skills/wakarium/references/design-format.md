# 設計図（design.json）の形

設計図は、声・画面の文字・絵の動きを、場面ごとに書いた1つの JSON。`check-design.ts` が照らし、`voice.ts` が声を作り、Remotion の部品がそのまま読む。動く見本は `src/films/sample/`（短い抜き出しなので、役はそろっていない）。

```json
{
  "meta": {
    "title": "動画の題",
    "aspect_ratio": "16:9",
    "total_duration_sec": 120,
    "target_sec": [110, 130],
    "visual_theme": "絵の全体の見た目を1文で",
    "audience": { "who": "見る人", "knows": ["マージ", "テスト（自動で流す物。手で触る確かめは含まない）"], "after": "見た後にできるようになってほしいこと" },
    "use_path": true,
    "path_labels": ["地図が流れのとき、道しるべの点の名前を順に。使わなければ空"],
    "key_points": ["要点1の1文", "要点2の1文", "要点3の1文"]
  },
  "scenes": [
    {
      "scene_id": 1,
      "role": "title",
      "title_lines": ["題の1行目（title の場面だけ）", "題の2行目"],
      "duration_sec": 4.2,
      "purpose": "この場面の役目",
      "point": "導入",
      "link": null,
      "message": "この場面で伝える1文",
      "narration": "lines の caption を、そのままつないだ物",
      "lines": [{ "line_id": "s01-1", "caption": "字幕に出す1文", "speech": "合成音声に読ませる文" }],
      "on_screen_text": { "headline": "見出し", "subtext": "補足。無ければ null" },
      "visual_spec": {
        "layout": "図の区画の中の置き方",
        "keeps": ["前の場面から同じ位置に残す部品。無ければ空"],
        "elements": ["部品の名前「中に書く文字」"],
        "motion": "場面全体の動きの流れ",
        "cues": [{ "line_id": "s01-1", "change": "この文を言っている間に、画面で起きる変化" }]
      },
      "fact_ids": ["A1"]
    }
  ],
  "images": [
    {
      "id": "tower",
      "name": "画像を付ける固有名詞",
      "shows": "何の画像か",
      "kind": "場所",
      "file": "images/<動画の名前>/tower.jpg",
      "bytes": 245760,
      "page": "https://…（出どころのページ）",
      "author": "作者",
      "license": "CC BY 4.0",
      "credit": "「画像の題」作者 / CC BY 4.0 / Wikimedia Commons",
      "scene_ids": [4]
    }
  ],
  "audit": {
    "title_options": [{ "title": "題の案", "content": "①を満たすか。理由", "clear": "②を満たすか。理由", "draw": "③を満たすか。理由", "chosen": false }],
    "questions": [{ "question": "問い", "answer": "動画の中の言葉だけで書いた答え", "scene_ids": [4, 5] }],
    "conclusion": { "answer": "題の問いへの答えを1文で", "scene_id": 3 },
    "terms": [{ "term": "声に出した新しい言葉", "scene_id": 3 }],
    "missing_facts": ["言いたかったが、表に無くて言わなかったこと"],
    "conflicts": ["骨子と表が食い違い、表に従った所"]
  }
}
```

## 機械が照らす決まり

| 項目 | 決まり |
|---|---|
| `role` | `title`（1場面・3〜5秒）→ `about`（1〜2場面・合わせて3〜10秒）→ `overview`（3〜6場面・20〜40秒）→ `example`（1場面以上）→ `summary`（2〜3場面・10〜20秒）。どれもあり、戻らない。最後の2場面は `summary` |
| 題 | 14〜24字。`title_lines` は2行で、1行14字まで。つなぐと `meta.title` になり、題の場面の `headline`・声とも同じ。`subtext`（添え書き）がある |
| `title_options` | 案が5つ以上。`chosen` が true の1つが `meta.title` と同じ |
| 具体例の位置 | `title`・`about`・`overview` の `fact_ids` に `例` が無い |
| `point` | `導入`・`1`・`2`・`3`・`まとめ` のどれか。`1`〜`3` は `key_points` の数と合う |
| `link` | `だから`・`でも`・`たとえば`・`すると`・`次に`。`title`・`about`・`overview` の1つ目は `null` でよい。`次に` は続けない |
| つなぎの言葉 | `overview` の最初の場面より後で、声の頭につなぎの言葉（「だから」「でも」「なぜなら」、前を指す「その」など）が無い場面は、続けて2つまで。`link` は見る人に聞こえないので、声の文を見る |
| 声 | 1場面に1〜2文、合わせて14〜42字。1文は38字まで |
| 見出し・補足 | 15字まで・25字まで（題の場面の見出しは、題の決まりに従う） |
| `speech` | 英字を残さない（カタカナで書く） |
| 耳で聞く文 | `caption` と `speech` に、括弧書き・行の頭の箇条書きの記号・コードの断片・5桁以上の量・単位の付いた2桁以上（か小数）の数を3つ以上並べた形が無い（数は `caption` だけを見る。日付と、「ISO 27001」のような番号はよい）。かぎかっこはよい。`caption` には読み仮名を添えてよい（漢字にはひらがなで「外（そと）」、英字にはカタカナで）。`speech` では二重に読まれるので、読みをかなで直に書く |
| `meta.audience` | `who`・`knows`・`after` がそろう。`knows` は、もう知っていて説明しない言葉。意味の幅がある言葉には、どこまで知っているかを括弧で短く添える。括弧の前の言葉が `audit.terms`（説明する新しい言葉）に無い。`meta.audience` が無い前の設計図は、知らせだけ |
| `images` | 無くてよい。あれば、上の欄がどれも埋まる。`kind` は `人物`・`場所`・`作品`・`製品`・`ロゴ`・`その他`。`人物` には `public_role`（どういう公の人か）が要る。条件が「不明」の物は落とす。自分用か、身内・内部向けの動画で、公開の許可が無い画像を使うときは `license` を「非公開に限る」と書く（知らせだけ）。`credit`（画面に出す出どころ）は、CC0・パブリックドメイン・自作のほかは要り、作者と、CC のライセンス名が入る。1場面で合わせて60字まで。`license` が「自作」（後ろに空白か括弧の説明は可）なら `page` は要らない。NC・ND・SA は知らせだけ |
| `line_id` | `s`＋2桁の場面の番号＋`-`＋文の番号。どれにも `cues` が1つ以上 |
| `elements` | 6つまで |
| `target_sec` | 頼まれた長さの下と上（秒）。見積もりの合計は前後5%まで外れてよい。声を作った後の長さは、余りなしで収める |
| `meta.voice` | `voice.ts pace` が書く（声の番号・速さ・エンジンと、1秒に話す拍の数）。手で書かない |
| 指す先 | 声・見出し・補足に「〜側」「こちら」「そちら」「あちら」「向こう」を使わない（「内側」のような向きはよい）。「これ」「それ」「あれ」は知らせだけ |
| `duration_sec` | `speech` の拍の数 ÷ 1秒に話す拍の数（測る前は 8）＋ 0.28 ×（文の数 − 1）＋ 0.7 を、小数1桁に丸める。拍は、漢字1.8・句読点3・数字2・かぎかっこと小さいかな0・ほか1。3〜8秒 |
| `total_duration_sec` | 全場面の合計。220秒まで |
| `fact_ids` | 事実の表の番号か `例`。つなぎだけの場面は空 |
| `conclusion` | `answer` があり、`scene_id` が `about` か、`overview` の最初の場面を指す |
| `audit` | `terms` は6つまでで、最後の2場面に無い。`questions` のどれにも、答える場面がある |

`duration_sec`・`total_duration_sec`・`narration` は、`check-design.ts --fill` が計算して書き込む。

`--short` を付けると、`role` ごとの場面の数と秒、つなぎの言葉、`conclusion` を見ない。見本や抜き出しのためで、人に渡す動画には使わない。

字数は、句読点・記号・空白・英字も1字と数え。
