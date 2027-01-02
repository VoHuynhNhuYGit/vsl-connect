"""Account milestones based on saved learning activity. Stored times are UTC."""
from datetime import date, datetime, timedelta, timezone
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field, StrictBool
from sqlalchemy import case, func, literal_column, select, union_all
from sqlalchemy.exc import IntegrityError

from app.auth import CurrentUser
from app.dependencies import Db
from app.models import (BadgePreferences, CameraResult, Course, EarnedBadge, LearnedSign,
                        Lesson, LessonProgress, LessonSign, ReviewResult, Sign, User)
from app.profile import ProfileWriter

router = APIRouter(prefix='/api/v1/learning', tags=['learning'])
LOCAL = timezone(timedelta(hours=7))
XP = {'bronze': 25, 'silver': 50, 'gold': 100, 'diamond': 200}


def utc_now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def today():
    return datetime.now(LOCAL).date()


class Badge(BaseModel):
    code: str
    name: str
    category: Literal['learn', 'camera', 'review', 'days', 'secret']
    tier: Literal['bronze', 'silver', 'gold', 'diamond']
    description: str
    goal: int
    progress: int
    earned_at: datetime | None
    xp: int


class Settings(BaseModel, extra='forbid'):
    pinned: list[str] = Field(max_length=3)
    share_with_friends: StrictBool


class Showcase(BaseModel):
    badges: list[Badge]
    settings: Settings
    activity: dict[date, int]
    today: date
    streak: int
    best_streak: int
    learned: int
    correct_signs: int
    mastered: int
    rounds: int
    xp: int


# IDs are permanent. Criteria, names and rewards are resolved only on the server.
RULES = [
    ('learn', 'learned', goal, name, tier, f'Học {goal} ký hiệu khác nhau trong từ điển hoặc bài học.')
    for goal, name, tier in [(5, 'Người mới bắt đầu', 'bronze'), (20, 'Ham học hỏi', 'silver'),
                             (50, 'Học viên chăm chỉ', 'gold'), (100, 'Nhà thông thái', 'diamond')]
] + [
    ('learn', 'path', 1, 'Bậc thầy VSL', 'diamond', 'Hoàn thành tất cả bài học đang được xuất bản.'),
] + [
    ('camera', 'correct_signs', goal, name, tier, f'Nhận diện khớp {goal} ký hiệu mục tiêu khác nhau bằng camera.')
    for goal, name, tier in [(1, 'Đôi tay đầu tiên', 'bronze'), (10, 'Đôi tay khéo léo', 'silver'),
                             (25, 'Đôi tay linh hoạt', 'silver'), (50, 'Chuyên gia ký hiệu', 'gold'),
                             (100, 'Đôi tay vàng', 'diamond')]
] + [
    ('camera', 'combo', 10, 'Chính xác tuyệt đối', 'gold', 'Khớp mục tiêu 10 lần liên tiếp khi luyện bằng camera.'),
    ('review', 'rounds', 1, 'Tân binh', 'bronze', 'Hoàn thành một lượt chơi ôn tập.'),
    ('review', 'match', 50, 'Cao thủ ghép thẻ', 'silver', 'Ghép đúng tổng cộng 50 cặp thẻ.'),
    ('review', 'blast', 100, 'Bậc thầy Blast', 'gold', 'Trả lời đúng 100 câu trong Blast.'),
    ('review', 'perfect', 5, 'Bất bại', 'gold', 'Hoàn thành 5 lượt chơi có câu đúng và không mắc lỗi.'),
    ('review', 'correct', 500, 'Siêu trí nhớ', 'diamond', 'Trả lời hoặc ghép đúng 500 lần trong các trò chơi.'),
] + [
    ('days', 'days', goal, name, tier, f'Học, luyện camera hoặc ôn tập {goal} ngày liên tiếp.')
    for goal, name, tier in [(3, 'Khởi động', 'bronze'), (7, 'Kiên trì', 'silver'),
                             (14, 'Bền bỉ', 'silver'), (30, 'Kỷ luật thép', 'gold'),
                             (100, 'Đồng hành cùng VSL', 'diamond')]
] + [
    ('secret', 'mastered', 1, 'Vững tay', 'gold',
     'Luyện một ký hiệu ít nhất 5 lượt bằng camera và đạt tỷ lệ khớp từ 80%.'),
]


def published_lessons():
    return select(Lesson.id).join(Course, Lesson.course_id == Course.id).where(
        Lesson.is_published.is_(True), Course.is_published.is_(True),
    )


