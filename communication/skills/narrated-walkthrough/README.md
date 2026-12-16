# Narrated walkthrough

Agents load [SKILL.md](SKILL.md); this file is for people.

## Requirements

Node 18.3 or newer, ffmpeg, espeak-ng (`brew install espeak-ng`, or your package manager's), and
Python 3.10 to 3.12 (Kokoro doesn't install on 3.13 yet); `scripts/setup.sh` installs the rest:
Playwright, Kokoro and Verbalis under `~/.local/share/narrated-walkthrough`, with their own caches
holding the downloads (Kokoro's model and voices, about 350 MB, in `~/.cache/huggingface`;
Chromium in Playwright's browser cache, `~/Library/Caches/ms-playwright` on macOS). Tested on
macOS with Apple Silicon. If Kokoro can't be set up, `setup.sh` says what failed; builds need it,
so fix that and run it again.

`node --test tests/*.test.mjs` runs the tests: narration, the technical reading rules, themes, and check builds against
a fixture theme (those need Playwright from `setup.sh`, and skip without it). The example tour,
`examples/tour/spec.mjs`, doubles as a smoke test:
`node scripts/build.mjs examples/tour/spec.mjs --check --out "$(mktemp -d)/tour"`.

## Credits

- The skill grew out of the video step of `ux-auto-improve` in Dennison Bertram's
  [developer-skill-pack](https://github.com/dennisonbertram/developer-skill-pack) (MIT).
  `scripts/annotate.mjs` comes from there; its notice is at the top of the file.
- Narration runs on [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0) and its
  phonemizer [misaki](https://github.com/hexgrad/misaki) (Apache-2.0), with numbers and dates
  written out by [Verbalis](https://github.com/software-mansion-labs/Verbalis) (MIT), all installed by
  `scripts/setup.sh`. misaki falls back to [espeak-ng](https://github.com/espeak-ng/espeak-ng)
  (GPL-3.0), installed separately and run as a library, for words in none of its dictionaries.
- The endless theme uses DM Sans and DM Mono, under the SIL Open Font License (licence files in
  `themes/endless/fonts/`).

## Licence

MIT (see LICENSE in the plugin folder, next to `skills/`), except as noted above and the endless
theme's artwork, which has its own terms in `themes/endless/art/README.md`.
