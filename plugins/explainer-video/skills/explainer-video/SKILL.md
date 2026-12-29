---
name: explainer-video
description: Makes a narrated explainer video in Japanese (16:9 MP4 with captions and synthetic voice) with Remotion, for people who know nothing about the topic. Works in order - ask, fact table, scene plan, a test with a first-time viewer, voice choice, drawing, frame-by-frame check, render - so that wrong claims and confusing stories are caught before anything is drawn. Use whenever the user wants a video that explains a product, tool, mechanism, feature or procedure, even if they only say "make a video about this", "解説動画を作って", "紹介動画", "説明の動画", "この仕組みを動画にして", or asks to plan, script or fix such a video. Not for editing filmed footage, screen recordings, live-action, music videos, or slides.
---

# Make an explainer video

A viewer sees the video once, without stopping, and knows nothing about the topic. The video passes when that person can answer the questions it set out to answer, with the reasons, in their own words.

Most weak explainer videos fail in the script, not in the drawing: they open with an example before saying what the video is about, list steps without saying why, or claim things nobody checked. Drawing is the slow part, so settle the story first.

The narration is Japanese, and so are the prompts and the tools' messages. Their length limits count Japanese characters.

## Where things are

`<root>` is the plugin folder, two folders above this SKILL.md.

| Thing | Use |
|---|---|
| `<root>/tools/new-project.mjs <new folder>` | Copy the Remotion project to a new folder |
| `<root>/tools/check-design.mjs --facts <facts.md> [--banned <words.txt>] [--fill] <design.json>` | Count lengths, seconds, order and fact numbers. Exit code 0 means no findings. `--fill` first writes the values that follow from the captions (seconds, total, `narration`) into the file |
| `<root>/tools/print-design.mjs <design.json> [full]` | Print the plan so a person can read it |
| `<root>/tools/viewer-copy.mjs <design.json> <out.json>` | Copy the plan without the answers, for the viewer |
| `<root>/tools/voice.mjs list / try / make` | List voices, compare them, voice every line. `make --silent` needs no engine |
| `scripts/shots.mjs`, `scripts/render.mjs` (in the copied project) | Take frames and find overflow; render the MP4 and check it |

| Read this | When |
|---|---|
| [references/design-prompt.md](references/design-prompt.md) | Step 3 |
| [references/design-format.md](references/design-format.md) | Step 3, or when the checker reports something |
| [references/viewer-prompt.md](references/viewer-prompt.md) | Step 4 |
| [references/licenses.md](references/licenses.md) | Step 1 (the Remotion row only), step 5 (voice), step 8 (hand-over) |
| [references/build-prompt.md](references/build-prompt.md) | Step 6 |

Needs Node.js 22.18 or later and `ffmpeg`. Steps 1 to 4 need only Node.js, so do not install anything or start an engine before step 5.

## Steps

### 1. Ask

Settle these five with the user. Ask only what the conversation has not already answered, and offer a suggestion with each question.

| Ask | Why it matters |
|---|---|
| Who watches, and what do they already know? | Decides which words need explaining |
| What is it about, and what is out of scope? | Keeps it to three points |
| What for: which questions must the viewer be able to answer afterwards? | These become the pass criteria in step 4 |
| How long? | About 5 seconds per scene, so 2 minutes is about 24 scenes. Under about 50 seconds the fixed order does not fit; over 220 seconds the checker refuses |
| Which words: the product name as spoken, plain wording for hard terms, words to avoid | The voice and the screen must agree |

Also ask whether the video is for a company, because Remotion is paid above a certain company size (see licenses.md).

Make the project folder with `new-project.mjs`, where the user wants the work kept (outside any repository the video is about). From here on, paths start in that folder. Choose a film name (letters, digits, hyphens) and write `src/films/<name>/brief.md` in Japanese. If there are words to avoid, also write them one per line in `src/films/<name>/banned.txt` and pass it to the checker with `--banned`.

```markdown
# 題材: <1行>
- 見る人:
- 長さ:
- 扱わないこと:
- 全体の地図（流れなら3〜5つの点の名前、仕組みなら登場する物）:

## 見終わった人が答えられる問い
| 問い | 答えの骨子 | 答えに必ず入る点 |
|---|---|---|

## 具体例（説明のための作り話。ここにある出来事だけを使う）
## 言葉の言い換え
| 言葉 | 初めて出すときの説明 |
|---|---|
```

