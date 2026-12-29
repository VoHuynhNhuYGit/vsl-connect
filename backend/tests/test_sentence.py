from pathlib import Path
from uuid import uuid4

import numpy as np
import pytest

from app.ml_sentence.predict import SentenceRejected, features, get_sentence_model
from test_backend import client
from test_rooms import create, sign_in


def make_frames():
    # V2 guide SENT057_S04_R02_F, every other frame, only the 48 required points.
    return np.load(Path(__file__).parent / 'fixtures/sentence_v2_SENT057.npy', allow_pickle=False).tolist()


def unrelated_motion():
    frames = np.zeros((18, 48, 2))
    frames[:, :6] = [[.7, .4], [.3, .4], [.8, .6], [.2, .6], [.6, .7], [.4, .7]]
    frames[:, 6:27, 0] = np.linspace(.6, .4, len(frames))[:, None]
    frames[:, 6:27, 1] = np.linspace(.7, .2, len(frames))[:, None]
    return frames.reshape(len(frames), 96).tolist()


def test_sentence_model_shape_and_dictionary():
    frames = make_frames()
    model = get_sentence_model()
    assert features(frames).shape == (32, 66)
    assert len(model.codes) == len(model.labels) == 30
    assert model.vectors.shape == (model.offsets[-1], 32, 66)
    result = model.predict(frames)
    assert result['code'] == 'SENT057'
    assert dict(zip(model.codes, model.labels))[result['code']] == result['text']
    with pytest.raises(ValueError):
        features([row[:12] + [0.] * 84 for row in frames])
    with pytest.raises(ValueError):
        features([[0.] * 4 + row[4:] for row in frames])


def test_sentence_rejects_still_hands_jitter_body_shift_and_unrelated_motion():
    model = get_sentence_model()
    frames = np.repeat([make_frames()[24]], 24, axis=0)
    for clip in (frames, frames + (frames != 0) * np.random.default_rng(1).normal(0, .002, frames.shape),
                 frames + (frames != 0) * np.linspace(0, .1, len(frames))[:, None]):
        with pytest.raises(SentenceRejected, match='di chuyển'):
            model.predict(clip)
    with pytest.raises(SentenceRejected, match='chưa khớp'):
        model.predict(unrelated_motion())


def test_sentence_access_and_validation(client):
    url = '/api/v1/rooms/ABCDEFGH23/sentence'
    data = {'client_id': str(uuid4()), 'frames': make_frames()}
    assert client.post(url, json=data).status_code == 401
    headers = sign_in(client)
    room, client_id = create(client, headers)
    url = f"/api/v1/rooms/{room['room']['code']}/sentence"
    assert client.post(url, json=data).status_code == 403
    assert client.post(url, headers=headers, json=data).status_code == 403
    data['client_id'] = client_id
    for invalid in [data['frames'][:7], [[0.] * 96] * 181, [[0.] * 95] * 10,
                    [[0.] * 96] * 10, [[4.] * 96] * 10]:
        response = client.post(url, headers=headers, json={**data, 'frames': invalid})
        assert response.status_code == 422
    for clip, reason in [([data['frames'][24]] * 24, 'di chuyển'), (unrelated_motion(), 'chưa khớp')]:
        rejected = client.post(url, headers=headers, json={**data, 'frames': clip})
        assert rejected.status_code == 422
        assert reason in rejected.json()['detail']
    response = client.post(url, headers=headers, json=data)
    assert response.status_code == 200
    assert response.headers['cache-control'] == 'private, no-store'
    assert response.json() == get_sentence_model().predict(data['frames'])
    client.post(url.replace('/sentence', '/leave'), headers=headers, json={'client_id': client_id})
    assert client.post(url, headers=headers, json=data).status_code == 403
