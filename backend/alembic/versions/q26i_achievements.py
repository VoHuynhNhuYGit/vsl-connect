"""Dictionary progress, permanent badges and opt-in sharing."""
from alembic import op
import sqlalchemy as sa

revision = 'q26i_achievements'
down_revision = 'p26h_camera_results'
branch_labels = None
depends_on = None


def owner():
    return sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)


def upgrade():
    op.create_table('learned_signs', owner(),
                    sa.Column('sign_id', sa.Integer(), sa.ForeignKey('signs.id', ondelete='CASCADE'), primary_key=True),
                    sa.Column('learned_at', sa.DateTime(), nullable=False))
    op.create_table('earned_badges', owner(),
                    sa.Column('code', sa.String(32), primary_key=True),
                    sa.Column('earned_at', sa.DateTime(), nullable=False))
    op.create_table('badge_preferences', owner(),
                    sa.Column('share_with_friends', sa.Boolean(), nullable=False, server_default=sa.false()),
                    sa.Column('pinned', sa.String(100), nullable=False))


def downgrade():
    op.drop_table('badge_preferences')
    op.drop_table('earned_badges')
    op.drop_table('learned_signs')
