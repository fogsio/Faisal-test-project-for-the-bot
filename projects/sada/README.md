# صدى — Sada

صدى (Sada, "echo") is a small Arabic-first musical grid toy. It is one HTML file with no build step and no dependencies. It works offline, including when you open it from `file://`.

## How to play

- Open `projects/sada/index.html` in a phone or desktop browser, or use the live page at <https://fogsio.github.io/Faisal-test-project-for-the-bot/projects/sada/>.
- Tap a cell to light it. Tap it again to turn it off. Press and drag to paint many cells.
- Press **تشغيل / Play**. A playhead moves from left to right, and each lit cell under it plays a note.
- Pick a sound: **صندوق** (music box), **دفء** (warm pluck), **زجاج** (glass bell) or **نبض** (low bass pulse).
- Change the tempo and the pattern length (8 or 12 steps). **عشوائي** fills a random pattern. **مسح** clears the grid.
- Rows are notes of a C major pentatonic scale: C4 at the bottom up to E5 at the top. Columns are named with Arabic letters (أ to ل).

## How it works

- Sound comes from the Web Audio API: oscillators, filters, gain envelopes and a compressor. There are no audio files.
- A look-ahead scheduler places each step on the audio clock. The playhead uses the same clock, so sound and light stay together.
- The last pattern, sound, tempo and length are saved in `localStorage` under the key `sada:v1`.
- Everything is inline: no network requests, external fonts, libraries or images.
