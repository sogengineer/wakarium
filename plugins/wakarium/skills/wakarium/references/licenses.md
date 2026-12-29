# Licenses of the things this skill uses

Checked against the primary sources on 2026-12-29. Terms change, so open the link before publishing a video for work. This is a summary, not legal advice.

| Thing | What the source says | What to do | Source |
|---|---|---|---|
| Remotion | Free for an individual, a for-profit organization with up to 3 employees, a non-profit, and for evaluation. Anyone else needs a paid Company License. Copying or modifying Remotion's code to sell or relicense a derivative is not allowed | Ask who the video is made for. If it is a company with 4 or more people, tell the user to get the license first. Contractors on the same project count toward the headcount | [LICENSE.md](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md), [license FAQ](https://www.remotion.dev/docs/license/faq) |
| AivisSpeech Engine | LGPL-3.0. No credit is required for the software itself, for commercial use too. The voice model's own license applies separately | Nothing for the audio itself. Check the voice | [README](https://github.com/Aivis-Project/AivisSpeech-Engine/blob/master/README.md) |
| AivisHub voices | **Each voice has its own license.** ACML 1.0 allows commercial use, with optional credit. It bans, among others, passing the audio off as the real speaker or as official content, attacking people or products, false information, deceptive marketing, and political or religious campaigning. ACML-NC 1.0 is non-commercial only | Read `manifest.license` from the running engine (`GET /aivm_models`) or the voice's page on AivisHub, and write the voice name and license in the hand-over | [ACML 1.0](https://github.com/Aivis-Project/ACML/blob/master/ACML-1.0.md), [ACML-NC 1.0](https://github.com/Aivis-Project/ACML/blob/master/ACML-NC-1.0.md), [AivisHub](https://hub.aivis-project.com/) |
| Other engines with the same HTTP API (VOICEVOX and others) | Not checked here. Terms differ per engine and per character | Read the engine's and the character's terms | (not checked) |
| macOS system voices (`say`) | Personal, non-commercial use only | Do not use them for a video made for work | [macOS Tahoe 26 license, 2.F](https://www.apple.com/legal/sla/docs/macOSTahoe.pdf) |
| Hiragino Sans, bundled with macOS | You may use the fonts to display and print content while running macOS. Embedding a font in content depends on the restrictions of that font. **Whether pictures of the letters in a video count is not stated, and it was not confirmed** | If this matters, use Noto Sans JP instead (below) | [macOS Tahoe 26 license, 2.E](https://www.apple.com/legal/sla/docs/macOSTahoe.pdf) |
| Noto Sans JP | SIL Open Font License 1.1. The license does not extend to documents made with the font | Install it, and put it first in `FONT` in `src/parts/theme.ts` | [OFL.txt](https://github.com/google/fonts/blob/main/ofl/notosansjp/OFL.txt) |

This repository contains no voice, font, audio or Remotion code. `npm install` downloads Remotion under its own license.
