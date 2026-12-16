# Voices

The narrator is set in the machine config (`~/.local/share/narrated-walkthrough/config.json`,
`{ "voice": { "voice": "<name>" } }`), a repo's `.walkthrough/config.json`, or the spec's `voice`,
later ones winning. `theme.mjs show` prints the voice in effect and where it came from. The build
checks every voice (the narrator's and each `[voice NAME]` cue's) against Kokoro's English voices
before rendering; one that doesn't exist stops the build.

## Voices

`af_heart` is the default. `speak.mjs --list` shows all 28 English voices: `af_` and `am_` are
American female and male, `bf_` and `bm_` British. Kokoro has voices for other languages, but the
technical rules, pronunciations and Verbalis here are English, so the build refuses them.
Audition with `speak.mjs "One line." --voice af_heart,am_michael` (files go to
`~/.local/share/narrated-walkthrough/voice-preview` unless `--out` says otherwise); it uses the
machine's narrator and pronunciations, as a build outside any repo would.

## How text becomes speech

Each narration segment goes through, in order:

1. **The lexicon** (`lexicon` in a spec, repo or machine config): whole tokens of display text
   replaced by spoken text. For saying something other than what the slide shows.
2. **Pronunciations** (`pronounce`): words marked with their phonemes, which every later step
   leaves alone.
3. **The technical rules** (`scripts/lib/speakable.mjs`): file names, paths and domains say "dot"
   and "slash" (`src` is "source", short consonant-only parts like `tts` are spelled), flags say
   "dash", `v2.3.1` says "version", `snake_case` and `camelCase` split into words, `px`, `kb` and
   `3x` are written out, Markdown symbols and arrows go. Pronunciations run again on what they
   produce, so `package.json` ends in the built-in "JSON".
4. **Verbalis**: numbers, dates, times, money, units, `#92`.
5. **misaki** turns the text into phonemes: a dictionary by part of speech ("I read it yesterday"
   is "red"; "please read it" is "reed"), capitals it doesn't know spelled letter by letter, and
   espeak-ng's guess for any other unknown word.
6. **Kokoro** speaks the phonemes.

`--check` prints the text after step 4 and lists every word misaki had to guess, with the
phonemes it guessed. The full build records them in `report.json` (`guessed`), and `speak.mjs`
prints both for one line.

## Pronunciations

`pronounce` maps one word (it may contain dots or dashes, like `Node.js`) to misaki's phonemes, in
the machine config (shared by every repo), a repo's `.walkthrough/config.json`, or a spec, later
ones winning, all over the built-in list in `scripts/lib/pronunciations.json`. Matching is exact
and case-sensitive, so `JSON` and `json` are separate entries. Slashes around the phonemes are
optional. A phoneme misaki doesn't know stops the build.

```json
{ "pronounce": { "Zorblax": "zˈɔɹblæks", "kubectl": "kjˈub kəntɹˌOl" } }
```

Getting phonemes right:

- Start from the guess: `speak.mjs "Zorblax ships today."` lists `Zorblax` under `guessed:` with
  its phonemes. Edit those, and listen with the inline form, `speak.mjs "[Zorblax](/zˈɔɹblæks/) ships today."`.
- Write one word where you can: `ʤˈAsən`, not `ʤˈA sˈʌn`. Every separate word gets a stress, and a
  term spelled as stressed parts sounds choppy.
- Check the bare word first. misaki already says most initialisms (API, CLI, GPU, SQL as
  "sequel"), and an entry can make a word worse.
- For one place only, write it inline in the narration: `[Zorblax](/zˈɔɹblæks/)`. The captions
  show the word.

The phonemes are misaki's set (`misaki/EN_PHONES.md` in its repo): IPA, plus capitals for
diphthongs (`A` as in "day", `I` "eye", `O` "go", `W` "how", `Y` "boy"), and `ˈ` and `ˌ` for
primary and secondary stress.

## Speed and delivery

`voice.speed` (spec, repo or machine) sets the pace; 1 is the voice's own. It belongs to the voice
it was set with: a repo that picks another narrator doesn't inherit the machine narrator's speed.
A slide's `speed` multiplies it, and `[dry]` and `[up]` read their words a touch slower or quicker.

## Takes and the cache

Kokoro reads the same text the same way every time. Takes are cached in `out/.tts-cache` by the
text after the steps above (so a changed pronunciation is a new take), the voice, its speed, and
the versions of Kokoro, misaki, Verbalis and the worker. To change a take, change the words.
