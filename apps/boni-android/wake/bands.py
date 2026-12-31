"""What the detector hears: 40 mel bands every 10 ms, each made even with its own recent loudness (PCEN).

`WakeBands` (WakeDetector.kt) computes the same; `WakeTest` hears a recording through it.
"""

import numpy as np
from scipy.signal import lfilter

RATE, WIDTH, HOP, SIZE, BANDS = 16000, 400, 160, 512, 40


def _mel():
    up = lambda hz: 2595 * np.log10(1 + hz / 700)
    edges = 700 * (10 ** (np.linspace(up(60), up(7600), BANDS + 2) / 2595) - 1)
    hz = np.arange(SIZE // 2 + 1) * RATE / SIZE
    rows = [np.minimum((hz - a) / (b - a), (c - hz) / (c - b)) for a, b, c in zip(edges, edges[1:], edges[2:])]
    return np.maximum(0, np.array(rows, np.float32))


MEL = _mel()
WINDOW = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(WIDTH) / WIDTH)).astype(np.float32)


def bands(x):
    """`x`: one channel at 16,000 a second, from -1 to 1. One row of 40 every 10 ms."""
    n = (len(x) - WIDTH) // HOP + 1
    if n < 1:
        return np.zeros((0, BANDS), np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(x, WIDTH)[::HOP][:n] * WINDOW
    e = (np.abs(np.fft.rfft(frames, SIZE)) ** 2).astype(np.float32) @ MEL.T
    smooth = lfilter([0.025], [1, -0.975], e, axis=0, zi=0.975 * e[:1])[0]
    return (np.sqrt(e / (1e-6 + smooth) ** 0.98 + 2) - np.sqrt(2)).astype(np.float32)
