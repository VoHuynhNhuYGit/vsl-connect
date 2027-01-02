from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text

from test_backend import client
from test_rooms import sign_in

RESULTS = '/api/v1/learning/camera-results'


def test_camera_history_and_stats_are_private_and_idempotent(client):
    labels = client.get('/api/v1/gesture/labels').json()
    assert '-1' not in labels and 'non-sign' not in map(str.casefold, labels.values())
    first, second = list(labels)[:2]
    url = f'{RESULTS}/{uuid4()}'
    match = {'target_id': first, 'detected_id': first}
    assert client.get(RESULTS).status_code == 401
    assert client.put(url, json=match).status_code == 401
    csrf = sign_in(client, 'learner@example.com')
    assert client.put(url, json=match).status_code == 403
    for bad in [{'target_id': '-1'}, {'detected_id': 'unknown'}, {'user_id': 1}, {'matched': True}]:
        assert client.put(url, json={**match, **bad}, headers=csrf).status_code == 422
    assert client.get(RESULTS).json() == {'history': [], 'stats': [], 'next_before': None}
    for _ in range(2):
        assert client.put(url, json=match, headers=csrf).status_code == 204
    for item in [{'target_id': first, 'detected_id': second}, {'detected_id': second}]:
        assert client.put(f'{RESULTS}/{uuid4()}', json=item, headers=csrf).status_code == 204

    response = client.get(RESULTS, params={'limit': 2})
    assert 'no-store' in response.headers['cache-control']
    data = response.json()
    assert {row['label_id']: row for row in data['stats']} == {
        first: dict(label_id=first, name=labels[first], attempts=2, matches=1, free=0),
        second: dict(label_id=second, name=labels[second], attempts=0, matches=0, free=1),
    }
    free, miss = data['history']
    assert free['matched'] is None and free['target_name'] is None
    assert miss['matched'] is False and miss['target_name'] == labels[first]
    assert miss['detected_name'] == labels[second] and miss['recorded_at'].endswith('Z')
    page = client.get(RESULTS, params={'before': data['next_before']}).json()
    assert page['stats'] == data['stats'] and page['next_before'] is None
    assert [item['matched'] for item in page['history']] == [True]
    assert client.get(RESULTS + '?limit=51').status_code == 422
    sign_in(client, 'admin@example.com')
    assert client.get(RESULTS).json() == {'history': [], 'stats': [], 'next_before': None}


def test_camera_upgrade_preserves_review_results(tmp_path, monkeypatch):
    url = f"sqlite:///{(tmp_path / 'camera.db').as_posix()}"
    monkeypatch.setenv('DATABASE_URL', url)
    config = Config(str(Path(__file__).resolve().parents[1] / 'alembic.ini'))
    command.upgrade(config, 'o26g_notifications')
    engine = create_engine(url)
    try:
        with engine.begin() as conn:
            conn.execute(text("INSERT INTO users (id, email, display_name, password_hash) "
                              "VALUES (1, 'test@example.com', 'Test', 'unused')"))
            conn.execute(text("INSERT INTO review_results "
                              "(user_id, round_id, mode, score, correct, mistakes, seconds) "
                              "VALUES (1, :id, 'match', 200, 2, 0, 20)"), {'id': str(uuid4())})
        command.upgrade(config, 'p26h_camera_results')
        assert inspect(engine).has_table('camera_results')
        with engine.begin() as conn:
            conn.execute(text("INSERT INTO camera_results "
                              "(user_id, attempt_id, detected_id, detected_name, recorded_at) "
                              "VALUES (1, :id, '0', 'An ủi', CURRENT_TIMESTAMP)"), {'id': str(uuid4())})
        command.upgrade(config, 'q26i_achievements')
        assert inspect(engine).has_table('earned_badges')
        with engine.connect() as conn:
            assert conn.scalar(text('SELECT score FROM review_results WHERE user_id=1')) == 200
            assert conn.scalar(text('SELECT detected_name FROM camera_results WHERE user_id=1')) == 'An ủi'
    finally:
        engine.dispose()
