"""Account-owned lesson progress and personal review results."""

from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError

from app.auth import CurrentUser
from app.dependencies import Db
from app.gesture import gesture_labels
from app.achievements import lock_learner, published_lessons, save_activity, utc_now
from app.models import CameraResult, Lesson, LessonProgress, ReviewResult
from app.profile import ProfileWriter

router = APIRouter(prefix='/api/v1/learning', tags=['learning'])


class ReviewResultInput(BaseModel):
    mode: Literal['blocks', 'match', 'blast']
    score: int = Field(ge=0, le=1_000_000)
    correct: int = Field(ge=0, le=100_000)
    mistakes: int = Field(ge=0, le=100_000)
    seconds: int = Field(ge=0, le=2_147_483_647)


class CameraResultInput(BaseModel, extra='forbid'):
    target_id: str | None = Field(default=None, min_length=1, max_length=32)
    detected_id: str = Field(min_length=1, max_length=32)


class CameraHistoryItem(BaseModel):
    id: int
    target_name: str | None
    detected_name: str
    matched: bool | None
    recorded_at: datetime


class CameraSignStats(BaseModel):
    label_id: str
    name: str
    attempts: int
    matches: int
    free: int


class CameraHistory(BaseModel):
    history: list[CameraHistoryItem]
    next_before: int | None
    stats: list[CameraSignStats]


@router.get('/progress')
def get_progress(user: CurrentUser, db: Db, response: Response):
    response.headers['Cache-Control'] = 'private, no-store'
    published = published_lessons().subquery()
    completed = db.scalars(select(LessonProgress.lesson_id).join(
        published, published.c.id == LessonProgress.lesson_id,
    ).where(LessonProgress.user_id == user.id, LessonProgress.completed_at.is_not(None))).all()
    total = db.scalar(select(func.count()).select_from(published))
    return {'completed_lesson_ids': completed, 'total_lessons': total}


@router.put('/lessons/{lesson_id}/completion', status_code=204)
def complete_lesson(lesson_id: int, user: ProfileWriter, db: Db, response: Response):
    lock_learner(db, user.id)
    if db.scalar(published_lessons().where(Lesson.id == lesson_id)) is None:
        raise HTTPException(status_code=404, detail='Không tìm thấy bài học.')
    key = (user.id, lesson_id)
    progress = db.get(LessonProgress, key)
    if progress is None:
        progress = LessonProgress(user_id=user.id, lesson_id=lesson_id)
        db.add(progress)
    if progress.completed_at is None:
        progress.completed_at = utc_now()
        try:
            save_activity(db, user.id, 'learn', response)
        except IntegrityError:
            db.rollback()
            current = db.get(LessonProgress, key)
            if current is None or current.completed_at is None:
                raise


@router.get('/review-results', response_model=list[ReviewResultInput])
def get_review_results(user: CurrentUser, db: Db, response: Response):
    response.headers['Cache-Control'] = 'private, no-store'
    return db.scalars(select(ReviewResult).where(ReviewResult.user_id == user.id)
                      .order_by(ReviewResult.completed_at.desc(), ReviewResult.round_id.desc()).limit(10)).all()


@router.put('/review-results/{round_id}', status_code=204)
def save_review_result(round_id: UUID, payload: ReviewResultInput, user: ProfileWriter, db: Db, response: Response):
    lock_learner(db, user.id)
    key = (user.id, str(round_id))
    if db.get(ReviewResult, key) is not None:
        return
    db.add(ReviewResult(user_id=user.id, round_id=str(round_id), completed_at=utc_now(), **payload.model_dump()))
    try:
        save_activity(db, user.id, 'review', response)
    except IntegrityError:
        db.rollback()
        if db.get(ReviewResult, key) is None:
            raise


@router.put('/camera-results/{attempt_id}', status_code=204)
def save_camera_result(attempt_id: UUID, payload: CameraResultInput, user: ProfileWriter, db: Db, response: Response):
    labels = gesture_labels()
    target, detected = payload.target_id, payload.detected_id
    if detected not in labels or (target is not None and target not in labels):
        raise HTTPException(status_code=422, detail='Ký hiệu nằm ngoài bộ từ nhận diện.')

    lock_learner(db, user.id)
    existing = select(CameraResult.id).where(
        CameraResult.user_id == user.id, CameraResult.attempt_id == str(attempt_id),
    )
    if db.scalar(existing) is not None:
        return
    db.add(CameraResult(
        user_id=user.id, attempt_id=str(attempt_id),
        target_id=target, target_name=labels[target] if target is not None else None,
        detected_id=detected, detected_name=labels[detected],
        recorded_at=utc_now(),
    ))
    try:
        save_activity(db, user.id, 'camera' if target is not None else 'days', response)
    except IntegrityError:
        db.rollback()
        if db.scalar(existing) is None:
            raise


@router.get('/camera-results', response_model=CameraHistory)
def camera_results(user: CurrentUser, db: Db, response: Response,
                   before: int | None = Query(None, gt=0), limit: int = Query(10, ge=1, le=50)):
    response.headers['Cache-Control'] = 'private, no-store'
    own = CameraResult.user_id == user.id
    query = select(CameraResult).where(own)
    if before is not None:
        query = query.where(CameraResult.id < before)
    rows = db.scalars(query.order_by(CameraResult.id.desc()).limit(limit + 1)).all()

    # A mismatch belongs to the intended sign. Free recognition has no correctness score.
    label_id = func.coalesce(CameraResult.target_id, CameraResult.detected_id)
    name = func.coalesce(CameraResult.target_name, CameraResult.detected_name)
    stats = db.execute(select(
        label_id.label('label_id'), name.label('name'),
        func.count(CameraResult.target_id).label('attempts'),
        func.count(case((CameraResult.target_id == CameraResult.detected_id, 1))).label('matches'),
        func.count(case((CameraResult.target_id.is_(None), 1))).label('free'),
    ).where(own).group_by(label_id, name)).mappings().all()
    return {
        'history': [CameraHistoryItem(
            id=row.id, target_name=row.target_name, detected_name=row.detected_name,
            matched=None if row.target_id is None else row.target_id == row.detected_id,
            recorded_at=row.recorded_at.replace(tzinfo=timezone.utc),
        ) for row in rows[:limit]],
        'next_before': rows[limit - 1].id if len(rows) > limit else None,
        'stats': stats,
    }
