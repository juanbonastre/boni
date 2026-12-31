"""How often it wakes when it is called, for what sounds like it and by itself: `python measure.py <network>`.

Voices it never heard (`test.npz`), and Spanish read aloud that it never heard either (FLEURS, dev and test), one
recording after another as the phone would hear it.
"""

import glob
import sys

import numpy as np
import soundfile as sf
import torch

from bands import bands
from net import load, score

net = load(sys.argv[1])


def heard(rows):
    with torch.no_grad():
        return score(net(rows))


data, who = np.load("test.npz"), np.load("test-who.npy")
kind, how = data["kind"], who[:, 2]
some = [torch.from_numpy(data["bands"][i : i + 256]).float().transpose(1, 2) for i in range(0, len(kind), 256)]
p = torch.cat([heard(s) for s in some]).numpy()
at = np.arange(p.shape[1])[None]
due = (at >= data["begins"][:, None] / 2 + 15) & (at <= data["ends"][:, None] / 2 + 20)
top = np.where(np.isin(kind, ["wake", "order"])[:, None], due, True) * p
top = top.max(1)

rows, hours = [], 0
for path in sorted(glob.glob("speech/es_419/audio/test/*.wav") + glob.glob("speech/es_419/audio/dev/*.wav")):
    x, _ = sf.read(path, dtype="float32")
    rows.append(bands(x / (np.sqrt(np.mean(x * x)) + 1e-6) * 0.05))
    hours += len(x) / 16000 / 3600
rows = torch.from_numpy(np.concatenate(rows)).T[None]
alone = torch.cat(
    [heard(rows[:, :, max(0, i - 400) : i + 60000])[0][200 if i else 0 :] for i in range(0, rows.shape[2], 60000)]
)

print(f"{hours:.1f} hours of speech")
for threshold in (0.5, 0.7, 0.8, 0.9, 0.95, 0.98):
    times = np.where(alone.numpy() > threshold)[0]
    by_itself = int(len(times) and 1 + (np.diff(times) > 100).sum())
    share = lambda k, h, over=threshold: f"{100 * np.mean(top[(kind == k) & (how == h)] > over):.0f}"
    lines = [f"{h}: {'/'.join(share(k, h) for k in ('wake', 'order', 'alike'))}" for h in ("clean", "10", "5")]
    print(threshold, f"by itself {by_itself / hours:.2f} an hour | called/with an order/alike, % |", " | ".join(lines))
