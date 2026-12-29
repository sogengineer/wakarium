---
name: wakarium
description: Makes a narrated explainer video in Japanese (16:9 MP4 with captions and synthetic voice) with Remotion, for people who know nothing about the topic. Works in order - ask, fact table, scene plan, a test with a first-time viewer, voice choice, drawing, frame-by-frame check, render - so that wrong claims and confusing stories are caught before anything is drawn. Use whenever the user wants a video that explains a product, tool, mechanism, feature or procedure, even if they only say "make a video about this", "解説動画を作って", "紹介動画", "説明の動画", "この仕組みを動画にして", or asks to plan, script or fix such a video. Not for editing filmed footage, screen recordings, live-action, music videos, or slides.
---

# Make an explainer video

A viewer sees the video once, without stopping, and knows nothing about the topic. The video passes when that person can answer the questions it set out to answer, with the reasons, in their own words.

Most weak explainer videos fail in the script, not in the drawing: they open with an example before saying what the video is about, list steps without saying why, or claim things nobody checked. Drawing is the slow part, so settle the story first.

The narration is Japanese, and so are the prompts and the tools' messages. Their length limits count Japanese characters.

## Where things are

`<root>` is the plugin folder: the one that contains `skills/`, `tools/` and `template/`.

| Thing | Use |
|---|---|
| `<root>/tools/new-project.mjs <new folder>` | Copy the Remotion project to a new folder |
| `scripts/step.mjs <name>` (in the copied project) | **Start here every time.** Shows which steps are done, the first thing missing, and the command to run next |
| `scripts/check-design.mjs --facts <facts.md> [--banned <words.txt>] [--fill] <design.json>` (in the copied project) | Count lengths, seconds, order and fact numbers. Exit code 0 means no findings. `--fill` first writes the values that follow from the captions (seconds, total, `narration`) into the file |
| `<root>/tools/print-design.mjs <design.json> [full]` | Print the plan so a person can read it |
| `<root>/tools/viewer-copy.mjs <design.json> <out.json>` | Copy the plan without the answers, for the viewer |
| `<root>/tools/voice.mjs list / try / pace / make / readings` | List voices, compare them, measure the chosen one, voice every line, print the readings. `make --silent` needs no engine |
| `scripts/title.mjs`, `scripts/shots.mjs`, `scripts/render.mjs` (in the copied project) | Take the title card; take five frames per scene and find overflow and overlap; render the MP4 and check it |

| Read this | When |
|---|---|
| [references/design-prompt.md](references/design-prompt.md) | Step 3 |
| [references/design-format.md](references/design-format.md) | Step 3, or when the checker reports something |
| [references/viewer-prompt.md](references/viewer-prompt.md) | Step 4 |
| [references/licenses.md](references/licenses.md) | Step 1 (the Remotion row only), step 5 (voice), step 8 (hand-over) |
| [references/build-prompt.md](references/build-prompt.md) | Step 6 |

Needs Node.js 22.18 or later and `ffmpeg`. Steps 1 to 4 need only Node.js, so do not install anything or start an engine before step 5.

## The gate

The tools stop when an earlier step is missing, or when something changed after it was checked or approved. The message says what is missing and what to run. Do what it says; do not edit `progress.json`, the tools or the recorded hashes to get past it.

Two records belong to the user: the title card and the voice. Run `step.mjs <name> approve title|voice "<words>"` only after the user has answered in this conversation, and copy their words exactly. If they have not answered, wait. An approval you write yourself defeats the check, because nobody else will notice a title or voice the user never chose.

Take frames and render only with the project's scripts. A script of your own run from another folder makes Remotion download a browser without asking.

## Steps

### 1. Ask

Settle these five with the user. Ask only what the conversation has not already answered, and offer a suggestion with each question.

| Ask | Why it matters |
|---|---|
| Who watches, and what do they already know? | Decides which words need explaining |
| What is it about, and what is out of scope? | Keeps it to three points |
| What for: which questions must the viewer be able to answer afterwards? | These become the pass criteria in step 4 |
| How long? Write it as a range in `meta.target_sec`, such as `[110, 130]` | About 5 seconds per scene, so 2 minutes is about 24 scenes. Under about 50 seconds the fixed order does not fit; over 220 seconds the checker refuses |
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

Run `node scripts/check-design.mjs`. Then read `print-design.mjs` output top to bottom yourself, since the checker counts but does not understand.

**Done when** the checker reports 0 findings and the title meets all three conditions: it says what the video is about, a newcomer understands it, and it makes them want to watch.

### 4. Test it on a first-time viewer

