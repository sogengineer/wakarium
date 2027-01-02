# wakarium

Japanese: [README.ja.md](README.ja.md)

A skill for Claude Code that makes narrated explainer videos in Japanese. You give it a topic. It writes a script from checked facts for the viewer you have in mind, tests it on a first-time viewer (another AI agent), polishes it for the ear, and draws the video with Remotion.

![The bundled sample: a title card, then an overview, then an example](docs/sample.gif)

This is the bundled 10-second sample about a made-up library. A finished film has a voice and runs 50 to 220 seconds.

The name joins two Japanese words: *wakari* (わかり, understanding) and *umu* (生む, to give rise to). Wakarium makes videos that give rise to understanding. They are meant for you, or for people close to you such as your own team. If you want to publish one, say so at the start, because fewer pictures can then be used.

## It checks the script before it draws

```mermaid
flowchart TD
    Q["Ask<br/>who watches, what they know,<br/>what for, how long"] --> F["Fact table<br/>the video may say<br/>only this"]
    F --> D["Scene plan<br/>title, overview,<br/>example, recap"]
    D --> C{"Script counts<br/>lengths, order,<br/>fact numbers"}
    C -- "findings" --> D
    C -- "none" --> V{"First-time viewer<br/>title only,<br/>then the script"}
    V -- "could not answer, or<br/>needless explanation" --> D
    V -- "answered" --> P["Polish the narration<br/>wording only,<br/>for the ear"]
    P --> I["Pictures for names<br/>license checked,<br/>you approve the list"]
    I --> S["Voice<br/>you choose by ear"]
    S --> B["Draw, and look at<br/>every scene"]
    B --> M["MP4 and<br/>thumbnail"]
    classDef check fill:#fff8c5,stroke:#9a6700,color:#3b2300
    classDef step fill:#ddf4ff,stroke:#0969da,color:#0a3069
    classDef out fill:#dafbe1,stroke:#1a7f37,color:#0f5323
    class C,V check
    class Q,F,D,P,I,S,B step
    class M out
```

Drawing takes longest, so the skill looks for mistakes in the script first. The video may only state what is in the fact table, and each row of the table names its source.

### It fits the viewer

The skill first settles who watches, what they already know, and what they should be able to do afterwards. If you do not say, it proposes one viewer and asks. Words that viewer already knows are not explained, so a video for developers does not stop to say what a merge is. The first-time viewer plays that same person, and also reports explanations it did not need.

### It polishes the narration for the ear

Before any voice is made, a Sonnet subagent rewrites the narration as a script to be read aloud. It replaces stiff words and words that sound alike, turns brackets into short sentences, and leaves detailed numbers, code and tables to the screen. The main agent then compares every sentence before and after, and undoes any change of meaning. The plan checker also refuses brackets, bullet marks, code and long numbers in the narration.

