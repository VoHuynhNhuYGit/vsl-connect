from types import SimpleNamespace

import numpy as np
import pytest

from app import gesture
from app.ml.model import classifier


def test_normalization_keeps_small_nonzero_values():
    raw = np.zeros((60, 126), dtype=np.float32)
    raw[0, :3] = (0.4, 0, 7.9e-7)
    expected = ((raw - classifier.mean) / classifier.std).astype(np.float32)
    expected[raw == 0] = 0
    np.testing.assert_array_equal(classifier.preprocess(raw).numpy()[0], expected)
    raw[0, 0] = np.inf
    with pytest.raises(ValueError):
        classifier.preprocess(raw)


def test_stage_controls_sampling_even_with_sixty_steps(monkeypatch):
    sequence = np.zeros((60, 126), dtype=np.float32)
    sequence[2:32, 63:66] = [.21, .2, .3]
    seen = []
    sampled = []
    original = gesture.resample_sequence

    def sample(x, n):
        sampled.append(len(x))
        return original(x, n)

    def predict(x):
        seen.append(x.copy())
        return dict(label_id=str(classifier.non_sign_id), label_name="non-sign", confidence=.99)

    monkeypatch.setattr(gesture, "resample_sequence", sample)
    monkeypatch.setattr(classifier, "predict", predict)
    monkeypatch.setattr(gesture, "ORIENTATION", "original")
    for stage in ("sampled", "raw"):
        assert gesture.shared_inference_pipeline(sequence, input_stage=stage)["label_id"] == "-1"
    assert sampled == [60]
    np.testing.assert_array_equal(seen[0], sequence)
    monkeypatch.setattr(gesture, "ORIENTATION", "flipped")
    gesture.shared_inference_pipeline(sequence, input_stage="sampled")
    assert len(seen) == 3
    np.testing.assert_allclose(seen[-1][2, :3], [.79, .2, .3])
    assert not seen[-1][:, 63:].any()
    assert not seen[-1][32:].any()


def test_sampling_does_not_blend_hand_with_missing_slot():
    seq = np.zeros((2, 126), dtype=np.float32)
    seq[0, 0] = .8
    seq[:, 63] = [.2, .8]
    result = gesture.resample_sequence(seq, 4)
    np.testing.assert_allclose(result[:, 0], [.8, .8, 0, 0])
    np.testing.assert_allclose(result[:, 63], [.2, .4, .6, .8])


def test_camera_uses_reported_handedness_and_xyz_not_screen_position():
    hands = [SimpleNamespace(landmark=[SimpleNamespace(x=x, y=i/21, z=-.1)
                                      for i in range(21)]) for x in (.9, .2)]
    categories = [SimpleNamespace(classification=[SimpleNamespace(label=name, score=.9)])
                  for name in ("Right", "Left")]
    for order in ([0, 1], [1, 0]):
        points, valid = gesture.extract_hands_from_mediapipe(SimpleNamespace(
            multi_hand_landmarks=[hands[i] for i in order],
            multi_handedness=[categories[i] for i in order]))
        assert valid
        np.testing.assert_allclose(points[60:66], [.2, 20/21, -.1, .9, 0, -.1])


def test_upload_preserves_two_hands_with_duplicate_labels_and_changing_order():
    hands = [SimpleNamespace(landmark=[SimpleNamespace(x=x, y=i/21, z=-.1)
                                      for i in range(21)]) for x in (.2, .8)]
    same_side = SimpleNamespace(classification=[SimpleNamespace(label="Left", score=.9)])
    frames = []
    for order in (hands, hands[::-1]) * 3:
        result = SimpleNamespace(multi_hand_landmarks=order, multi_handedness=[same_side] * 2)
        detector = SimpleNamespace(process=lambda image: result)
        points, valid = gesture.extract_keypoints_from_image(
            np.zeros((8, 8, 3), dtype=np.uint8), detector, uploaded_video=True
        )
        assert valid
        frames.append(points)
    prepared = gesture.prepare_uploaded_hands(np.array(frames))
    np.testing.assert_allclose(prepared[:, 0], .8)
    np.testing.assert_allclose(prepared[:, 63], .2)
    np.testing.assert_allclose(prepared[0, 60:66], [.8, 20/21, -.1, .2, 0, -.1])


def test_uploaded_hand_crossing_centre_stays_in_one_slot():
    raw = np.zeros((6, 126), dtype=np.float32)
    raw[:, 0] = [.2, .3, .4, .45, .5, .6]
    result = gesture.prepare_uploaded_hands(raw)
    np.testing.assert_array_equal(result[:, 63], raw[:, 0])
    assert not result[:, :63].any()


def test_upload_trims_empty_edges_and_samples_once_without_changing_camera(monkeypatch):
    raw = np.zeros((90, 126), dtype=np.float32)
    raw[15:75, 0] = .25
    raw[15:75, 63] = .75
    before = raw.copy()
    seen = []
    sample = gesture.resample_sequence

    def capture(frames, length):
        seen.append(frames.copy())
        return sample(frames, length)

    monkeypatch.setattr(gesture, "extract_video_raw_sequence", lambda path: (raw, 90, 60, {}))
    monkeypatch.setattr(gesture, "resample_sequence", capture)
    gesture.process_video_keypoints("clip.mp4")
    gesture.shared_inference_pipeline(raw, input_stage="raw")
    assert len(seen) == 2
    np.testing.assert_array_equal(seen[0][:, :63], before[15:75, 63:])
    np.testing.assert_array_equal(seen[0][:, 63:], before[15:75, :63])
    np.testing.assert_array_equal(seen[1], before)
    np.testing.assert_array_equal(raw, before)


def test_upload_fills_only_short_complete_gaps_with_matching_sides():
    raw = np.zeros((18, 126), dtype=np.float32)
    raw[[0, 5, 6, 12, 13, 15, 17], 0] = [.6, .85, .7, .8, .8, .7, .6]
    raw[[0, 5, 12, 15, 17], 63] = .25
    prepared = gesture.prepare_uploaded_hands(raw)
    np.testing.assert_allclose(prepared[:6, 0], np.linspace(.6, .85, 6))
    np.testing.assert_allclose(prepared[:6, 63], .25)
    assert prepared[6, 63] == 0  # Other hand still visible.
    assert not prepared[7:12].any()  # Five missing frames.
    assert not prepared[14].any()  # One hand before, two after.


def test_upload_cannot_meet_minimum_by_interpolation(monkeypatch):
    raw = np.zeros((9, 126), dtype=np.float32)
    raw[::2, 0] = .8
    monkeypatch.setattr(gesture, "extract_video_raw_sequence", lambda path: (raw, 9, 5, {}))
    monkeypatch.setattr(classifier, "predict", lambda _: pytest.fail("Insufficient observations"))
    assert gesture.process_video_keypoints("short.mp4")["label_id"] == "-1"
