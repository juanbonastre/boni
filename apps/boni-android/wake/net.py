"""The network, and its training: `python net.py <file it leaves> [the one it goes on from]` reads `train.npz` (scenes.py).

`WakeNet` (WakeDetector.kt) runs the same one, a moment at a time.
"""

import sys

import numpy as np
import torch
from torch import nn
from torch.nn.functional import dropout, pad, softplus

WIDTH, TIMES, BATCH = 80, 14, 128


class Net(nn.Module):
    """It only looks back: 40 bands every 10 ms in, one figure every 20 ms out."""

    APART = (1, 1, 2, 2, 4, 4, 8)

    def __init__(self, width=WIDTH):
        super().__init__()
        self.width = width
        self.first, self.first_norm = nn.Conv1d(40, width, 5, stride=2), nn.BatchNorm1d(width)
        self.deep = nn.ModuleList(nn.Conv1d(width, width, 5, dilation=d, groups=width) for d in self.APART)
        self.wide = nn.ModuleList(nn.Conv1d(width, width, 1) for _ in self.APART)
        self.norm = nn.ModuleList(nn.BatchNorm1d(width) for _ in self.APART)
        self.last = nn.Conv1d(width, 1, 1)

    def forward(self, x):
        x = torch.relu(self.first_norm(self.first(pad(x, (4, 0)))))
        for apart, deep, wide, norm in zip(self.APART, self.deep, self.wide, self.norm):
            x = x + torch.relu(norm(wide(deep(pad(x, (4 * apart, 0))))))
        return self.last(dropout(x, 0.1, self.training))[:, 0]


def score(figures):
    """From 0 to 1, over 60 ms."""
    p = torch.sigmoid(figures)
    return (p + pad(p, (1, 0))[:, :-1] + pad(p, (2, 0))[:, :-2]) / 3


def load(path):
    width, numbers = torch.load(path)
    net = Net(width)
    net.load_state_dict(numbers)
    return net.eval()


if __name__ == "__main__":
    torch.manual_seed(3)
    data = np.load("train.npz")
    x, kind = torch.from_numpy(data["bands"]), data["kind"]
    begins, ends = (torch.from_numpy(data[k].astype(np.float32)) / 2 for k in ("begins", "ends"))
    order = torch.from_numpy(kind == "order")
    wake = torch.from_numpy(np.isin(kind, ["wake", "order"]))
    ends = torch.where(order, torch.minimum(ends, begins + 75), ends)
    net, times, pace = (load(sys.argv[2]).train(), 6, 1e-3) if len(sys.argv) > 2 else (Net(), TIMES, 4e-3)
    best = torch.optim.AdamW(net.parameters(), pace, weight_decay=1e-3)
    pace = torch.optim.lr_scheduler.OneCycleLR(best, pace, total_steps=times * (len(x) // BATCH))
    for time in range(times):
        total, mixed = 0.0, torch.randperm(len(x))
        for i in range(0, len(x) - BATCH + 1, BATCH):
            j = mixed[i : i + BATCH]
            heard = x[j].float().transpose(1, 2).clone()
            for b in range(0, BATCH, 2):  # some bands left out
                a = np.random.randint(0, 36)
                heard[b, a : a + np.random.randint(1, 5)] = 0
            out = net(heard)
            at = torch.arange(out.shape[1])[None]
            w, s, e = wake[j][:, None], begins[j][:, None], ends[j][:, None]
            # Loud as it ends, or a little after; quiet everywhere else, but for the doubt in between.
            due = w & (at >= torch.where(order[j][:, None], s + 25, e - 6)) & (at <= e + 15)
            quiet = torch.where(w, at < s + 18, True)
            said = out.masked_fill(~due, -1e4).topk(3, 1).values[wake[j]]
            wrong = softplus(out) * quiet
            loss = softplus(-said).mean() + wrong.topk(6, 1).values.mean() * 1.5 + wrong.sum() / quiet.sum()
            best.zero_grad()
            loss.backward()
            best.step()
            pace.step()
            total += float(loss)
        print(time, round(total / (len(x) // BATCH), 4), flush=True)
    torch.save((net.width, net.state_dict()), sys.argv[1])