def completed_lessons(user_id):
    return select(LessonProgress.lesson_id).where(
        LessonProgress.user_id == user_id, LessonProgress.completed_at.is_not(None),
        LessonProgress.lesson_id.in_(published_lessons()),
    )


def learned_signs(user_id):
    direct = select(LearnedSign.sign_id).where(LearnedSign.user_id == user_id)
    in_lessons = select(LessonSign.sign_id).where(LessonSign.lesson_id.in_(completed_lessons(user_id)))
    return select(Sign.id).where(Sign.is_published.is_(True), Sign.id.in_(direct.union(in_lessons)))


def activity_by_day(db, user_id, start=None):
    # Shift before truncating so the same event always belongs to the same Vietnamese day.
    queries = []
    for model, column in [(LearnedSign, LearnedSign.learned_at), (LessonProgress, LessonProgress.completed_at),
                          (ReviewResult, ReviewResult.completed_at), (CameraResult, CameraResult.recorded_at)]:
        if db.get_bind().dialect.name == 'sqlite':
            day = func.date(column, '+7 hours')
        else:
            day = func.date(func.timestampadd(literal_column('HOUR'), 7, column))
        query = select(day.label('day'), func.count().label('total')).where(
            model.user_id == user_id, column.is_not(None))
        if start is not None:
            query = query.where(column >= start)
        queries.append(query.group_by(day))
    all_days = union_all(*queries).subquery()
    rows = db.execute(select(all_days.c.day, func.sum(all_days.c.total)).group_by(all_days.c.day))
    return {date.fromisoformat(str(day)): int(count) for day, count in rows}


def streaks(days, current_day):
    previous = None
    current = best = 0
    for day in sorted(days):
        if day > current_day:
            break
        current = current + 1 if previous and (day - previous).days == 1 else 1
        best = max(best, current)
        previous = day
    if not previous or (current_day - previous).days > 1:
        current = 0
    return current, best


def camera_metrics(db, user_id, full):
    camera = CameraResult
    targeted = (camera.user_id == user_id, camera.target_id.is_not(None))
    matched = camera.target_id == camera.detected_id
    totals = db.execute(select(func.count(), func.count(case((matched, 1))))
                        .where(*targeted).group_by(camera.target_id)).all()
    # Only a run ending with the new attempt can unlock a new streak during a live save.
    runs = select(matched).where(*targeted).order_by(camera.id.desc())
    best = run = 0
    for success in db.scalars(runs if full else runs.limit(10)):
        run = run + 1 if success else 0
        best = max(run, best)
        if best == 10 or (not full and not success):
            break
    return dict(correct_signs=sum(hits > 0 for _, hits in totals), combo=best,
                mastered=sum(n >= 5 and hits * 5 >= n * 4 for n, hits in totals))


def review_metrics(db, user_id):
    game = ReviewResult
    # Existing clients submit personal scores. Ignore impossible round sizes for awards.
    valid = case((game.mode == 'match', game.correct.between(1, 6)),
                 (game.mode == 'blast', game.correct + game.mistakes <= 10),
                 else_=game.mode == 'blocks')
    row = db.execute(select(
        func.count().label('rounds'),
        func.sum(game.correct).label('correct'),
        func.sum(case((game.mode == 'match', game.correct), else_=0)).label('match'),
        func.sum(case((game.mode == 'blast', game.correct), else_=0)).label('blast'),
        func.count(case(((game.mistakes == 0) & (game.correct > 0), 1))).label('perfect'),
    ).where(game.user_id == user_id, valid, game.correct + game.mistakes > 0)).mappings().one()
    return {key: int(value or 0) for key, value in row.items()}


def lock_learner(db, user_id):
    db.scalar(select(User.id).where(User.id == user_id).with_for_update())


