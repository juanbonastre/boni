"""What an earlier network took for «Oye Boni» in 60 hours of real speech, to be told apart: `python mistaken.py <network>`.

Leaves `mistaken.pkl`, which scenes.py adds to the training.
"""

import glob
import multiprocessing as mp
import pickle
import sys

import numpy as np
import soundfile as sf
import torch

from bands import bands
from net import load, score

AT_LEAST, MOST = 0.15, 3000


def look(path):
    torch.set_num_threads(1)
    x, _ = sf.read(path, dtype="float32")
    even = x / (np.sqrt(np.mean(x * x)) + 1e-6) * 0.05
    with torch.no_grad():
        p = score(net(torch.from_numpy(bands(even)).T[None]))[0].numpy()
    out = []
    while len(p) and p.max() > AT_LEAST and len(out) < 3:
        i = int(p.argmax())
        since = max(0, i * 320 - 32000)
        out.append((p[i], (x[since : since + 57600] * 32767).astype(np.int16)))
        p[max(0, i - 100) : i + 100] = 0
    return out


if __name__ == "__main__":
    net = load(sys.argv[1])
    with mp.get_context("fork").Pool() as pool:
        out = [x for some in pool.imap_unordered(look, glob.glob("speech/*/audio/train/*.wav"), 32) for x in some]
    with open("mistaken.pkl", "wb") as f:
        pickle.dump([x for _, x in sorted(out, key=lambda one: -one[0])[:MOST]], f)
    print(len(out), "mistaken")
