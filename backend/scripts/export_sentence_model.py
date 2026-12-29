"""Offline export of the trusted VSL Connect V2 precomputed-kernel SVC."""
import argparse
import json
from pathlib import Path

import joblib
import numpy as np


def export(folder: Path, destination: Path):
    config = json.loads((folder / 'config.json').read_text(encoding='utf-8'))
    training = np.load(folder / 'train_features.npy', allow_pickle=False)
    # joblib is only used offline on trusted weights, never on an API upload.
    svm = joblib.load(folder / 'svm.joblib')
    if (svm.kernel != 'precomputed' or svm.break_ties or svm.fit_status_ != 0
            or training.shape != (svm.n_features_in_, 32, 66)
            or config['features'] != [1., .65, 2., 1.]
            or len(svm.classes_) != 30 or set(svm.classes_) != set(config['labels'])):
        raise ValueError('Incompatible sentence model')
    destination.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        destination, vectors=training[svm.support_], counts=svm.n_support_,
        dual=svm.dual_coef_, bias=svm.intercept_, gamma=config['gamma'],
        codes=svm.classes_.astype(str), labels=[config['labels'][c] for c in svm.classes_],
    )


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    root = Path(__file__).resolve().parents[2]
    archive = root / 'backend/app/ml_sentence/v2.npz'
    export(parser.parse_args().folder, archive)
    with np.load(archive, allow_pickle=False) as model:
        catalog = root / 'frontend/src/features/rooms/sentenceLabels.json'
        catalog.write_text(json.dumps(model['labels'].tolist(), ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
