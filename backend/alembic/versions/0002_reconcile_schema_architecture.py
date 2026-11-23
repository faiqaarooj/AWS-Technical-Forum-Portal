"""reconcile_schema_architecture

Revision ID: 0002_reconcile_schema_architecture
Revises: 0001_legacy_physical_baseline
Create Date: 2026-11-20 00:01:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0002_reconcile_schema_architecture'
down_revision: Union[str, None] = '0001_legacy_physical_baseline'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Widen users table role and account_status columns
    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.alter_column(
            'role',
            existing_type=sa.VARCHAR(length=7),
            type_=sa.Enum('super_admin', 'main_admin', 'domain_admin', 'student', name='userrole', native_enum=False, length=32),
            existing_nullable=False
        )
        batch_op.alter_column(
            'account_status',
            existing_type=sa.VARCHAR(length=18),
            type_=sa.Enum('pending', 'active', 'disabled', 'invitation_expired', name='accountstatus', native_enum=False, length=32),
            existing_nullable=False
        )

    # 2. Reconcile tasks table nullabilities, defaults, and indexes
    with op.batch_alter_table('tasks', schema=None) as batch_op:
        batch_op.alter_column(
            'checklist',
            existing_type=sa.JSON(),
            server_default=sa.text("'[]'"),
            existing_nullable=True
        )
        batch_op.alter_column(
            'submission_format',
            existing_type=sa.VARCHAR(length=100),
            server_default=sa.text("'github_or_link'"),
            existing_nullable=True
        )
        batch_op.alter_column(
            'is_published',
            existing_type=sa.BOOLEAN(),
            nullable=False,
            server_default=sa.true()
        )
        batch_op.alter_column(
            'order_index',
            existing_type=sa.INTEGER(),
            nullable=False,
            server_default=sa.text('0')
        )
        batch_op.create_index(batch_op.f('ix_tasks_domain_id'), ['domain_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_tasks_session_id'), ['session_id'], unique=False)

    # 3. Add 3 Unique Constraints & 14 Nullabilities via batch rebuild
    with op.batch_alter_table('curriculum_phases', schema=None) as batch_op:
        batch_op.alter_column('id', existing_type=sa.INTEGER(), nullable=False)
        batch_op.alter_column('created_at', existing_type=sa.DATETIME(), nullable=False)
        batch_op.alter_column('updated_at', existing_type=sa.DATETIME(), nullable=False)
        batch_op.create_unique_constraint('uq_domain_phase_number', ['domain_id', 'phase_number'])

    with op.batch_alter_table('curriculum_weeks', schema=None) as batch_op:
        batch_op.alter_column('id', existing_type=sa.INTEGER(), nullable=False)
        batch_op.alter_column('created_at', existing_type=sa.DATETIME(), nullable=False)
        batch_op.alter_column('updated_at', existing_type=sa.DATETIME(), nullable=False)
        batch_op.create_unique_constraint('uq_domain_phase_week', ['domain_id', 'phase_number', 'week_number'])

    with op.batch_alter_table('student_phase_progress', schema=None) as batch_op:
        batch_op.alter_column('id', existing_type=sa.INTEGER(), nullable=False)
        batch_op.create_unique_constraint('uq_student_domain_phase', ['student_id', 'domain_id', 'phase_number'])

    with op.batch_alter_table('curriculum_projects', schema=None) as batch_op:
        batch_op.alter_column('id', existing_type=sa.INTEGER(), nullable=False)
        batch_op.alter_column('created_at', existing_type=sa.DATETIME(), nullable=False)
        batch_op.alter_column('updated_at', existing_type=sa.DATETIME(), nullable=False)

    with op.batch_alter_table('project_milestones', schema=None) as batch_op:
        batch_op.alter_column('id', existing_type=sa.INTEGER(), nullable=False)
        batch_op.alter_column('created_at', existing_type=sa.DATETIME(), nullable=False)

    with op.batch_alter_table('project_submissions', schema=None) as batch_op:
        batch_op.alter_column('id', existing_type=sa.INTEGER(), nullable=False)
        batch_op.alter_column('submitted_at', existing_type=sa.DATETIME(), nullable=False)

    # 4. Add 5 Missing Foreign Keys
    with op.batch_alter_table('announcements', schema=None) as batch_op:
        batch_op.create_foreign_key(
            'fk_announcements_domain_id',
            'domains',
            ['domain_id'],
            ['id'],
            ondelete='SET NULL'
        )

    with op.batch_alter_table('badges', schema=None) as batch_op:
        batch_op.alter_column('updated_at', existing_type=sa.TIMESTAMP(), server_default=sa.func.now(), existing_nullable=True)
        batch_op.create_foreign_key(
            'fk_badges_created_by',
            'users',
            ['created_by'],
            ['id'],
            ondelete='SET NULL'
        )
        batch_op.create_foreign_key(
            'fk_badges_updated_by',
            'users',
            ['updated_by'],
            ['id'],
            ondelete='SET NULL'
        )

    with op.batch_alter_table('events', schema=None) as batch_op:
        batch_op.create_foreign_key(
            'fk_events_domain_id',
            'domains',
            ['domain_id'],
            ['id'],
            ondelete='SET NULL'
        )
        batch_op.create_foreign_key(
            'fk_events_created_by',
            'users',
            ['created_by'],
            ['id'],
            ondelete='SET NULL'
        )

    # 5. Create 15 Secondary Indexes
    op.create_index('ix_announcements_domain_id', 'announcements', ['domain_id'], unique=False)
    op.create_index('ix_badges_status', 'badges', ['status'], unique=False)
    op.create_index('ix_curriculum_phases_domain_id', 'curriculum_phases', ['domain_id'], unique=False)
    op.create_index('ix_curriculum_projects_domain_id', 'curriculum_projects', ['domain_id'], unique=False)
    op.create_index('ix_curriculum_projects_phase_id', 'curriculum_projects', ['phase_id'], unique=False)
    op.create_index('ix_curriculum_weeks_domain_id', 'curriculum_weeks', ['domain_id'], unique=False)
    op.create_index('ix_curriculum_weeks_phase_id', 'curriculum_weeks', ['phase_id'], unique=False)
    op.create_index('ix_events_created_by', 'events', ['created_by'], unique=False)
    op.create_index('ix_events_domain_id', 'events', ['domain_id'], unique=False)
    op.create_index('ix_project_milestones_project_id', 'project_milestones', ['project_id'], unique=False)
    op.create_index('ix_project_submissions_domain_id', 'project_submissions', ['domain_id'], unique=False)
    op.create_index('ix_project_submissions_project_id', 'project_submissions', ['project_id'], unique=False)
    op.create_index('ix_project_submissions_student_id', 'project_submissions', ['student_id'], unique=False)
    op.create_index('ix_student_phase_progress_domain_id', 'student_phase_progress', ['domain_id'], unique=False)
    op.create_index('ix_student_phase_progress_student_id', 'student_phase_progress', ['student_id'], unique=False)


def downgrade() -> None:
    # 5. Drop 15 Secondary Indexes
    op.drop_index('ix_student_phase_progress_student_id', table_name='student_phase_progress')
    op.drop_index('ix_student_phase_progress_domain_id', table_name='student_phase_progress')
    op.drop_index('ix_project_submissions_student_id', table_name='project_submissions')
    op.drop_index('ix_project_submissions_project_id', table_name='project_submissions')
    op.drop_index('ix_project_submissions_domain_id', table_name='project_submissions')
    op.drop_index('ix_project_milestones_project_id', table_name='project_milestones')
    op.drop_index('ix_events_domain_id', table_name='events')
    op.drop_index('ix_events_created_by', table_name='events')
    op.drop_index('ix_curriculum_weeks_phase_id', table_name='curriculum_weeks')
    op.drop_index('ix_curriculum_weeks_domain_id', table_name='curriculum_weeks')
    op.drop_index('ix_curriculum_projects_phase_id', table_name='curriculum_projects')
    op.drop_index('ix_curriculum_projects_domain_id', table_name='curriculum_projects')
    op.drop_index('ix_curriculum_phases_domain_id', table_name='curriculum_phases')
    op.drop_index('ix_badges_status', table_name='badges')
    op.drop_index('ix_announcements_domain_id', table_name='announcements')

    # 4. Remove 5 Foreign Keys
    with op.batch_alter_table('events', schema=None) as batch_op:
        batch_op.drop_constraint('fk_events_created_by', type_='foreignkey')
        batch_op.drop_constraint('fk_events_domain_id', type_='foreignkey')

    with op.batch_alter_table('badges', schema=None) as batch_op:
        batch_op.alter_column('updated_at', existing_type=sa.TIMESTAMP(), server_default=None, existing_nullable=True)
        batch_op.drop_constraint('fk_badges_updated_by', type_='foreignkey')
        batch_op.drop_constraint('fk_badges_created_by', type_='foreignkey')

    with op.batch_alter_table('announcements', schema=None) as batch_op:
        batch_op.drop_constraint('fk_announcements_domain_id', type_='foreignkey')

    # 3. Drop 3 Unique Constraints & restore nullabilities
    with op.batch_alter_table('project_submissions', schema=None) as batch_op:
        batch_op.alter_column('submitted_at', existing_type=sa.DATETIME(), nullable=True)
        batch_op.alter_column('id', existing_type=sa.INTEGER(), nullable=True)

    with op.batch_alter_table('project_milestones', schema=None) as batch_op:
        batch_op.alter_column('created_at', existing_type=sa.DATETIME(), nullable=True)
        batch_op.alter_column('id', existing_type=sa.INTEGER(), nullable=True)

    with op.batch_alter_table('curriculum_projects', schema=None) as batch_op:
        batch_op.alter_column('updated_at', existing_type=sa.DATETIME(), nullable=True)
        batch_op.alter_column('created_at', existing_type=sa.DATETIME(), nullable=True)
        batch_op.alter_column('id', existing_type=sa.INTEGER(), nullable=True)

    with op.batch_alter_table('student_phase_progress', schema=None) as batch_op:
        batch_op.drop_constraint('uq_student_domain_phase', type_='unique')
        batch_op.alter_column('id', existing_type=sa.INTEGER(), nullable=True)

    with op.batch_alter_table('curriculum_weeks', schema=None) as batch_op:
        batch_op.drop_constraint('uq_domain_phase_week', type_='unique')
        batch_op.alter_column('updated_at', existing_type=sa.DATETIME(), nullable=True)
        batch_op.alter_column('created_at', existing_type=sa.DATETIME(), nullable=True)
        batch_op.alter_column('id', existing_type=sa.INTEGER(), nullable=True)

    with op.batch_alter_table('curriculum_phases', schema=None) as batch_op:
        batch_op.drop_constraint('uq_domain_phase_number', type_='unique')
        batch_op.alter_column('updated_at', existing_type=sa.DATETIME(), nullable=True)
        batch_op.alter_column('created_at', existing_type=sa.DATETIME(), nullable=True)
        batch_op.alter_column('id', existing_type=sa.INTEGER(), nullable=True)

    # 2. Revert tasks table
    with op.batch_alter_table('tasks', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_tasks_session_id'))
        batch_op.drop_index(batch_op.f('ix_tasks_domain_id'))
        batch_op.alter_column(
            'order_index',
            existing_type=sa.INTEGER(),
            nullable=True,
            server_default=sa.text('0')
        )
        batch_op.alter_column(
            'is_published',
            existing_type=sa.BOOLEAN(),
            nullable=True,
            server_default=sa.true()
        )

    # 1. Narrow users table
    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.alter_column(
            'account_status',
            existing_type=sa.Enum('pending', 'active', 'disabled', 'invitation_expired', name='accountstatus', native_enum=False, length=32),
            type_=sa.VARCHAR(length=18),
            existing_nullable=False
        )
        batch_op.alter_column(
            'role',
            existing_type=sa.Enum('super_admin', 'main_admin', 'domain_admin', 'student', name='userrole', native_enum=False, length=32),
            type_=sa.VARCHAR(length=7),
            existing_nullable=False
        )
