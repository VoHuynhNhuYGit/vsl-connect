"""Personal camera practice history, without media or landmarks."""
import sqlalchemy as sa
from alembic import op

revision = 'p26h_camera_results'
down_revision = 'o26g_notifications'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'camera_results',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('attempt_id', sa.String(36), nullable=False),
        sa.Column('target_id', sa.String(32)),
        sa.Column('target_name', sa.String(160)),
        sa.Column('detected_id', sa.String(32), nullable=False),
        sa.Column('detected_name', sa.String(160), nullable=False),
        sa.Column('recorded_at', sa.DateTime(), nullable=False),
        sa.UniqueConstraint('user_id', 'attempt_id', name='uq_camera_attempt'),
    )
    op.create_index('ix_camera_user_history', 'camera_results', ['user_id', 'id'])


def downgrade():
    op.drop_table('camera_results')
