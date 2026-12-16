"""
Kokoro worker for narrated-walkthrough. Reads one JSON request on stdin, writes one JSON result on
stdout. Progress and errors go to stderr.

  {"op": "load"}                       download the model, a voice and spaCy's tagger (setup.sh)
  {"op": "prepare", "texts": ["..."]}  each text as Kokoro will read it: [{"spoken", "guessed"}]
  {"op": "synth", "jobs": [{"text": "...", "voice": "af_heart", "speed": 1.0,
                            "out": "/abs/x.wav", "meta": "/abs/x.wav.json"}]}

Text arrives with technical text already made sayable (speakable.mjs) and pronunciations as misaki
markup, [word](/phonemes/). Here, Verbalis writes out numbers, dates, money and units outside that
markup; misaki turns the result into phonemes (choosing "read" or "red" by part of speech); Kokoro
speaks them. "guessed" lists words in no dictionary, whose pronunciation espeak-ng guessed.

Each synth job's meta file ({"seconds", "spoken", "guessed"}) is written as soon as its audio is,
so a batch that fails partway keeps what it finished.

Run with the skill's virtualenv: <home>/venv/bin/python -I kokoro_worker.py
"""

import json
import os
import re
import sys
import time
import warnings

warnings.filterwarnings("ignore")
os.environ.setdefault("TQDM_DISABLE", "1")

REPO = "hexgrad/Kokoro-82M"
RATE = 24000
MARKUP = re.compile(r"\[([^\]\n]+)\]\(/([^)\n]*)/\)")


def log(*args):
    print(*args, file=sys.stderr, flush=True)


def use_system_espeak():
    """misaki's bundled espeak-ng can't find its data on macOS, so use an installed one."""
    import misaki.espeak  # noqa: F401 (points phonemizer at the bundled library; replaced below)
    from phonemizer.backend.espeak.wrapper import EspeakWrapper

    prefixes = [os.environ.get("ESPEAK_NG_PREFIX"), "/opt/homebrew/opt/espeak-ng", "/usr/local/opt/espeak-ng", "/usr"]
    for prefix in filter(None, prefixes):
        for lib in ("lib/libespeak-ng.dylib", "lib/libespeak-ng.so.1", "lib/x86_64-linux-gnu/libespeak-ng.so.1", "lib/aarch64-linux-gnu/libespeak-ng.so.1"):
            path = os.path.join(prefix, lib)
            data = next((d for d in (os.path.join(prefix, "share/espeak-ng-data"), os.path.join(prefix, "lib/x86_64-linux-gnu/espeak-ng-data"), os.path.join(prefix, "lib/aarch64-linux-gnu/espeak-ng-data")) if os.path.isdir(d)), None)
            if os.path.exists(path) and data:
                EspeakWrapper.set_library(path)
                EspeakWrapper.set_data_path(data)
                return
    raise SystemExit("kokoro: espeak-ng isn't installed (macOS: brew install espeak-ng; Debian: apt install espeak-ng)")


class Reader:
    """Verbalis, then misaki: text to phonemes, and which words had to be guessed."""

    def __init__(self):
        use_system_espeak()
        from misaki import en, espeak
        from verbalis import Verbalizer

        self.verbalize = Verbalizer("en-us").process
        self.g2p = en.G2P(trf=False, british=False, fallback=espeak.EspeakFallback(british=False), unk="")
        self.vocab = en.US_VOCAB

    def verbalize_chunk(self, chunk):
        """Verbalis trims a chunk's edges; the spaces beside markup have to stay."""
        if not chunk.strip():
            return chunk
        lead = chunk[: len(chunk) - len(chunk.lstrip())]
        trail = chunk[len(chunk.rstrip()):]
        return lead + self.verbalize(chunk.strip()) + trail

    def normalize(self, text):
        """Verbalis on everything outside pronunciation markup."""
        out, last = [], 0
        for m in MARKUP.finditer(text):
            bad = sorted(set(m.group(2)) - self.vocab - {" "})
            if bad:
                raise SystemExit(f"kokoro: the pronunciation of {m.group(1)!r} uses {' '.join(bad)}, which aren't misaki phonemes")
            out.append(self.verbalize_chunk(text[last:m.start()]))
            out.append(m.group(0))
            last = m.end()
        out.append(self.verbalize_chunk(text[last:]))
        return "".join(out)

    def read(self, text):
        spoken = self.normalize(text)
        _, tokens = self.g2p(spoken)
        marked = {m.group(1) for m in MARKUP.finditer(spoken)}
        guessed = []
        for tk in tokens:
            word = tk.text
            # misaki rates what it looked up (3 to 5, stems and contractions included) and what
            # espeak-ng guessed (2). Rating lives on the token, or on its parts' first for merged words.
            rating = getattr(tk, "rating", None) or tk._.rating
            if rating != 2 or not tk.phonemes or not re.fullmatch(r"[A-Za-z][A-Za-z'’.-]*", word) or word in marked:
                continue
            if [word, tk.phonemes] not in guessed:
                guessed.append([word, tk.phonemes])
        return {"spoken": MARKUP.sub(r"\1", spoken), "marked": spoken, "guessed": guessed}


def main():
    req = json.load(sys.stdin)
    op = req.get("op")
    reader = Reader()

    if op == "prepare":
        print(json.dumps({"texts": [reader.read(t) for t in req["texts"]]}))
        return

    import numpy as np
    import soundfile as sf
    from kokoro import KPipeline

    t0 = time.time()
    # The CPU is faster than Metal for a model this small (8x vs 6x real time on an M1 Max).
    pipeline = KPipeline(lang_code="a", repo_id=REPO, device="cpu")
    pipeline.g2p = reader.g2p
    log(f"kokoro: model loaded in {time.time() - t0:.1f}s")

    if op == "load":
        list(pipeline("Ready.", voice="af_heart"))
        print(json.dumps({"ok": True}))
        return

    if op != "synth":
        raise SystemExit(f"unknown op {op!r}")

    results = []
    jobs = req["jobs"]
    for i, job in enumerate(jobs, 1):
        t = time.time()
        read = reader.read(job["text"])
        try:
            # Kokoro splits long text into chunks it can say; they join back into one take.
            parts = [r.audio.numpy() for r in pipeline(read["marked"], voice=job["voice"], speed=job.get("speed", 1.0), split_pattern=None) if r.audio is not None]
        except Exception as e:
            raise SystemExit(f"kokoro: segment {i} of {len(jobs)} failed (voice {job['voice']!r}, text {job['text'][:60]!r}): {e}")
        if not parts:
            raise SystemExit(f"kokoro: segment {i} of {len(jobs)} made no audio (text {job['text'][:60]!r})")
        audio = np.concatenate(parts)
        sf.write(job["out"], audio, RATE)
        result = {"seconds": len(audio) / RATE, "spoken": read["spoken"], "guessed": read["guessed"]}
        if job.get("meta"):
            with open(job["meta"], "w") as f:
                json.dump(result, f)
        log(f"kokoro: {i}/{len(jobs)} {result['seconds']:.1f}s audio in {time.time() - t:.1f}s")
        results.append(result)

    print(json.dumps({"results": results}))


if __name__ == "__main__":
    main()