def evaluate(db, user_id, domain=None):
    db.flush()
    now = utc_now()
    current_day = today()
    activity = activity_by_day(db, user_id, now - timedelta(days=101) if domain else None)
    streak, best = streaks(activity, current_day)
    metrics = {'days': best}
    if domain in (None, 'learn'):
        metrics['learned'] = db.scalar(select(func.count()).select_from(learned_signs(user_id).subquery()))
        metrics['path'] = db.scalar(select(func.count()).select_from(completed_lessons(user_id).subquery()))
        total = db.scalar(select(func.count()).select_from(published_lessons().subquery()))
    if domain in (None, 'review'):
        metrics.update(review_metrics(db, user_id))
    if domain in (None, 'camera'):
        metrics.update(camera_metrics(db, user_id, domain is None))

    earned = dict(db.execute(select(EarnedBadge.code, EarnedBadge.earned_at)
                             .where(EarnedBadge.user_id == user_id).with_for_update()).all())
    badges, unlocked = [], []
    for category, metric, threshold, name, tier, description in RULES:
        if metric not in metrics:
            continue
        code = f'{metric}_{threshold}'
        goal = max(1, total) if metric == 'path' else threshold
        value = metrics[metric]
        if value >= goal and code not in earned:
            db.add(EarnedBadge(user_id=user_id, code=code, earned_at=now))
            earned[code] = now
            unlocked.append(name)
        if domain:
            continue
        stamp = earned.get(code)
        if category == 'secret' and not stamp:
            name, description = 'Huy hiệu bí mật', 'Tiếp tục luyện một ký hiệu bằng camera để khám phá.'
        badges.append(Badge(code=code, category=category, tier=tier, name=name, description=description,
                           goal=goal, progress=goal if stamp else min(value, goal), xp=XP[tier],
                           earned_at=stamp.replace(tzinfo=timezone.utc) if stamp else None))
    return badges, unlocked, metrics, activity, streak, current_day


def commit_awards(db, response, unlocked):
    db.commit()
    if unlocked:
        response.headers['X-VSL-Unlocked'] = quote(' · '.join(unlocked))


def save_activity(db, user_id, domain, response):
    _, unlocked, *_ = evaluate(db, user_id, domain)
    commit_awards(db, response, unlocked)


@router.get('/learned-signs', response_model=list[int])
def get_learned_signs(user: CurrentUser, db: Db, response: Response):
    response.headers['Cache-Control'] = 'private, no-store'
    return db.scalars(learned_signs(user.id)).all()


@router.put('/learned-signs/{sign_id}', status_code=204)
def learn_sign(sign_id: int, user: ProfileWriter, db: Db, response: Response):
    lock_learner(db, user.id)
    if db.scalar(select(Sign.id).where(Sign.id == sign_id, Sign.is_published.is_(True))) is None:
        raise HTTPException(404, 'Không tìm thấy ký hiệu.')
    if db.scalar(learned_signs(user.id).where(Sign.id == sign_id)) is not None:
        return
    db.add(LearnedSign(user_id=user.id, sign_id=sign_id, learned_at=utc_now()))
    try:
        save_activity(db, user.id, 'learn', response)
    except IntegrityError:
        db.rollback()
        if db.get(LearnedSign, (user.id, sign_id)) is None:
            raise


@router.post('/achievements/sync', response_model=Showcase)
def sync_achievements(user: ProfileWriter, db: Db, response: Response):
    response.headers['Cache-Control'] = 'private, no-store'
    lock_learner(db, user.id)
    badges, unlocked, metrics, activity, streak, current_day = evaluate(db, user.id)
    prefs = db.get(BadgePreferences, user.id)
    settings = Settings(pinned=prefs.pinned.split(',') if prefs and prefs.pinned else [],
                        share_with_friends=bool(prefs and prefs.share_with_friends))
    commit_awards(db, response, unlocked)
    return Showcase(badges=badges, settings=settings, today=current_day, streak=streak,
                    best_streak=metrics['days'], learned=metrics['learned'], correct_signs=metrics['correct_signs'],
                    mastered=metrics['mastered'], rounds=metrics['rounds'],
                    activity={day: count for day, count in activity.items() if 0 <= (current_day - day).days < 365},
                    xp=sum(b.xp for b in badges if b.earned_at))


@router.put('/achievements/settings', response_model=Settings)
def update_settings(payload: Settings, user: ProfileWriter, db: Db):
    lock_learner(db, user.id)
    earned = set(db.scalars(select(EarnedBadge.code).where(EarnedBadge.user_id == user.id)))
    if len(set(payload.pinned)) != len(payload.pinned) or not earned.issuperset(payload.pinned):
        raise HTTPException(422, 'Chỉ được ghim các huy hiệu khác nhau đã mở khóa.')
    prefs = db.get(BadgePreferences, user.id, with_for_update=True)
    if prefs is None:
        prefs = BadgePreferences(user_id=user.id)
        db.add(prefs)
    prefs.pinned = ','.join(payload.pinned)
    prefs.share_with_friends = payload.share_with_friends
    db.commit()
    return payload
