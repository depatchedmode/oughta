#!/usr/bin/env bash
# One-time setup for narrated-walkthrough. Safe to re-run.
#   - checks for ffmpeg/ffprobe and espeak-ng (Kokoro's fallback for words in no dictionary)
#   - Playwright + Chromium for rendering slides
#   - Python virtualenv with Kokoro (local TTS), Verbalis (numbers, dates, units as words), and the
#     model, a voice and spaCy's English tagger (~400 MB)
# The venv and Playwright go under ~/.local/share/narrated-walkthrough (override with
# NARRATED_WALKTHROUGH_HOME; NARRATED_WALKTHROUGH_VENV moves just the virtualenv). The downloads go
# to their tools' own caches: Kokoro's weights to ~/.cache/huggingface (HF_HOME), Chromium to
# Playwright's (PLAYWRIGHT_BROWSERS_PATH). Tested on macOS with Apple Silicon.
set -euo pipefail
home=${NARRATED_WALKTHROUGH_HOME:-$HOME/.local/share/narrated-walkthrough}
venv=${NARRATED_WALKTHROUGH_VENV:-$home/venv}
mkdir -p "$home"

for tool in ffmpeg ffprobe node npm espeak-ng; do
  command -v "$tool" >/dev/null || { echo "missing $tool (on macOS: brew install ${tool/ffprobe/ffmpeg})" >&2; exit 1; }
done

# Playwright first: it's all slides need, so `build.mjs --check` works even if Kokoro can't be
# installed here.
if [ ! -f "$home/node/node_modules/playwright/package.json" ]; then
  mkdir -p "$home/node"
  (cd "$home/node" && npm init -y >/dev/null && npm install --silent playwright)
fi
(cd "$home/node" && npx --yes playwright install chromium >/dev/null)
echo "playwright $(node -p 'require(process.argv[1]).version' "$home/node/node_modules/playwright/package.json")"

# Kokoro supports Python 3.10 to 3.12.
supported() { "$1" -c 'import sys; sys.exit(not ((3, 10) <= sys.version_info[:2] <= (3, 12)))' 2>/dev/null; }

# Every step returns on failure: set -e doesn't apply inside a function called from an if.
kokoro() {
  local py="" candidate log
  for candidate in python3.12 python3.11 python3.10 python3; do
    if command -v "$candidate" >/dev/null && supported "$candidate"; then py=$candidate; break; fi
  done
  [ -n "$py" ] || { echo "Kokoro needs Python 3.10, 3.11 or 3.12 (on macOS: brew install python@3.12)" >&2; return 1; }
  # A venv from an older version of this skill may use a Python Kokoro can't; it holds nothing
  # but packages, so it's rebuilt.
  if [ -x "$venv/bin/python" ] && ! supported "$venv/bin/python"; then
    echo "rebuilding $venv with $py (its Python is too new for Kokoro)"
    rm -rf "$venv"
  fi
  if [ ! -x "$venv/bin/python" ]; then
    echo "creating $venv with $py"
    "$py" -m venv "$venv" || return 1
  fi
  "$venv/bin/pip" install -q --upgrade pip || return 1
  "$venv/bin/pip" install -q --upgrade "kokoro>=0.9.4,<1" "verbalis>=0.2,<1" soundfile || return 1
  echo "kokoro $("$venv/bin/pip" show kokoro | awk '/^Version/{print $2}'), verbalis $("$venv/bin/pip" show verbalis | awk '/^Version/{print $2}')"

  echo "fetching Kokoro's weights and English tagger"
  log=$(mktemp)
  if ! echo '{"op":"load"}' | "$venv/bin/python" -I "$(dirname "$0")/kokoro_worker.py" >/dev/null 2>"$log"; then
    echo "couldn't download or load Kokoro:" >&2
    tail -n 20 "$log" >&2
    rm -f "$log"
    return 1
  fi
  rm -f "$log"
}

if ! kokoro; then
  cat >&2 <<'EOF'

Kokoro isn't set up, so builds can't narrate yet; fix the problem above and run setup.sh again.
EOF
  exit 1
fi
echo "ready"
