// Narration text: delivery cues, pronunciations and the lint for things the voice reads badly.
// Pure functions, so they can be tested without a build (tests/narration.test.mjs).
//
// Cues inside a say string:
//   [beat]          a short pause (0.55 s), e.g. before a punchline
//   [pause 1.2]     a pause of n seconds
//   [dry] [up]      read what follows a touch slower (deadpan) or quicker (pleased), until [plain]
//                   or another voice cue
//   [voice NAME]    read what follows in another voice, e.g. to play a sample of it; ends the same way
//   [play FILE]     play an audio file (relative to the spec), e.g. a recording to compare
//   [plain]         back to the narrator, after 0.3 s so the aside lands
// A word can carry its own pronunciation, [word](/phonemes/), in misaki's phonemes; captions show
// the word. Anything else in brackets is not a cue: it stays in the text, and the lint flags it.
// Cues never appear in captions or narration.md's display text.
import { unmark } from './speakable.mjs';

/** Kokoro can't change its delivery, so a style is a change of pace. */
export const STYLES = { dry: 0.92, up: 1.06 };
export const BEAT = 0.55;
export const ASIDE_GAP = 0.3;
const CUE = new RegExp(`\\[(?:(?<beat>beat)|pause\\s+(?<pause>\\d+(?:\\.\\d+)?)|voice\\s+(?<voice>[\\w-]+)|play\\s+(?<play>[^\\]\\s]+)|(?<plain>plain)|(?<style>${Object.keys(STYLES).join('|')}))\\](?!\\()`, 'gi');

/**
 * Whole-token replacement of display text with spoken text, in one pass: longer entries win where
 * they overlap, and a replacement is never itself replaced again.
 */
export function makeLexicon(entries = {}) {
  const list = Object.entries(entries).sort((a, b) => b[0].length - a[0].length);
  if (!list.length) return (text) => text;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const spoken = new Map(list);
  const re = new RegExp(`(?<![\\w-])(?:${list.map(([from]) => esc(from)).join('|')})(?![\\w-])`, 'g');
  return (text) => text.replace(re, (m) => spoken.get(m));
}

/**
 * Split one narration step into segments of one voice each.
 * Returns { display, segments: [{ text, input, style, voice, speed, clip, pauseAfter }] }: style is
 * 'dry' or 'up' and speed its pace, voice a [voice NAME] cue's name, clip a [play FILE] cue's file,
 * and input the text the voice reads: after the lexicon, then speak (speakable.mjs).
 */
export function parseSay(text, { lexicon = (t) => t, speak = (t) => t } = {}) {
  const segments = [];
  let current = { style: null, voice: null };
  let last = 0;
  const push = (chunk, pause) => {
    const t = chunk.replace(/\s+/g, ' ').trim();
    if (t) segments.push({ text: t, ...current, pauseAfter: pause });
    else if (pause) {
      if (segments.length) segments.at(-1).pauseAfter += pause;
      else segments.push({ text: '', ...current, pauseAfter: pause });
    }
  };
  for (const m of text.matchAll(CUE)) {
    const g = m.groups;
    const chunk = text.slice(last, m.index);
    last = m.index + m[0].length;
    if (g.beat) push(chunk, BEAT);
    else if (g.pause) push(chunk, Number(g.pause));
    else if (g.play) {
      push(chunk, 0);
      segments.push({ text: '', style: null, voice: null, clip: g.play, pauseAfter: 0 });
    } else {
      const next = g.plain ? { style: null, voice: null } : g.voice ? { style: null, voice: g.voice } : { style: g.style.toLowerCase(), voice: null };
      const leaving = (current.style || current.voice) && (next.style !== current.style || next.voice !== current.voice);
      push(chunk, leaving ? ASIDE_GAP : 0);
      current = next;
    }
  }
  push(text.slice(last), 0);
  for (const seg of segments) {
    seg.input = seg.text ? speak(lexicon(seg.text)) : '';
    seg.speed = seg.style ? STYLES[seg.style] : undefined;
  }
  const display = unmark(text.replace(CUE, ' ')).replace(/\s+([,.!?;:])/g, '$1').replace(/\s+/g, ' ').trim();
  return { display, segments };
}

// Things the voice would read badly, found in what it reads: the text after the lexicon,
// speakable.mjs (file names, paths, flags, identifiers, units) and Verbalis (numbers, #92, 200ms).
const CODEY = [
  [/[<>{}[\]()|=^\\#@$%&*_~`]/g, 'symbol the voice drops or reads oddly'],
  [/\b\w*\d[a-z]+\w*\b|\b[a-z]+\d\w*\b/gi, 'mix of letters and digits'],
];
// Mixes that read fine: ordinals (3rd), decades (1990s), versions spelled out by Verbalis, and
// names like MP4, S3, H264 or x86, where each part is said as written.
const FINE = /^(?:\d+(?:st|nd|rd|th|s)|[A-Z]+\d+|\d+[A-Z]|[a-z]\d+)$/;

/** [{ token, what }] for each thing in the text Kokoro reads (markup allowed) that it would read badly. */
export function lintSpoken(text) {
  const plain = unmark(text);
  const found = [];
  for (const [re, what] of CODEY) {
    for (const m of plain.matchAll(re)) {
      if (what.startsWith('mix') && FINE.test(m[0])) continue;
      found.push({ token: m[0], what });
    }
  }
  return found;
}

