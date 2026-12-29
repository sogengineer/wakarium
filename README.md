# explainer-video

Japanese: [README.ja.md](README.ja.md)

A skill for Claude Code. It makes a narrated explainer video in Japanese, for people who know nothing about the topic. It settles the story before it draws anything, so wrong claims and confusing scripts are caught while they are still cheap to fix.

## It checks the story first, then draws

```mermaid
flowchart LR
    Q["Ask<br/>who, what, why,<br/>how long"] --> F["Fact table<br/>the video may say<br/>only this"]
    F --> D["Scene plan<br/>title, overview,<br/>example, recap"]
    D --> C{"Script counts<br/>lengths, order,<br/>fact numbers"}
    C -- "findings" --> D
    C -- "none" --> V{"First-time viewer<br/>title only,<br/>then the script"}
    V -- "could not<br/>answer" --> D
    V -- "answered" --> S["Voice<br/>you choose by ear"]
    S --> B["Draw, and look at<br/>every scene"]
    B --> M["MP4 and<br/>thumbnail"]
    classDef check fill:#fff8c5,stroke:#9a6700,color:#3b2300
    classDef step fill:#ddf4ff,stroke:#0969da,color:#0a3069
    classDef out fill:#dafbe1,stroke:#1a7f37,color:#0f5323
    class C,V check
    class Q,F,D,S,B step
    class M out
```

## Every film opens in the same order

| Order | Part | Job |
|---|---|---|
| 1 | Title card | Says what the video is about, in words a newcomer understands, and makes them want to watch. Also the thumbnail |
| 2 | What this is about | Who it is for, and what they will know at the end |
| 3 | Overview | What the topic is, what it is for, and a map of the whole |
| 4 | Example | One example followed across the map: the trouble first, then the answer |
| 5 | Recap | Back to the map, and the answers again |

## Install

You need Node.js 22.18 or later and `ffmpeg`. For the voice, you need a speech engine with the VOICEVOX-style HTTP API, such as [AivisSpeech](https://aivis-project.com/).

```sh
git clone <this repository> explainer-video
claude plugin marketplace add ./explainer-video
claude plugin install explainer-video@explainer-video
```

## Use it

Ask Claude Code:

> Make a two-minute explainer video about how our library's book reservations work, for people who have never used one.

It asks what is missing, shows you the script, lets you pick a voice by ear, and hands you `out/<name>.mp4` and `out/<name>.jpg`.

To see the bundled 10-second sample (silent, a made-up library):

```sh
T=explainer-video/plugins/explainer-video/tools
node $T/new-project.mjs my-video && cd my-video && npm install
node ../$T/voice.mjs make --silent --design src/films/sample/design.json --out public/voice/sample
node scripts/render.mjs sample
```

## Limits

- The narration, the prompts and the tools' messages are Japanese. The length limits count Japanese characters.
- About 50 to 220 seconds per film. 16:9 only, 1920×1080 at 30 fps, no background music.
- An AI cannot hear the result. You need to listen for accents, pauses and volume.
- The checks count and compare. They do not know whether a fact in your table is true.
- Only tried on macOS. The default typeface comes with macOS. On other systems, install Noto Sans JP.

## Licenses of what it uses

Remotion is free for individuals and for companies with up to 3 employees. Larger companies need a paid license. Each voice has its own terms, and some are non-commercial. See [licenses.md](plugins/explainer-video/skills/explainer-video/references/licenses.md) for the sources and what was not confirmed.

## Develop

`npm test` runs every check: the plan checker against broken plans, the voice tool against a fake engine, links, names and types. The type check needs `npm install` in `plugins/explainer-video/template`, and is skipped without it.
