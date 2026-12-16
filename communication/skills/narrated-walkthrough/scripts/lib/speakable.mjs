// Technical text → words Kokoro can say. Runs on each narration segment after spec.lexicon, before
// Verbalis (numbers, dates, money, #92) and misaki (pronunciation). Pure, so it's unit-tested
// (tests/speakable.test.mjs).
//
// Pronunciations become misaki's inline markup, [word](/phonemes/), which Kokoro reads exactly and
// everything after this step leaves alone. Then the rules: file names, paths and domains say "dot"
// and "slash"; flags say "dash"; v2.3.1 says "version"; snake_case and camelCase come apart; units
// like 16px are written out; Markdown symbols go.
import { readFileSync } from 'node:fs';

/** The skill's built-in pronunciations: developer terms misaki gets wrong (see pronunciations.json). */
export const BUILTIN_PRONUNCIATIONS = JSON.parse(readFileSync(new URL('./pronunciations.json', import.meta.url), 'utf8'));

// misaki's inline pronunciation, [word](/phonemes/); also how a narration line forces one.
export const MARKUP = /\[([^\]\n]+)\]\(\/([^)\n]*)\/\)/g;
const WEB = /\bhttps?:\/\/[^\s)]+/g;

/** Text with markup replaced by its word: what captions and the lint see. */
export const unmark = (text) => text.replace(MARKUP, '$1');

