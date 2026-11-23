"""download_tickets_table

Revision ID: 0003_download_tickets_table
Revises: 0002_reconcile_schema_architecture
Create Date: 2026-11-22 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0003_download_tickets_table'
down_revision: Union[str, None] = '0002_reconcile_schema_architecture'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'download_tickets',
        sa.Column('ticket_hash', sa.String(length=64), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('resource_type', sa.String(length=64), nullable=False),
        sa.Column('resource_id', sa.String(length=128), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('is_consumed', sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column('consumed_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('ticket_hash')
    )
    op.create_index('ix_download_tickets_ticket_hash', 'download_tickets', ['ticket_hash'], unique=False)
    op.create_index('ix_download_tickets_user_id', 'download_tickets', ['user_id'], unique=False)
    op.create_index('ix_download_tickets_expires_at', 'download_tickets', ['expires_at'], unique=False)
    op.create_index('ix_download_tickets_is_consumed', 'download_tickets', ['is_consumed'], unique=False)
    op.create_index('ix_dt_lookup', 'download_tickets', ['ticket_hash', 'is_consumed', 'expires_at'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_dt_lookup', table_name='download_tickets')
    op.drop_index('ix_download_tickets_is_consumed', table_name='download_tickets')
    op.drop_index('ix_download_tickets_expires_at', table_name='download_tickets')
    op.drop_index('ix_download_tickets_user_id', table_name='download_tickets')
    op.drop_index('ix_download_tickets_ticket_hash', table_name='download_tickets')
    op.drop_table('download_tickets')

