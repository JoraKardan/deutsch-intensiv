#!/usr/bin/env python3
# Aliniere forțată: pentru fiecare fragment audio (textul e cunoscut) găsește începutul și sfârșitul
# fiecărui cuvânt, cu modelul MMS_FA din torchaudio. Rulat de tools/align-words.mjs.
#
# Intrare (stdin, JSON): [{ "key": "...", "file": "/…/d1.m4a", "words": ["Moin,", "Radu!"] }, …]
# Ieșire (stdout, câte o linie JSON pentru fiecare fragment):
#   { "key": "...", "t": [[start, end] | null, …] }   (secunde; null = „cuvânt” fără sunet, ex. „–”)
import json
import subprocess
import sys
import unicodedata
import warnings

warnings.filterwarnings('ignore')
import torch  # noqa: E402
import torchaudio  # noqa: E402

SR = 16000
bundle = torchaudio.pipelines.MMS_FA
model = bundle.get_model(with_star=False)
model.eval()
DICT = bundle.get_dict(star=None)


def load(file):
    raw = subprocess.run(
        ['ffmpeg', '-v', 'quiet', '-i', file, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
        capture_output=True, check=True,
    ).stdout
    return torch.frombuffer(bytearray(raw), dtype=torch.float32).unsqueeze(0)


def norm(w):
    w = w.lower().replace('ß', 'ss')
    w = unicodedata.normalize('NFKD', w)
    return ''.join(c for c in w if c in DICT and c != '-')


def align(file, words):
    wave = load(file)
    keys = [norm(w) for w in words]
    idx = [i for i, k in enumerate(keys) if k]
    if not idx:
        return [None] * len(words)
    with torch.inference_mode():
        emission, _ = model(wave)
    tokens = [DICT[c] for i in idx for c in keys[i]]
    targets = torch.tensor([tokens], dtype=torch.int32)
    aligned, scores = torchaudio.functional.forced_align(emission, targets, blank=0)
    spans = torchaudio.functional.merge_tokens(aligned[0], scores[0].exp())
    ratio = wave.size(1) / emission.size(1) / SR  # secunde pe cadru
    out = [None] * len(words)
    pos = 0
    for i in idx:
        n = len(keys[i])
        s = spans[pos : pos + n]
        pos += n
        out[i] = [round(s[0].start * ratio, 3), round(s[-1].end * ratio, 3)]
    return out


for job in json.load(sys.stdin):
    try:
        t = align(job['file'], job['words'])
    except Exception as e:  # un fragment problematic nu oprește restul
        print(f'⚠ {job["key"]}: {e}', file=sys.stderr)
        continue
    print(json.dumps({'key': job['key'], 't': t}), flush=True)
