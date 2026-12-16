// node --test tests/*.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STYLES, lintSpoken, makeLexicon, parseSay } from '../scripts/lib/narration.mjs';

const shape = (segments) => segments.map(({ text, style, voice, pauseAfter }) => ({ text, style, voice, pauseAfter }));

test('plain text is one segment in the narrator voice', () => {
  const { display, segments } = parseSay('One line.');
  assert.equal(display, 'One line.');
  assert.deepEqual(shape(segments), [{ text: 'One line.', style: null, voice: null, pauseAfter: 0 }]);
});

test('[beat] and [pause n] add pauses after the text before them', () => {
  const { segments } = parseSay('Setup. [beat] Punchline. [pause 1.2] After.');
  assert.deepEqual(segments.map((g) => [g.text, g.pauseAfter]), [['Setup.', 0.55], ['Punchline.', 1.2], ['After.', 0]]);
});

test('[dry] switches style until [plain], which adds a short gap', () => {
  const { display, segments } = parseSay('Thanks for watching. [beat] [dry] Hold your applause. [plain] Bye.');
  assert.equal(display, 'Thanks for watching. Hold your applause. Bye.');
  assert.deepEqual(shape(segments), [
    { text: 'Thanks for watching.', style: null, voice: null, pauseAfter: 0.55 },
    { text: 'Hold your applause.', style: 'dry', voice: null, pauseAfter: 0.3 },
    { text: 'Bye.', style: null, voice: null, pauseAfter: 0 },
  ]);
});

test('[voice NAME] keeps the name exactly and ends at [plain]', () => {
  const { segments } = parseSay('It sounds like this. [voice en_Female_1] A sample. [plain] Back.');
  assert.deepEqual(shape(segments), [
    { text: 'It sounds like this.', style: null, voice: null, pauseAfter: 0 },
    { text: 'A sample.', style: null, voice: 'en_Female_1', pauseAfter: 0.3 },
    { text: 'Back.', style: null, voice: null, pauseAfter: 0 },
  ]);
});

test('a voice cue straight after a style ends the style', () => {
  const { segments } = parseSay('[dry] Deadpan. [voice other] Sample.');
  assert.deepEqual(segments.map((g) => [g.style, g.voice, g.pauseAfter]), [['dry', null, 0.3], [null, 'other', 0]]);
});

test('brackets that are not cues stay in the text, and the lint flags them', () => {
  const { display, segments } = parseSay('Read [sic] it, and array[i], and [dyr] this.');
  assert.equal(display, 'Read [sic] it, and array[i], and [dyr] this.');
  assert.equal(segments.length, 1);
  assert.ok(lintSpoken(segments[0].input).some((f) => f.what.startsWith('symbol')));
});

test('a word can carry its pronunciation: the voice gets the markup, captions the word', () => {
  const { display, segments } = parseSay('Ask [Kokoro](/kˈOkəɹO/) to [dry](/dɹˈI/) it. [dry] Deadpan.');
  assert.equal(display, 'Ask Kokoro to dry it. Deadpan.');
  assert.equal(segments[0].input, 'Ask [Kokoro](/kˈOkəɹO/) to [dry](/dɹˈI/) it.', 'a word that names a cue is still a word');
  assert.deepEqual(lintSpoken(segments[0].input), [], 'markup is not a symbol to flag');
});

test("[play FILE] plays a recording between the narrator's words", () => {
  const { display, segments } = parseSay('Before: [play before/1.wav] [beat] After.');
  assert.equal(display, 'Before: After.');
  assert.deepEqual(segments.map((g) => [g.text, g.clip ?? null, g.pauseAfter]), [['Before:', null, 0], ['', 'before/1.wav', 0.55], ['After.', null, 0]]);
  assert.equal(segments[1].input, '', 'a clip is not read');
});

test('malformed pauses are not cues', () => {
  for (const bad of ['[pause]', '[pause .]', '[pause 1.2.3]', '[paused]']) {
    const { segments } = parseSay(`A ${bad} B`);
    assert.equal(segments.length, 1, bad);
    assert.ok(!segments.some((g) => Number.isNaN(g.pauseAfter)), bad);
  }
});

test("the lexicon replaces whole tokens only, longest first, before the voice's own rules", () => {
  const lex = makeLexicon({ 'spec.mjs': 'spec dot M J S', TTS: 'T T S', 'TTS-2': 'T T S two' });
  assert.equal(lex('Edit spec.mjs, not myspec.mjs. TTS and TTS-2.'), 'Edit spec dot M J S, not myspec.mjs. T T S and T T S two.');
  const { segments } = parseSay('Open spec.mjs.', { lexicon: lex, speak: (t) => `<${t}>` });
  assert.equal(segments[0].input, '<Open spec dot M J S.>');
  assert.equal(segments[0].text, 'Open spec.mjs.');
});

test('[dry] and [up] change the pace of what they cover', () => {
  const { segments } = parseSay('Plain. [dry] One. [up] Two. [plain] Three.');
  assert.deepEqual(segments.map((g) => g.speed), [undefined, STYLES.dry, STYLES.up, undefined]);
  assert.ok(STYLES.dry < 1 && STYLES.up > 1);
});

test('lint: symbols and letter-digit mixes left in what the voice reads', () => {
  const kinds = (t) => lintSpoken(t).map((f) => f.token);
  assert.deepEqual(kinds('if a == b { return }'), ['=', '=', '{', '}']);
  assert.deepEqual(kinds('build it on x86 64 with abc123 now'), ['abc123']);
  for (const t of ['At ten thirty it ran.', 'An MP4 in S3, the 3rd time, in the 1990s.', 'number ninety-two']) assert.deepEqual(lintSpoken(t), [], t);
});