Use one concrete example through the whole video. A new example costs the viewer a fresh start.

**Done when** every question has an outline answer and the points that answer must contain.

### 2. Build the fact table

Write `src/films/<name>/facts.md`. The video may only say what is in this table, because a fluent script hides invented claims well.

```markdown
| 番号 | 事実 | なぜ | 出どころ |
|---|---|---|---|
| A1 | <1つの事実。条件があれば条件も> | <出どころに書かれた理由。無ければ空> | <文書の節・コードの場所・URL> |
```

- Number rows with one capital letter and digits (`A1`, `B12`). The checker reads this column.
- Take facts from primary sources: code, official documents, or the user's own statement. Open the source itself, because search summaries mix up conditions and models. Do not write from memory.
- Fill 「なぜ」 only when the source gives the reason.
- List what you could not confirm under the table, without a number, so that it cannot be used in the video. Ask the user about it. If they confirm it, give it a row with the user as the source.

**Done when** every point in the outline answers has a row, and every row has a source.

### 3. Make the scene plan

Give [design-prompt.md](references/design-prompt.md) to a fresh agent with its placeholders filled in (or follow it yourself if you cannot start agents). It writes `design.json` in a fixed order: a title card, what the video is about, an overview with a map of the whole, one example followed across that map, and a recap. Viewers who meet the example first cannot tell what it is an example of.

Run `check-design.mjs`. Then read `print-design.mjs` output top to bottom yourself, since the checker counts but does not understand.

**Done when** the checker reports 0 findings and the title meets all three conditions: it says what the video is about, a newcomer understands it, and it makes them want to watch.

### 4. Test it on a first-time viewer

Send [viewer-prompt.md](references/viewer-prompt.md) to a new agent that has not seen the brief or the facts: **the title alone first**, then the script made by `viewer-copy.mjs`. Someone who has read the brief fills gaps without noticing, so neither you nor the writer can play this part.

Compare the answers with 「答えに必ず入る点」 and the pass table in that file. Return the failures to the writer, fix, and rerun the checker. If the title, the order or a point changed, test again with another new agent.

Show the user the title and the `print-design.mjs` output before going on. Changing a sentence is cheap here and expensive after step 6.

**Done when** every required point appears in the viewer's answers and the user accepts the script.

### 5. Choose and make the voice

The user starts a speech engine that has the VOICEVOX-style HTTP API (AivisSpeech by default; set `TTS_URL` for another).

1. `voice.mjs list`, then `voice.mjs try --speaker <2 or 3 ids> --out <folder> --text <one sentence from the script>`. Use the same sentence for all of them, and give the user the files. **The user chooses by ear**; you cannot hear them.
2. Check the chosen voice's license.
3. `voice.mjs make --speaker <id> --design src/films/<name>/design.json --out public/voice/<name>`.
4. Compare each 「読み」 line with the script. Fix a misreading by changing `speech` only, and make the voice again.

If there is no engine yet, `make --silent` gives silent files of about the right length so that step 6 can start. Replace them before the hand-over.

**Done when** the user has picked a voice, every `line_id` has a file, and every reading is right.

### 6. Draw it and look at every scene

Run `npm install` in the project (this downloads Remotion and, on the first run, a browser). Give [build-prompt.md](references/build-prompt.md) to an agent, one per film.

Then open the middle and last frame of **every** scene yourself, next to the narration. The script finds overflow and overlap; it does not see an arrow pointing the wrong way, or a picture that says something other than the voice.

**Done when** `shots.mjs` reports 0 findings (or each one left has a reason) and picture and narration agree in every scene.

### 7. For a series, show the first film before making the rest

Finish one film and wait for the user's reaction. A wrong tone or style repeated across four films costs four times as much. After approval, reuse the same voice, `src/parts/` and example. Each film must still make sense on its own.

### 8. Render and hand over

Run `node scripts/render.mjs <name>`. It writes `out/<name>.mp4` and `out/<name>.jpg` (the title card, usable as a thumbnail) and checks size, frame rate, sound track and length.

Tell the user:

- where the files are, and the length
- **what was not checked.** Always say that nobody has listened to it: accents, odd pauses and volume need the user's ears. Add facts still unconfirmed and viewer remarks left in place
- the voice name and license, and whether Remotion needs a paid license

**Done when** all checks in `render.mjs` pass and the user has this list.
