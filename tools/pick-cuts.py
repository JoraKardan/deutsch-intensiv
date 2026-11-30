#!/usr/bin/env python3
# Alege, pentru fiecare cuvânt, tăietura care sună cel mai curat (pentru „atinge un cuvânt → se aude doar cuvântul”).
# Rulat de tools/align-words.mjs, după aliniere.
#
# Pentru fiecare cuvânt se încearcă ~10 tăieturi candidate: începutul și sfârșitul în puncte diferite
# (cel mai liniștit moment din marginea îngustă sau din toată pauza dintre cuvinte, sfârșitul aliniat + 0/30/60 ms),
# cu sau fără prelungirea ultimului sunet (ca „bin” să nu sune nici „bină”, nici retezat).
# Fiecare candidată se randează exact ca în aplicație (clipsFor din src/lib/wordCut.ts) și primește un scor
# de la modelul MMS_FA: cât de probabil e ca bucata să fie exact cuvântul (sunete în plus sau lipsă scad scorul),
# plus o penalizare dacă se aude începutul cuvântului următor. Câștigă scorul cel mai bun.
#
# Intrare (stdin, JSON): [{ "key", "file", "words": [...], "t": [centisecunde, perechi; -1 = fără sunet] }, …]
# Ieșire (stdout, câte o linie JSON pe fragment): { "key", "c": [[start_ms, end_ms, ext] | null, …] }
import json
import subprocess
import sys
import unicodedata
import warnings

warnings.filterwarnings('ignore')
import torch  # noqa: E402
import torchaudio  # noqa: E402

torch.set_num_threads(int(sys.argv[1]) if len(sys.argv) > 1 else 2)
SR = 16000
bundle = torchaudio.pipelines.MMS_FA
model = bundle.get_model(with_star=False).eval()
DICT = bundle.get_dict(star=None)

# ---- aceleași constante ca în src/lib/wordCut.ts (clipsFor) ----
GRAIN, HOP, GRAINS, ZONE = 0.04, 0.02, 5, 0.07
TAIL_WEIGHT = 0.3


def clips_for(start, end, ext):
    dur = max(0.05, end - start)
    if not ext:
        return [(start, dur, 0.0, 1.0, min(0.01, dur / 5), min(0.035, dur / 3))]
    out = [(start, dur, 0.0, 1.0, min(0.01, dur / 5), HOP)]
    zone_end = start + dur
    zone_start = max(start, zone_end - ZONE)
    room = max(0.0, zone_end - GRAIN - zone_start)
    for k in range(GRAINS):
        frm = zone_end - GRAIN - ((k * 0.011) % room if room else 0)
        out.append((max(start, frm), GRAIN, dur - HOP + k * HOP, 0.9 * (1 - k / GRAINS), HOP, HOP))
    return out


def render(x, clips):
    total = int(max(c[2] + c[1] for c in clips) * SR) + 1
    o = torch.zeros(total)
    for frm, ln, at, gain, fi, fo in clips:
        n, a, f = round(ln * SR), round(at * SR), round(frm * SR)
        seg = x[f : f + n]
        n = min(len(seg), total - a)
        if n <= 0:
            continue
        tt = torch.arange(n) / SR
        g = torch.full((n,), gain)
        g = g * torch.clamp(tt / fi, max=1.0) * torch.clamp((ln - tt) / fo, min=0.0, max=1.0)
        o[a : a + n] += seg[:n] * g
    return o


def norm(w):
    w = unicodedata.normalize('NFKD', w.lower().replace('ß', 'ss'))
    return ''.join(c for c in w if c in DICT and c != '-')


def nll(lp, s):
    tg = torch.tensor([[DICT[c] for c in s]])
    return torch.nn.functional.ctc_loss(
        lp, tg, torch.tensor([lp.size(0)]), torch.tensor([len(s)]), blank=0, reduction='sum'
    ).item()


PAD = torch.zeros(4000)  # liniște în jur, ca la un cuvânt rostit separat