Send [viewer-prompt.md](references/viewer-prompt.md) to a new agent that has not seen the brief or the facts: **the title alone first**, then the script made by `viewer-copy.mjs`. Someone who has read the brief fills gaps without noticing, so neither you nor the writer can play this part.

Compare the answers with 「答えに必ず入る点」 and the pass table in that file. Return the failures to the writer, fix, and rerun the checker. If the title, a scene's `role`, or a scene's `message` changed, test again with another new agent. Rewording alone needs no retest. Stop after the second viewer: give the user the points still missed instead of testing forever.

Record the result: `node scripts/step.mjs <name> done viewer "<what the viewer could answer>"`.

Agents tend to open the whole script at once although the prompt asks for one scene at a time, so trust the answers after viewing more than the per-scene notes.

Show the user the title and the `print-design.mjs` output before going on. Changing a sentence is cheap here and expensive after step 6.

**Done when** the pass table is met, or the user has accepted what is still missed, and the user accepts the script.

### 5. Choose and make the voice

The user starts a speech engine that has the VOICEVOX-style HTTP API (AivisSpeech by default; set `TTS_URL` for another).

1. `voice.mjs list`, then `voice.mjs try --speaker <2 or 3 ids> --out <folder> --text <one sentence from the script>`. Use the same sentence for all of them, and give the user the files. **The user chooses by ear**; you cannot hear them. To change the speed, let them hear it too (`--speed 1.1`).
2. Check the chosen voice's license (see licenses.md).
3. `voice.mjs pace --speaker <id> --design src/films/<name>/design.json` measures how fast that voice speaks and writes it into the plan. Real voices are often slower than the default estimate. Rerun the checker with `--fill`, and shorten what no longer fits before making any audio.
4. Record the user's choice: `node scripts/step.mjs <name> approve voice "<the user's words>"`.
5. `voice.mjs make --speaker <id> --design src/films/<name>/design.json --out public/voice/<name>`. It stops if a scene is outside 3 to 8 seconds or the film is outside `meta.target_sec`. Shorten `caption` and `speech`, rerun the checker with `--fill`, and remake only the changed lines with `--only s03-1,s07-2`.
6. `voice.mjs readings --design … --out …` prints every reading and marks characters with more than one (外 is soto or hoka). Compare each with the script. Fix a misreading by writing that word in kana in `speech`. Then `node scripts/step.mjs <name> done readings "<what you fixed>"`.

If there is no engine yet, `make --silent` gives silent files of about the right length so that drawing can start. The render waits for the real voice.

**Done when** `step.mjs` shows every voice step as done.

### 6. Draw it and look at every scene

Run `npm install` in the project. Remotion also needs its own browser: ask the user before downloading it, then run `npx remotion browser ensure` in the project. The scripts never download it themselves.

1. **Draw the title card first** and show it to the user before drawing anything else. Run `node scripts/title.mjs <name>`, send the image, and offer a second look if you have doubts. Record their answer with `approve title`. A new look chosen after the render means rendering again.
2. Give [build-prompt.md](references/build-prompt.md) to an agent, one per film.
3. Run `node scripts/shots.mjs <name> <folder>`. It takes five frames of each scene, including the change from the scene before and three while things move.
4. Open the frames of **every** scene yourself, next to the narration. The script finds overflow, overlapping text, and lines or shapes over words. It does not see an arrow pointing the wrong way, or a picture that says something other than the voice.
5. `node scripts/step.mjs <name> done frames "<what you fixed, and why any finding stays>"`.

Any later change to the plan, the voice or the drawing makes steps 3 to 5 due again.

**Done when** picture and narration agree in every scene and `step.mjs` asks for the render.

### 7. For a series, show the first film before making the rest

Finish one film and wait for the user's reaction. A wrong tone or style repeated across four films costs four times as much. After approval, reuse the same voice, `src/parts/` and example. A film must not import from another film's folder, because fixing one would break the other; the gate refuses it. Move what they share to `src/parts/`. Each film must still make sense on its own.

### 8. Render and hand over

Run `node scripts/render.mjs <name>`. It writes `out/<name>.mp4` and `out/<name>.jpg` (the title card, usable as a thumbnail) and checks size, frame rate, sound track and length. `out/<name>.json` records which plan, voice and drawing the MP4 was made from. Run `step.mjs` once more just before handing over: it reports an MP4 that is older than its inputs.

Tell the user:

- where the files are, and the length
- **what was not checked.** No tool here can hear. Ask the user to play it once from start to end and listen for accents, odd pauses, volume, and whether the voice sounds natural. Add facts still unconfirmed and viewer remarks left in place
- the voice name and license, and whether Remotion needs a paid license

**Done when** `step.mjs` exits with 0 and the user has this list.
