"""The network's numbers as `WakeNet` (WakeDetector.kt) reads them: `python export.py <network> ../app/src/main/res/raw/wake.bin`."""

import struct
import sys

import torch

from net import load


def folded(layer, norm):
    gain = norm.weight / torch.sqrt(norm.running_var + norm.eps)
    return layer.weight * gain[:, None, None], (layer.bias - norm.running_mean) * gain + norm.bias


net = load(sys.argv[1])
parts = [*folded(net.first, net.first_norm)]
for deep, wide, norm in zip(net.deep, net.wide, net.norm):
    parts += [deep.weight, deep.bias, *folded(wide, norm)]
parts += [net.last.weight, net.last.bias]
with open(sys.argv[2], "wb") as f:
    f.write(struct.pack("<i", net.width) + b"".join(p.detach().numpy().astype("<f4").tobytes() for p in parts))