def score(x, cand, target, nxt):
    w = torch.cat([PAD, render(x, clips_for(*cand)), PAD]).unsqueeze(0)
    with torch.inference_mode():
        em, _ = model(w)
    lp = em.log_softmax(-1).transpose(0, 1)
    base = nll(lp, target)
    tail = base - nll(lp, target + nxt) if nxt else 0.0
    return base / len(target) + TAIL_WEIGHT * max(0.0, tail)


def energies(x, a, b):
    win, step = int(SR * 0.01), int(SR * 0.005)
    fr, to = max(0, int(a * SR)), min(len(x) - win, int(b * SR))
    out = []
    p = fr
    while p <= max(fr, to):
        seg = x[p : p + win]
        out.append(((p + win / 2) / SR, float((seg * seg).mean()) if len(seg) else 0.0))
        p += step
    return out


def quietest(x, a, b, late):
    f = energies(x, a, b)
    if not f:
        return b if late else a
    best = f[0]
    for t, e in f:
        if e < best[1] or (late and e <= best[1] * 1.05):
            best = (t, e)
    return best[0]


def pick(x, t, i, words):
    s, e = t[2 * i] / 100, t[2 * i + 1] / 100
    prev_end = next((t[2 * j + 1] / 100 for j in range(i - 1, -1, -1) if t[2 * j + 1] >= 0), 0.0)
    next_start = next((t[2 * j] / 100 for j in range(i + 1, len(t) // 2) if t[2 * j] >= 0), len(x) / SR)
    target = norm(words[i])
    nxt = norm(words[i + 1])[:1] if i + 1 < len(words) else ''
    starts = sorted({
        round(quietest(x, max(0, max(prev_end, s - 0.05)), s, False), 3),
        round(quietest(x, max(0, max(prev_end, s - 0.30)), s, False), 3),
        round(max(prev_end, s - 0.02, 0), 3),
    })
    lim = lambda v: min(v, next_start)  # noqa: E731
    ends = {
        (round(quietest(x, e, lim(e + 0.12), True), 3), 0),
        (round(quietest(x, e, lim(e + 0.12), True), 3), 1),
        (round(quietest(x, e, lim(e + 0.30), True), 3), 0),
        (round(quietest(x, e, lim(e + 0.30), True), 3), 1),
        (round(max(e, s + 0.05), 3), 1),
        (round(lim(e + 0.03), 3), 1),
        (round(lim(e + 0.06), 3), 1),
        (round(lim(e + 0.06), 3), 0),
    }
    if not target:
        return [starts[0], max(e, s + 0.05), 0]
    cache = {}

    def sc(st, en, ext):
        k = (st, en, ext)
        if k not in cache:
            cache[k] = score(x, (st, max(en, st + 0.05), ext), target, nxt)
        return cache[k]

    # întâi sfârșitul (cu începutul din marginea îngustă), apoi începutul
    st0 = starts[0] if len(starts) == 1 else round(quietest(x, max(0, max(prev_end, s - 0.05)), s, False), 3)
    en, ext = min(ends, key=lambda c: sc(st0, c[0], c[1]))
    st = min(starts, key=lambda v: sc(v, en, ext))
    return [st, max(en, st + 0.05), ext]


def load(file):
    raw = subprocess.run(
        ['ffmpeg', '-v', 'quiet', '-i', file, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
        capture_output=True, check=True,
    ).stdout
    return torch.frombuffer(bytearray(raw), dtype=torch.float32)


for job in json.load(sys.stdin):
    try:
        x = load(job['file'])
        t, words = job['t'], job['words']
        c = []
        for i in range(len(words)):
            if t[2 * i] < 0:
                c.append(None)
                continue
            st, en, ext = pick(x, t, i, words)
            c.append([round(st * 1000), round(en * 1000), ext])
    except Exception as e:  # un fragment problematic nu oprește restul
        print(f'⚠ {job["key"]}: {e}', file=sys.stderr)
        continue
    print(json.dumps({'key': job['key'], 'c': c}), flush=True)
