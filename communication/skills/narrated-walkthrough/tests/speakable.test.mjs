// node --test tests/*.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILTIN_PRONUNCIATIONS, makePronouncer, speakable, unmark } from '../scripts/lib/speakable.mjs';

const pronounce = makePronouncer(BUILTIN_PRONUNCIATIONS);
const say = (t) => unmark(speakable(t, pronounce));

test('file names, paths and domains say dot and slash', () => {
  assert.equal(say('Open package.json now.'), 'Open package dot json now.');
  assert.equal(say('Set it in src/lib/tts.mjs, then.'), 'Set it in source slash lib slash TTS dot MJS, then.');
  assert.equal(say('Run ./scripts/setup.sh from ~/code.'), 'Run scripts slash setup dot SH from home slash code.');
  assert.equal(say('See docs.acme.dev today.'), 'See docs dot acme dot dev today.');
});

test('flags, versions, units, identifiers and Markdown', () => {
  assert.equal(say('Pass --dry-run or -v.'), 'Pass dash dash dry run or dash v.');
  assert.equal(say('v2.3.1 and version v2.0'), 'version 2.3.1 and version 2.0');
  assert.equal(say('3x faster at 16px and 64kb'), '3 times faster at 16 pixels and 64 kilobytes');
  assert.equal(say('parse_say calls makeLexicon on TTS_CACHE_DIR'), 'parse say calls make Lexicon on TTS CACHE DIR');
  assert.equal(say('Set cache:warm'), 'Set cache warm');
  assert.equal(say('Use `useState` and **bold** -> done'), 'Use use State and bold to done');
});

test('leaves alone what reads fine: numbers, times, abbreviations, product names, URLs', () => {
  for (const t of ['Version 2.3.1 took 1.4s at 9:30.', 'The U.S. team, e.g. Ana, and/or 3/4 of us.', 'On macOS and iPhone.', 'See https://github.com/a/b.c today.', 'PR #92 landed.']) {
    assert.equal(say(t), t, t);
  }
});

test('pronunciations win over the rules, and reach words the rules produce', () => {
  assert.equal(speakable('Node.js reads package.json.', pronounce), '[Node.js](/nˈOd ʤˌAˈɛs/) reads package dot [json](/ʤˈAsən/).');
  assert.equal(speakable('The README.md file', pronounce), 'The [README](/ɹˈidmˌi/) dot MD file');
  assert.equal(speakable('Kokoro’s voice, not Kokoros', pronounce), '[Kokoro](/kˈOkəɹO/)’s voice, not Kokoros');
  assert.equal(speakable('Ask [Kokoro](/kəkˈɔɹO/) itself', pronounce), 'Ask [Kokoro](/kəkˈɔɹO/) itself', 'markup in the narration stays as written');
});

test('built-in pronunciations are single words of misaki phonemes', () => {
  // US_VOCAB from misaki/en.py, plus the space between words.
  const vocab = new Set([...'AIOWYbdfhijklmnpstuvwzæðŋɑɔəɛɜɡɪɹɾʃʊʌʒʔʤʧˈˌθᵊᵻ ']);
  for (const [word, ps] of Object.entries(BUILTIN_PRONUNCIATIONS)) {
    assert.match(word, /^\S+$/, word);
    assert.deepEqual([...ps].filter((c) => !vocab.has(c)), [], word);
  }
});
