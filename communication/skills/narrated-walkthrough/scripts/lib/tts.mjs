// Text to speech with Kokoro-82M, run locally by kokoro_worker.py. Jobs [{ text, out, meta, cfg }]
// become audio files, with [{ seconds, spoken, guessed }]: spoken is the text as Kokoro reads it,
// guessed the words no dictionary knew. Results are cached by a hash of everything that affects the
// audio, so rebuilding after a one-slide edit only re-synthesises that slide.
//
// Voice config (spec.voice, repo or machine config), with defaults: { voice: 'af_heart', speed: 1.0 }
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { SETUP, SKILL, VENV } from './paths.mjs';

const PY = path.join(VENV, 'bin/python');
const WORKER = path.join(SKILL, 'scripts/kokoro_worker.py');

export const BUILTIN_VOICE = { voice: 'af_heart', speed: 1.0 };
/** Kokoro's English voices: a/b is American/British, f/m female/male. */
export const VOICES = [
  'af_heart', 'af_alloy', 'af_aoede', 'af_bella', 'af_jessica', 'af_kore', 'af_nicole', 'af_nova', 'af_river', 'af_sarah', 'af_sky',
  'am_adam', 'am_echo', 'am_eric', 'am_fenrir', 'am_liam', 'am_michael', 'am_onyx', 'am_puck', 'am_santa',
  'bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily', 'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis',
];

/**
 * Merge voice settings, lowest layer first: [[settings, where], ...]. The narrator is one thing:
 * a layer that picks a different voice drops the speed of the layers below it (a repo that picks
 * another narrator doesn't inherit the machine narrator's pace). Returns { voice, from }: the
 * merged settings and where the voice itself was chosen.
 */
export function mergeVoices(layers) {
  let voice = {};
  let from = 'built-in default';
  for (const [layer, where] of layers) {
    if (!layer) continue;
    if (layer.voice !== undefined && layer.voice !== voice.voice) {
      voice = { ...voice };
      delete voice.speed;
      from = where;
    }
    voice = { ...voice, ...layer };
  }
  return { voice, from };
}

export const kokoroInstalled = () => existsSync(PY);

function callKokoro(request, { quiet = false } = {}) {
  if (!kokoroInstalled()) throw Object.assign(new Error(`Kokoro isn't installed. Run: ${SETUP}`), { exitCode: 1 });
  const r = spawnSync(PY, ['-I', WORKER], {
    input: JSON.stringify(request),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', quiet ? 'pipe' : 'inherit'],
    maxBuffer: 64 << 20,
    env: { ...process.env, TQDM_DISABLE: '1', HF_HUB_DISABLE_PROGRESS_BARS: '1' },
  });
  if (r.status !== 0) throw new Error(`kokoro worker failed (exit ${r.status})${r.stderr ? `\n${r.stderr.trim()}` : ''}`);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

// The installed versions of what shapes a take, and the worker that reads the text, so an upgrade
// doesn't mix takes from two models (or two readings of the same text) in one video.
let versionsCache;
function versions() {
  if (versionsCache !== undefined) return versionsCache;
  versionsCache = { worker: createHash('sha256').update(readFileSync(WORKER)).digest('hex').slice(0, 12) };
  try {
    const lib = path.join(VENV, 'lib');
    for (const py of readdirSync(lib)) {
      for (const d of readdirSync(path.join(lib, py, 'site-packages'))) {
        const m = /^(kokoro|misaki|verbalis)-(.+)\.dist-info$/.exec(d);
        if (m) versionsCache[m[1]] = m[2];
      }
    }
  } catch {}
  return versionsCache;
}

/**
 * Which of these configured voices can't be used: [{ voice, why }]. A voice is one of Kokoro's
 * English voices (VOICES).
 */
export function unknownVoices(voices) {
  const out = [];
  for (const v of new Set(voices)) {
    if (typeof v !== 'string') out.push({ voice: JSON.stringify(v), why: 'a voice is a name, like "af_heart"' });
    else if (VOICES.includes(v)) continue;
    else if (/^[ab][fm]_/.test(v)) out.push({ voice: v, why: "isn't one of Kokoro's English voices" });
    else if (/^[a-z][fm]_/.test(v)) out.push({ voice: v, why: 'is a Kokoro voice for another language; narration is English only' });
    // Not shaped like a Kokoro voice at all: most likely a voice from before the move to Kokoro.
    else out.push({ voice: v, why: "isn't one of Kokoro's English voices (Reverb's presets and recorded voices were retired with the move to Kokoro)" });
  }
  return out;
}

/** Resolve a voice config: built-in defaults, then the config given (machine < repo < spec, merged by the caller). */
export function resolveVoice(voice = {}) {
  const cfg = { ...BUILTIN_VOICE, ...voice };
  return { ...cfg, voiceName: cfg.voice };
}

export function probeSeconds(file) {
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim());
}

/**
 * Synthesise jobs [{ text, voice?, speed? }] into cacheDir. text is speakable (speakable.mjs), with
 * pronunciations as markup, so a changed pronunciation changes the take's cache key. job.voice
 * names a different voice (a [voice NAME] cue); job.speed multiplies the voice's speed (0.95 = 5%
 * slower). Mutates each job, adding { audio, seconds, spoken, guessed, cached }.
 */
export function synthesize(jobs, voiceSpec, cacheDir) {
  mkdirSync(cacheDir, { recursive: true });
  const todo = []; // [{ job, text, out, meta, cfg }]
  for (const job of jobs) {
    const base = resolveVoice(job.voice ? mergeVoices([[voiceSpec], [{ voice: job.voice }]]).voice : voiceSpec);
    const cfg = { voice: base.voice, speed: Number(((base.speed ?? 1) * (job.speed ?? 1)).toFixed(3)) };
    const key = createHash('sha256').update(JSON.stringify({ cfg, versions: versions(), text: job.text })).digest('hex').slice(0, 20);
    job.audio = path.join(cacheDir, `${key}.wav`);
    const meta = `${job.audio}.json`;
    if (existsSync(job.audio) && existsSync(meta)) {
      Object.assign(job, JSON.parse(readFileSync(meta, 'utf8')), { cached: true });
    } else {
      todo.push({ job, text: job.text, out: job.audio, meta, cfg });
    }
  }
  if (todo.length) {
    const { results } = callKokoro({ op: 'synth', jobs: todo.map(({ text, out, meta, cfg }) => ({ text, out, meta, voice: cfg.voice, speed: cfg.speed })) });
    results.forEach((result, i) => Object.assign(todo[i].job, result, { cached: false }));
  }
  return jobs;
}

/** Each speakable text as Kokoro will read it: [{ spoken, guessed: [[word, phonemes]] }]. */
export const prepare = (texts) => callKokoro({ op: 'prepare', texts }, { quiet: true }).texts;
