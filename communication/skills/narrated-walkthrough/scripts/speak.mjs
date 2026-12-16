#!/usr/bin/env node
// Preview narration: hear one line in one or more voices, and see exactly what Kokoro reads.
//
//   node speak.mjs "Text to read." [--voice af_heart,am_michael] [--speed 1.1] [--out DIR] [--play]
//   node speak.mjs --list
//
// Writes <out>/<voice>.wav (default out: <home>/voice-preview, so nothing lands in the repo you run
// it from), prints the read-as text and the words Kokoro had to guess. The line goes through the
// same steps as a build's narration: the technical rules, the machine's pronunciations (built-in
// ones included) and Verbalis. The default narrator is the machine's (config.json), else af_heart;
// --voice replaces it as a spec's voice would.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { machineNarrator } from './lib/context.mjs';
import { ConfigError, HOME, SETUP } from './lib/paths.mjs';
import { makePronouncer, speakable } from './lib/speakable.mjs';
import { VOICES, kokoroInstalled, mergeVoices, prepare, resolveVoice, synthesize, unknownVoices } from './lib/tts.mjs';

process.on('uncaughtException', (e) => {
  console.error(e instanceof ConfigError || e?.exitCode ? e.message : (e?.stack ?? String(e)));
  process.exit(e?.exitCode ?? 1);
});

const USAGE = 'usage: node speak.mjs "Text." [--voice a,b] [--speed 1] [--out DIR] [--play]\n       node speak.mjs --list';
let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: { voice: { type: 'string' }, speed: { type: 'string' }, out: { type: 'string' }, play: { type: 'boolean' }, list: { type: 'boolean' } },
  });
} catch (e) {
  console.error(`${e.message}\n${USAGE}`);
  process.exit(2);
}
const { values: opt, positionals } = parsed;
if (opt.list) {
  console.log(`Kokoro's English voices (a/b: American/British, f/m: female/male):\n  ${VOICES.join('\n  ')}`);
  process.exit(0);
}
const text = positionals.join(' ');
if (!text) {
  console.error(USAGE);
  process.exit(2);
}
const { voice: base, from, pronounce } = machineNarrator();
const voices = opt.voice ? opt.voice.split(',') : [resolveVoice(base).voice];
const unknown = unknownVoices(voices);
if (unknown.length) {
  console.error(unknown.map(({ voice: v, why }) => `${opt.voice ? '' : `${from}: `}voice "${v}": ${why}; speak.mjs --list shows them`).join('\n'));
  process.exit(1);
}
if (!kokoroInstalled()) {
  console.error(`Kokoro isn't installed. Run: ${SETUP}`);
  process.exit(1);
}
const out = path.resolve(opt.out ?? path.join(HOME, 'voice-preview'));
mkdirSync(out, { recursive: true });
const speed = opt.speed ? Number(opt.speed) : undefined;

const input = speakable(text, makePronouncer(pronounce));
const [{ spoken, guessed }] = prepare([input]);
console.log(`reads as: ${spoken}`);
if (guessed.length) console.log(`guessed:  ${guessed.map(([w, ps]) => `${w} /${ps}/`).join(', ')}`);
console.log('');
for (const v of voices) {
  // Same rule as the build: the machine config's speed belongs to its own voice.
  const cfg = mergeVoices([[base], [{ voice: v, ...(speed ? { speed } : {}) }]]).voice;
  const [job] = synthesize([{ text: input }], cfg, path.join(out, '.cache'));
  const file = path.join(out, `${v}.wav`);
  copyFileSync(job.audio, file);
  console.log(`${file}  ${job.seconds.toFixed(1)}s`);
  if (opt.play) execFileSync('afplay', [file]);
}