If the separate skill [yomiyasu](https://github.com/nanaism/yomiyasu) is installed, its rules for natural Japanese are applied first. Without it, this step still runs with the rules above.

### It finds pictures for names, with their licenses

When a person, place or product is easier to follow when seen, the skill looks for a picture whose license allows it. It shows you the list before downloading anything, and the film shows the credit on screen.

## The tools stop when a step is missing

One command shows where a film stands and what to run next:

```text
$ node scripts/step.ts my-topic
○ 設計図
○ 初めて見る人の確かめ
○ 原稿の推敲
○ 画像
× 声の了承（利用者）
...
足りない物: 声の了承（利用者）: 了承の後に、声か速さかエンジンが変わった
```

The render stops with the same kind of message in these cases:

- You have not chosen the title card or the voice, or they changed after you chose. A new version of the speech engine counts as a change.
- A picture was not approved by you, or its source, author, license or required credit is missing.
- The voice no longer matches the captions, or a scene or the film runs too long.
- The script, the voice or the drawing changed after the frames were checked.

After a render, the tool also tells you when the MP4 is older than what it was made from. Your choices are recorded in your own words by the agent. The tool cannot tell whether you really said them.

## Every film opens in the same order

| Order | Part | Job |
|---|---|---|
| 1 | Title card | Says what the video is about in words that viewer understands. Also the thumbnail |
| 2 | What this is about | Who it is for, and what they will know at the end |
| 3 | Overview | What the topic is, what it is for, and a map of the whole |
| 4 | Example | One example followed across the map. The trouble comes first, then the answer |
| 5 | Recap | Back to the map, and the answers again |

## Install

```sh
claude plugin marketplace add sogengineer/wakarium
claude plugin install wakarium@wakarium
```

You also need:

- Node.js 22.18 or later, and `ffmpeg`.
- pnpm. `corepack enable pnpm` installs it, or `npm install -g pnpm` if your Node.js comes without Corepack (25 and later).
- A speech engine that has the same HTTP API as VOICEVOX. The skill was tried with [AivisSpeech](https://aivis-project.com/).
- An internet connection the first time, because `pnpm install` downloads Remotion, and Remotion needs its own browser. The skill asks before downloading the browser.

## Use it

Ask Claude Code:

> Make a two-minute explainer video about how our library's book reservations work, for people who have never used one.

The skill asks for what is missing and shows you the script. You pick a voice by ear. You get `out/<name>.mp4` and the thumbnail `out/<name>.jpg`.

To render the sample yourself, without a speech engine:

```sh
git clone https://github.com/sogengineer/wakarium.git
node wakarium/plugins/wakarium/tools/new-project.ts my-video
cd my-video
pnpm install
pnpm exec remotion browser ensure
node scripts/render.ts sample
```

## Call it from another program

Another program can order a video with a JSON file, and Claude Code then makes it without asking anything. Name the file in the environment variable `WAKARIUM_ORDER`, and tell Claude Code which new folder to work in. Also pass `FILM_BROWSER`, the path of a headless Chrome shell: a new folder has none, and nothing is downloaded without asking.

```json
{
  "version": 1,
  "order_id": "order-1",
  "kind": "new",
  "material_dir": "/path/to/material",
  "audience": { "who": "この PR をレビューする開発者", "knows": null },
  "message": null,
  "include": [{ "id": "i1", "text": "失敗したときの戻し方" }],
  "avoid": [],
  "title": null,
  "voice": null,
  "speed": null,
  "example": null,
  "note": null,
  "max_bytes": 10000000
}
```

Every field is required, and unknown fields are refused. `null` means that the skill decides; for `avoid` and `note` it means none. `material_dir` holds `pr.json`, `body.md`, `diff.patch` and, optionally, `docs/`.

The approvals still do not come from the agent. A tool compares the title and voice with the order, and records only what the order allows. These tools print JSON and need no agent:

| Tool | Use |
|---|---|
| `template/scripts/order.ts check <order.json>` | Faults in the order and the length limits, before you start. It also refuses a title that the script check would refuse, or one too long to read in the title scene. The second needs the speech engine and is skipped for titles with Latin letters; `title.checked` says whether it was done |
| `template/scripts/preflight.ts` | What is installed and what is missing. It installs nothing |
| `tools/voice.ts list --json` | Voice numbers, names and license names |
| `tools/voice.ts sample --speaker <id> --speed <n> --out <wav>` | One fixed sentence in that voice |
| `scripts/clean.ts` (in the project folder) | Removes the installed parts and temporary files afterwards |

The project folder gets `status.json` while the work runs and `result.json` at the end. `result.json` says `made` or `failed`, with the video, what was used, what the skill decided, where it differs from the order, the scenes, and what was not checked. Both files are at the top of the folder, paths in them are relative to it, and `order_sha` is the SHA-256 of the order file it was made from. If there is no `result.json`, the run was cut off, for example by a usage limit. Run it again in the same folder to resume. When the order changes, everything from the fact table on is made again.

Every scene in `result.json` has `content_sha`, for new videos too: a value for comparing whether the scene's content is the same as before. It stays the same when the content is the same, even if the scene now starts at another time, and changes when its text, voice, sound, pictures, drawing or road map changes. It is `null` when the tool could not make it for a new video, and `unchecked` then says so. The value comes from drawing every frame of the scene and writing out its sound, so compare values made with the same tools and browser on the same computer. For this, an ordered video is rendered one frame after another, then drawn and its sound written once more, which makes rendering several times slower. A video ordered before this cannot be revised.

### Revise scenes of a finished video

To fix some scenes of a finished video, order it like this. Work in a new folder, which is neither the first one nor inside it.

```json
{
  "version": 1,
  "order_id": "order-2",
  "kind": "revise",
  "base": { "project_dir": "/path/to/first", "order_id": "order-1", "design_sha": "<design_sha in result.json>" },
  "fixes": [
    { "scene_id": 5, "how": "reading", "note": "「行」は「ぎょう」と読む" },
    { "scene_id": 8, "how": "remove", "note": null }
  ],
  "max_bytes": 10000000
}
```

| Field | Meaning |
|---|---|
| `base.project_dir` | The folder of the finished video, as a path from `/` |
| `base.order_id`, `base.design_sha` | The values in its `result.json` |
| `fixes` | One or more scenes to fix. `scene_id` is the number in `scenes` |
| `how` | `wording`, `reading`, `timing` (voice and drawing out of step), `picture` (hard to understand), `long` or `remove` |
| `note` | What you want, or `null` |

The folder of the finished video is only read, so its MP4 and `result.json` stay usable even if the revision fails or stops halfway. Do not delete it until the revision is done. The film name stays the same.

Only the scenes in `fixes` change. The other scenes keep their number, voice and drawing, and the files that scenes share must stay as they were. The short overlap at a scene change shows the scene before, so it may look different after that scene is fixed. The loudness is evened again over the whole film and the MP4 is compressed again, so other scenes may differ slightly in volume and picture quality. The voice, speed and viewer cannot be changed; order a new video for that.

The result of a revision also has `changed_scenes`: the numbers of the scenes outside `fixes` that changed. It is empty when `result.json` says `made`. When it says `failed`, it lists those scenes, or is `null` if they could not be worked out. If the run stops before the pictures are compared, the list holds only what the text, voice files and images show. To find these, the title, frame check and render steps draw every frame and write out the sound of the original and of the revision and compare them, so a revision takes much longer. A scene that cannot be removed without breaking the rules or changing other scenes is kept, and `differences` says why. To check this, a revision that removes a scene draws the video when it starts, so the start also takes a while. A revision that changes no spoken line does not need the speech engine. If the finished video is not the one the order names, or no longer fits the current rules, nothing is made, and the error names the field.

## Limits

- The narration, the prompts and the messages of the tools are in Japanese. The length limits count Japanese characters.
- The video is 16:9, 1920×1080 at 30 fps, with no background music.
- An AI cannot hear the result. Listen for wrong accents, odd pauses and volume before you publish.
- The checker counts lengths and compares fact numbers. It cannot tell whether a fact in your table is true.
- It has only been tried on macOS. The default typeface comes with macOS, so install Noto Sans JP on other systems.

## License

The skill is under the [MIT License](LICENSE). What it uses has its own terms:

- Remotion is free for individuals and for companies with up to 3 employees. Larger companies need a paid license.
- Each voice has its own terms, and some do not allow commercial use.

[licenses.md](plugins/wakarium/skills/wakarium/references/licenses.md) lists the sources, and says which terms were not checked.

## Develop

`pnpm test` runs the tests. The type check needs `pnpm install` in `plugins/wakarium/template` and is skipped without it. The rules for changes are in [AGENTS.md](AGENTS.md) (Japanese).
