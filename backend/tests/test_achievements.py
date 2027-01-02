from datetime import date, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import achievements
from app.db import get_engine
from app.friend_models import ContactBlock, Friendship
from app.main import app
from app.models import CameraResult, LessonSign, ReviewResult, Sign
from test_backend import client
from test_rooms import sign_in

ROOT = '/api/v1/learning/'
SYNC = ROOT + 'achievements/sync'
SETTINGS = ROOT + 'achievements/settings'
LEARNER = 'learner@example.com'


def profile(client, headers):
    response = client.post(SYNC, headers=headers)
    assert response.status_code == 200 and 'no-store' in response.headers['cache-control']
    body = response.json()
    return body, {badge['code']: badge for badge in body['badges']}


def test_dictionary_and_lesson_distinct_signs(client):
    path = ROOT + 'learned-signs'
    assert client.get(path).status_code == client.post(SYNC).status_code == 401
    headers = sign_in(client, LEARNER)
    assert client.post(SYNC).status_code == client.put(path + '/1').status_code == 403
    assert client.put(path + '/3', headers=headers).status_code == 404
    with Session(get_engine()) as db:
        db.add_all([Sign(id=i, label=str(i), topic='Test', region='Bắc', is_published=True) for i in range(4, 7)])
        db.flush()
        db.add_all(LessonSign(lesson_id=1, sign_id=i, position=i) for i in [1, 2, 3, 4, 5])
        db.commit()
    for _ in range(2):
        assert client.put(path + '/1', headers=headers).status_code == 204
    assert client.put(ROOT + 'lessons/1/completion', headers=headers).status_code == 204
    assert set(client.get(path).json()) == {1, 2, 4, 5}
    assert client.put(path + '/6', headers=headers).headers['x-vsl-unlocked']
    first, badges = profile(client, headers)
    assert len(badges) == 22 and first['learned'] == 5 and sum(first['activity'].values()) == 3
    assert badges['path_1']['earned_at'] and badges['learned_5']['earned_at']
    assert not badges['learned_20']['earned_at'] and badges['learned_20']['progress'] == 5
    assert client.post(SYNC, headers=headers).json() == first
    assert client.put(path + '/6', headers=headers).headers.get('x-vsl-unlocked') is None


def test_camera_awards_survive_accuracy_drop_and_repeat(client):
    headers = sign_in(client, LEARNER)

    def practice(target, detected):
        url = ROOT + 'camera-results/' + str(uuid4())
        body = {'target_id': target, 'detected_id': detected}
        assert client.put(url, headers=headers, json=body).status_code == 204
        assert 'x-vsl-unlocked' not in client.put(url, headers=headers, json=body).headers

    practice(None, '0')
    practice('1', '0')
    assert not profile(client, headers)[0]['xp']
    for _ in range(4):
        practice('1', '1')
    snapshot, badges = profile(client, headers)
    assert snapshot['mastered'] == snapshot['correct_signs'] == 1
    assert badges['mastered_1']['earned_at'] and not badges['combo_10']['earned_at']
    for _ in range(6):
        practice('2', '2')
    practice('1', '0')
    snapshot, after = profile(client, headers)
    assert after['combo_10']['earned_at'] and snapshot['correct_signs'] == 2
    assert snapshot['mastered'] == 1 and after['mastered_1'] == badges['mastered_1']
    assert sum(snapshot['activity'].values()) == 13


def test_existing_activity_streaks_local_midnight_and_review(client, monkeypatch):
    headers = sign_in(client, LEARNER)
    monkeypatch.setattr(achievements, 'today', lambda: date(2026, 8, 11))
    with Session(get_engine()) as db:
        for i in range(10):
            db.add(ReviewResult(user_id=2, round_id=str(uuid4()), mode='match', correct=5, mistakes=0,
                                score=500, seconds=25, completed_at=datetime(2026, 8, 1, 16, 59) + timedelta(days=i)))
            db.add(ReviewResult(user_id=2, round_id=str(uuid4()), mode='blast', correct=10, mistakes=0,
                                score=500, seconds=25, completed_at=datetime(2026, 8, 1, 17) + timedelta(days=i)))
        db.add(CameraResult(user_id=2, attempt_id=str(uuid4()), detected_id='0', detected_name='An ủi',
                            recorded_at=datetime(2020, 1, 1)))
        db.commit()
    result, badges = profile(client, headers)
    assert result['streak'] == result['best_streak'] == 11
    assert result['activity']['2026-08-01'] == result['activity']['2026-08-11'] == 1
    assert sum(result['activity'].values()) == 20
    assert all(badges[key]['earned_at'] for key in ['days_7', 'match_50', 'blast_100', 'rounds_1', 'perfect_5'])
    assert not badges['days_14']['earned_at'] and badges['correct_500']['progress'] == 150
    assert achievements.streaks([date(2026, 8, 1)], date(2026, 8, 3)) == (0, 1)
    assert achievements.streaks([date(2026, 8, 1)], date(2026, 8, 2)) == (1, 1)


def test_pins_and_friend_consent(client):
    headers = sign_in(client, LEARNER)
    payload = dict(pinned=['rounds_1'], share_with_friends=True)
    assert client.put(SETTINGS, json=payload).status_code == 403
    assert client.put(SETTINGS, headers=headers, json=payload).status_code == 422
    game = dict(mode='match', score=200, correct=2, mistakes=0, seconds=10)
    result = client.put(ROOT + 'review-results/' + str(uuid4()), json=game, headers=headers)
    assert result.status_code == 204 and result.headers['x-vsl-unlocked']
    for pins in [['rounds_1'] * 2, ['rounds_1'] * 4, ['invalid']]:
        assert client.put(SETTINGS, headers=headers, json={**payload, 'pinned': pins}).status_code == 422
    with TestClient(app) as other:
        other_headers = sign_in(other)
        path = '/api/v1/friends/2/badges'
        assert other.get(path).status_code == 403
        assert profile(other, other_headers)[0]['xp'] == 0
        with Session(get_engine()) as db:
            db.add(Friendship(first_id=1, second_id=2, requester_id=1, status='accepted', updated_at=datetime.now()))
            db.commit()
        assert other.get(path).json() == []
        assert client.put(SETTINGS, headers=headers, json=payload).json() == payload
        assert profile(client, headers)[0]['settings'] == payload
        assert other.get(path).json() == [dict(code='rounds_1', tier='bronze', name='Tân binh', pinned=True)]
        with Session(get_engine()) as db:
            db.add(ContactBlock(blocker_id=2, blocked_id=1))
            db.commit()
        assert other.get(path).status_code == 403