// Apply fn only to the parts of text outside markup and URLs, so a rule never rewrites them.
function outside(text, fn) {
  const keep = new RegExp(`${MARKUP.source}|${WEB.source}`, 'g');
  let out = '';
  let last = 0;
  for (const m of text.matchAll(keep)) {
    out += fn(text.slice(last, m.index)) + m[0];
    last = m.index + m[0].length;
  }
  return out + fn(text.slice(last));
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A function that marks up every whole-token occurrence of a pronounced word, longest first. */
export function makePronouncer(entries = {}) {
  const list = Object.keys(entries).sort((a, b) => b.length - a.length);
  if (!list.length) return (text) => text;
  // A token ends where the next character can't continue it: "Node.js." ends at the full stop.
  const re = new RegExp(`(?<![\\w.@/-])(?:${list.map(esc).join('|')})(?![\\w-]|\\.\\w)`, 'g');
  return (text) => outside(text, (t) => t.replace(re, (w) => `[${w}](/${entries[w]}/)`));
}

// Path, file name and domain parts: some are said as another word, and a short part with no vowel
// is a set of letters ("tts"), which misaki spells when it's in capitals.
const PART_WORDS = { src: 'source', cfg: 'config', pkg: 'package', cmd: 'command', ctx: 'context', tmp: 'temp', msg: 'message', txt: 'text', yml: 'yaml', io: 'I O', ai: 'A I', gz: 'G Z' };
const EXT_WORDS = new Set(['json', 'yaml', 'toml', 'lock', 'log', 'wav', 'zip', 'env', 'com', 'org', 'net', 'dev', 'app', 'edu', 'gov']);
function sayPart(part, { ext = false } = {}) {
  const lower = part.toLowerCase();
  if (PART_WORDS[lower]) return PART_WORDS[lower];
  if (ext) return EXT_WORDS.has(lower) ? lower : part.toUpperCase();
  return part
    .split(/[_-]+/)
    .filter(Boolean)
    .map((w) => (/^[a-z]{1,5}$/.test(w) && !/[aeiouy]/.test(w) ? w.toUpperCase() : w))
    .join(' ');
}

const UNITS = { px: 'pixels', kb: 'kilobytes', mb: 'megabytes', gb: 'gigabytes', tb: 'terabytes', kib: 'kibibytes', mib: 'mebibytes', gib: 'gibibytes', fps: 'frames per second', x: 'times' };
// Product names that look like camelCase but are words.
const CAMEL_WORDS = /^(?:[a-z]+OS|i(?:Phone|Pad|Mac|Cloud|Pod|OS)|eBay|npm\w*)$/;

const RULES = [
  // Markdown that would be read aloud, or not at all.
  [/`+|\*+|~(?!\/)/g, ''],
  [/\s*(?:→|->|=>)\s*/g, ' to '],
  // Flags: --dry-run → "dash dash dry run", -v → "dash v".
  [/(^|[\s(])(--?)([a-zA-Z][\w-]*)/g, (_, pre, dashes, name) => `${pre}${dashes === '--' ? 'dash dash' : 'dash'} ${name.replace(/[-_]+/g, ' ')}`],
  // Versions: v2.3.1 → "version 2.3.1" (Verbalis says the numbers), unless "version" was just said.
  [/(\bversion\s+)?\bv(\d+(?:\.\d+)+)\b/gi, (_, said, num) => `${said ?? 'version '}${num}`],
  // Units Verbalis leaves alone: 16px, 64kb, 3x.
  [/\b(\d+(?:\.\d+)?)\s?(px|kb|mb|gb|tb|kib|mib|gib|fps|x)\b/gi, (_, n, unit) => `${n} ${UNITS[unit.toLowerCase()]}`],
  // Paths, file names and domains: src/lib/tts.mjs → "source slash lib slash T T S dot M J S".
  // A dot counts only before a letter, so 2.3.1 and 1.4s are left to Verbalis, and parts must be
  // longer than a letter, so e.g. and U.S. stay as they are.
  [
    /(?:~|\.{1,2})?(?:\/?[\w@-]+(?:\.[A-Za-z][\w-]*)*)(?:\/[\w@-]+(?:\.[A-Za-z][\w-]*)*)*\/?/g,
    (token) => {
      const parts = token.split('/');
      const hasPath = parts.length > 1 && parts.some(Boolean);
      const hasDot = /\w\.[A-Za-z]/.test(token) && !/^(?:\w\.)+\w?$/.test(token);
      if (!hasPath && !hasDot) return token;
      if (/^\d+\/\d+$/.test(token) || /^(?:and|either)\/or$/i.test(token)) return token; // 3/4, and/or
      return parts
        .map((p, i) => {
          if (p === '~') return 'home';
          if (p === '') return i === 0 ? 'slash' : '';
          if (p === '.') return ''; // ./scripts is said "scripts"
          if (p === '..') return 'up';
          const bits = p.split('.');
          return bits.map((b, k) => sayPart(b, { ext: k > 0 && k === bits.length - 1 })).join(' dot ');
        })
        .filter(Boolean)
        .join(' slash ')
        .replace(/^slash slash /, 'slash ');
    },
  ],
  // snake_case and SCREAMING_SNAKE: words with spaces.
  [/\b[A-Za-z0-9]+(?:_[A-Za-z0-9]+)+\b/g, (t) => t.split('_').filter(Boolean).map((w) => sayPart(w)).join(' ')],
  // lower camelCase, which misaki runs together ("parseSay"); it splits PascalCase itself.
  [/\b[a-z][a-z0-9]*(?:[A-Z][a-z0-9]+)+\b/g, (t) => (CAMEL_WORDS.test(t) ? t : t.replace(/([a-z0-9])([A-Z])/g, '$1 $2'))],
  // cache:warm → "cache warm" (times like 9:30 have digits, so they stay).
  [/\b([A-Za-z][\w-]*):([A-Za-z][\w-]*)\b/g, '$1 $2'],
];

/**
 * Make one narration segment sayable: pronunciations first (so "Node.js" isn't a file name), the
 * rules, then pronunciations again for words the rules produced ("package dot json").
 */
export function speakable(text, pronounce = (t) => t) {
  let t = pronounce(text);
  for (const [re, to] of RULES) t = outside(t, (s) => s.replace(re, to));
  return pronounce(t).replace(/[ \t]+/g, ' ').trim();
}
