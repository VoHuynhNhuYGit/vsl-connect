"""VSL Connect V2. Same features and DTW kernel as the supplied method.py."""
from functools import lru_cache
from pathlib import Path

import numpy as np

STEPS = 32
# V2: 99th percentile of nearest same-class DTW distances with each
# support vector excluded from its own search is 0.379. Round up for jitter.
MAX_SENTENCE_DISTANCE = .40
MIN_HAND_TRAVEL = .18  # in shoulder widths


class SentenceRejected(ValueError):
    """A user-facing quality failure, distinct from a model or runtime error."""


def has_motion(points, good, spans):
    # Ignore missing detections, body translation, changes of scale and isolated spikes.
    for start in (6, 27):
        hand = points[:, start:start + 21]
        seen = good & hand.any(axis=(1, 2))
        if seen.sum() < max(4, len(points) * .1):
            continue
        center = points[seen, :2].mean(axis=1)
        position = (np.median(hand[seen], axis=1) - center) / spans[seen, None]
        trim = max(1, len(position) // 10)
        low, high = np.sort(position, axis=0)[[trim, -1 - trim]]
        if np.linalg.norm(high - low) >= MIN_HAND_TRAVEL:
            return True
    return False


def features(frames):
    # Only these 48 x,y pairs are used from the original 137 x,y,z landmarks:
    # VSL-GH 9:15 (shoulders, elbows, wrists), then 95:137 (left, right hands).
    p = np.asarray(frames, dtype=np.float64).reshape(len(frames), 48, 2)
    spans = np.linalg.norm(p[:, 0] - p[:, 1], axis=1)
    good = (spans > .04) & p[:, :2].any(axis=2).all(axis=1)
    if good.mean() < .6 or p[:, 6:].any(axis=(1, 2)).mean() < .35:
        raise SentenceRejected('Chưa thấy rõ hai vai và bàn tay. Lùi lại và thử lại.')
    if not has_motion(p, good, spans):
        raise SentenceRejected('Chưa thấy tay di chuyển đủ rõ. Hãy thực hiện trọn một câu trong khung.')
    scale = np.median(spans[good])
    center = np.median(p[good, :2].mean(axis=1), axis=0)
    sides = []
    for side, weight in enumerate((.65, 1.)):
        hand = p[:, 6 + 21 * side:27 + 21 * side]
        seen = hand.any(axis=(1, 2))
        wrist = np.where(seen[:, None], hand[:, 0], p[:, 4 + side])
        xy = ((wrist - center) / scale).clip(-1.4, 1.4)
        xy[:, 1] = xy[:, 1].clip(-1.4, 1.)
        elbow = ((p[:, 2 + side] - center) / scale).clip(-1.4, 1.4)
        rel = (hand - hand[:, :1]) / scale
        fingers = rel[:, [2, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20]]
        bend = np.linalg.norm(rel[:, [4, 8, 12, 16, 20]] - rel[:, [2, 5, 9, 13, 17]], axis=2)
        shape = np.column_stack([fingers.reshape(len(p), -1), bend])
        indices = np.flatnonzero(seen)
        for start, end in zip(indices[:-1], indices[1:]):
            if 1 < end - start <= max(3, round(len(p) * .08)):
                for arr in (shape, xy):
                    arr[start + 1:end] = np.linspace(arr[start], arr[end], end - start + 1)[1:-1]
        activity = np.clip((1.2 - xy[:, 1]) * 1.8, .15, 1.)
        sides.append(weight * np.column_stack([xy, .4 * elbow, activity[:, None] * shape.clip(-1, 1)]))

    seq = np.column_stack(sides)
    moving = np.flatnonzero(np.minimum(seq[:, 1] / .65, seq[:, 32]) < .85)
    pad = round(len(seq) * .05)
    if len(moving) >= 5:
        seq = seq[max(0, moving[0] - pad):moving[-1] + pad + 1]
    t = np.linspace(0, len(seq) - 1, STEPS)
    lo = t.astype(int)
    w = (t - lo)[:, None]
    seq = (1 - w) * seq[lo] + w * seq[np.minimum(lo + 1, len(seq) - 1)]
    z = np.pad(seq, ((1, 1), (0, 0)), mode='edge')
    seq = .25 * z[:-2] + .5 * z[1:-1] + .25 * z[2:]
    return np.column_stack([seq, 2 * np.gradient(seq[:, [0, 1, 31, 32]], axis=0)]).astype('f')


class SentenceModel:
    def __init__(self):
        with np.load(Path(__file__).with_name('v2.npz'), allow_pickle=False) as data:
            self.vectors = data['vectors']
            self.norm = np.sum(self.vectors ** 2, axis=2)
            self.offsets = np.r_[0, data['counts'].cumsum()]
            self.dual, self.bias = data['dual'], data['bias']
            self.codes, self.labels = data['codes'], data['labels']
            self.gamma = float(data['gamma'])

    def distances(self, x):
        # Banded DTW across all support vectors, retaining only two rows.
        n = len(self.vectors)
        product = x @ self.vectors.reshape(-1, x.shape[1]).T
        cost = ((x * x).sum(1)[:, None, None] + self.norm[None] -
                2 * product.reshape(STEPS, n, STEPS)).transpose(0, 2, 1).copy()
        prev = np.full((STEPS + 1, n), np.inf, dtype='f')
        prev[0] = 0
        row = np.empty_like(prev)
        for i in range(1, STEPS + 1):
            row.fill(np.inf)
            for j in range(max(i - 10, 1), min(i + 10, STEPS) + 1):
                row[j] = cost[i - 1, j - 1] + np.minimum(prev[j - 1], np.minimum(prev[j], row[j - 1]))
            prev, row = row, prev
        return np.maximum(0, prev[-1] / STEPS)

    def predict(self, frames):
        distances = self.distances(features(frames))
        kernel = np.exp(-self.gamma * distances)
        # SVC one-vs-one voting. Votes aren't calibrated probabilities.
        votes = np.zeros(len(self.codes), dtype=int)
        pair = 0
        for i in range(len(votes)):
            a = slice(self.offsets[i], self.offsets[i + 1])
            for j in range(i + 1, len(votes)):
                b = slice(self.offsets[j], self.offsets[j + 1])
                margin = self.bias[pair] + self.dual[j - 1, a] @ kernel[a] + self.dual[i, b] @ kernel[b]
                votes[i if margin > 0 else j] += 1
                pair += 1
        index = votes.argmax()
        nearest = distances[self.offsets[index]:self.offsets[index + 1]].min()
        if (votes == votes[index]).sum() > 1 or not np.isfinite(nearest) or nearest > MAX_SENTENCE_DISTANCE:
            raise SentenceRejected('Động tác chưa khớp rõ với 30 câu được hỗ trợ. Hãy xem danh sách và thử lại.')
        return {'code': str(self.codes[index]), 'text': str(self.labels[index])}


@lru_cache(maxsize=1)
def get_sentence_model():
    return SentenceModel()
