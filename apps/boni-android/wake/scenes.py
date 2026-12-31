"""Puts each voice in a place: a room, a noise, a television, other speech around it. `python scenes.py train|test`.

Leaves `train.npz` or `test.npz`: the bands of 3.6 s each, what was said, and where it begins and ends. The speech around it
is real (FLEURS, README.md): Spanish, its neighbours and English in training, other Spanish recordings in the test.
"""

import glob
import multiprocessing as mp
import os
import pickle
import random
import sys

import numpy as np
import soundfile as sf
from scipy.signal import fftconvolve, resample

from bands import HOP, bands

LENGTH = int(16000 * 3.6)
LOUD = 0.06
NEARBY = ("ca_es", "gl_es", "pt_br", "it_it", "en_us")
_files = {}


def rms(x):
    return float(np.sqrt(np.mean(x * x)) + 1e-6)


def real(r, split, n):
    """A stretch of somebody reading."""
    if split not in _files:
        at = lambda lang: sorted(glob.glob(f"speech/{lang}/audio/{split}/*.wav"))
        _files[split] = at("es_419")
        if split == "train":
            _files[split] = _files[split] * 4 + [path for lang in NEARBY for path in at(lang)]
    x, _ = sf.read(r.choice(_files[split]), dtype="float32")
    if len(x) <= n:
        x = np.tile(x, n // len(x) + 1)
    i = r.randrange(len(x) - n + 1)
    return x[i : i + n].copy()


def noise(r, nr, n, split):
    if r.random() < 0.25:  # a television, people talking
        x = sum(real(r, split, n) * r.uniform(0.3, 1) for _ in range(r.randint(2, 5)))
        return (x / rms(x)).astype(np.float32)
    hz = np.fft.rfftfreq(n, 1 / 16000)
    x = np.fft.irfft(np.fft.rfft(nr.standard_normal(n)) * (np.maximum(hz, 30) / 1000) ** -r.uniform(0, 1.2), n)
    x /= rms(x)
    t = np.arange(n) / 16000
    if r.random() < 0.3:  # an engine
        hum = r.uniform(50, 900)
        x += sum(r.uniform(0, 0.8) * np.sin(2 * np.pi * hum * k * t + r.random() * 6) for k in range(1, 6))
    if r.random() < 0.3:  # knocks
        for _ in range(r.randint(1, 6)):
            i = r.randrange(n - 2000)
            fade = np.exp(-np.arange(2000) / r.uniform(50, 500))
            x[i : i + 2000] += nr.standard_normal(2000) * fade * r.uniform(1, 8)
    if r.random() < 0.3:  # it comes and goes
        x *= 1 + r.uniform(0.2, 0.9) * np.sin(2 * np.pi * r.uniform(0.3, 6) * t)
    return (x / rms(x)).astype(np.float32)


def room(r, nr, x):
    n = int(16000 * r.uniform(0.08, 0.6))
    echo = nr.standard_normal(n) * np.exp(-6.9 * np.arange(n) / n) * r.uniform(0.02, 0.25)
    echo[0] = 1
    return fftconvolve(x, echo)[: len(x)].astype(np.float32)


def microphone(r, x):
    hz = np.fft.rfftfreq(len(x), 1 / 16000)
    at = np.log([50, 150, 400, 1000, 2500, 5000, 8000])
    gain = np.interp(np.log(np.maximum(hz, 50)), at, [r.uniform(-9, 6) for _ in at])
    return np.fft.irfft(np.fft.rfft(x) * 10 ** (gain / 20), len(x)).astype(np.float32)


def scene(job):
    """`how`: "mix", any place; "clean"; or the noise's decibels under the voice, in the test."""
    kind, said, split, how, seed = job
    r, nr = random.Random(seed), np.random.default_rng(seed)
    out = np.zeros(LENGTH, np.float32)
    begins = ends = -1
    if kind == "real":
        out = real(r, split, LENGTH)
        out *= LOUD / rms(out)
    elif kind == "mistaken":
        x = said[:LENGTH].astype(np.float32) / 32768
        out[: len(x)] = x
        out = np.roll(out, r.randint(0, 8000))
        out *= LOUD / rms(out)
    elif kind != "noise":
        x = said.astype(np.float32) / 32768
        if split == "train" and r.random() < 0.8:
            x = resample(x, int(len(x) / r.uniform(0.87, 1.15))).astype(np.float32)
        x = (x * LOUD / rms(x))[: LENGTH - 16000]
        begins = r.randint(12000, max(12001, min(LENGTH - len(x) - 3200, 30000)))
        ends = begins + len(x)
        out[begins:ends] = x
        if r.random() < 0.4:  # somebody was talking until then
            until = begins - int(16000 * r.uniform(0.02, 0.7))
            y = real(r, split, until)
            out[:until] = y * LOUD * r.uniform(0.5, 1.3) / rms(y)
        since = ends + int(16000 * r.uniform(0, 0.5))
        if r.random() < 0.5 and since < LENGTH - 800:
            y = real(r, split, LENGTH - since)
            out[since:] = y * LOUD * r.uniform(0.6, 1.2) / rms(y)
    if how != "clean":
        if r.random() < 0.7:
            out = microphone(r, out)
        if r.random() < 0.5:
            out = room(r, nr, out)
    under = {"clean": 40, "mix": r.choice([r.uniform(0, 12), r.uniform(8, 30), 45])}.get(how, how)
    out = (out + noise(r, nr, LENGTH, split) * LOUD * 10 ** (-under / 20)) * 10 ** (r.uniform(-32, 3) / 20)
    out = np.round(np.clip(out, -1, 1) * 32768) / 32768
    return bands(out.astype(np.float32)).astype(np.float16), begins / HOP, ends / HOP


if __name__ == "__main__":
    os.environ["OMP_NUM_THREADS"] = "1"
    split = sys.argv[1]
    with open("voices.pkl", "rb") as f:
        voices = [v for v in pickle.load(f) if v[1] == split]
    if split == "train":
        # How many places each is put in: the few voices whose own language it is, more.
        spanish = {"wake": 8, "order": 5, "alike": 4, "other": 1}
        foreign = {"wake": 3, "order": 2, "alike": 2, "other": 1}
        many = lambda kind, who: (foreign if who[2] == "_" and who[:2] != "es" else spanish)[kind]
        jobs = [(k, x, split, "mix") for k, _, who, _, x in voices for _ in range(many(k, who))]
        jobs += [("real", None, split, "mix")] * 32000 + [("noise", None, split, "mix")] * 2500
        if os.path.exists("mistaken.pkl"):  # mistaken.py
            with open("mistaken.pkl", "rb") as f:
                jobs += [("mistaken", x, split, "mix") for x in pickle.load(f)] * 4
        random.Random(1).shuffle(jobs)
    else:
        jobs = [(k, x, "dev", how) for how in ("clean", 10, 5) for k, _, _, _, x in voices]
        who = [(v[2], v[3], str(how)) for how in ("clean", 10, 5) for v in voices]
        np.save("test-who.npy", np.array(who))
    jobs = [(*j, i + (0 if split == "train" else 900000)) for i, j in enumerate(jobs)]
    with mp.Pool() as pool:
        made = pool.map(scene, jobs, chunksize=64)
    bands_, begins, ends = zip(*made)
    np.savez(f"{split}.npz", bands=np.stack(bands_), kind=[j[0] for j in jobs], begins=begins, ends=ends)
    print(len(jobs), "scenes")
