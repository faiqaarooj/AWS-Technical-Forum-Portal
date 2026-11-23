"""Alembic environment configuration for AWS SBGL-LGU Community Hub."""
import os
import sys
from logging.config import fileConfig
from sqlalchemy import engine_from_config, pool, DateTime, String, inspect
import sqlalchemy as sa
from alembic import context

backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from app.config import settings
from app.database import Base
import app.models

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata

REDUNDANT_PRIMARY_KEY_INDEXES = {
    'ix_curriculum_phases_id',
    'ix_curriculum_projects_id',
    'ix_curriculum_resources_id',
    'ix_curriculum_weeks_id',
    'ix_project_milestones_id',
    'ix_project_submissions_id',
    'ix_student_phase_progress_id',
}

def get_url() -> str:
    x_args = context.get_x_argument(as_dictionary=True)
    if 'db_url' in x_args:
        return x_args['db_url']
    if 'DATABASE_MIGRATION_URL' in os.environ and os.environ['DATABASE_MIGRATION_URL']:
        return os.environ['DATABASE_MIGRATION_URL']
    if getattr(settings, 'DATABASE_MIGRATION_URL', None):
        return settings.DATABASE_MIGRATION_URL
    if 'ALEMBIC_DB_URL' in os.environ:
        return os.environ['ALEMBIC_DB_URL']
    cfg_url = config.get_main_option("sqlalchemy.url")
    if cfg_url and not cfg_url.startswith("%"):
        return cfg_url
    db_url = settings.DATABASE_URL
    if db_url.startswith("sqlite:///./"):
        rel_file = db_url.replace("sqlite:///./", "")
        abs_db_path = os.path.join(backend_dir, rel_file)
        return f"sqlite:///{abs_db_path}"
    return db_url

def compare_server_default(context, inspected_column, metadata_column, inspected_default, metadata_default, rendered_metadata_default):
    if inspected_default == rendered_metadata_default:
        return False
    insp = str(inspected_default).strip("()").strip("'").strip('"') if inspected_default is not None else None
    rend = str(rendered_metadata_default).strip("()").strip("'").strip('"') if rendered_metadata_default is not None else None
    if insp == rend:
        return False
    if insp in ('1', 'true', 'True') and rend in ('1', 'true', 'True'):
        return False
    if insp in ('0', 'false', 'False') and rend in ('0', 'false', 'False'):
        return False
    if insp and ('CURRENT_TIMESTAMP' in insp or 'now' in insp):
        if (rend and ('CURRENT_TIMESTAMP' in rend or 'now' in rend)) or (
            metadata_column.default is not None and 'now' in str(getattr(metadata_column.default, 'arg', '')).lower()
        ):
            return False
    if metadata_default is None and metadata_column.default is not None:
        py_val = metadata_column.default.arg
        if hasattr(py_val, 'value'):
            py_val = py_val.value
        elif callable(py_val):
            try:
                py_val = py_val(None)
            except TypeError:
                try:
                    py_val = py_val()
                except Exception:
                    pass
        if py_val is True and insp in ('1', 'true'):
            return False
        if py_val is False and insp in ('0', 'false'):
            return False
        if isinstance(py_val, (int, str)) and str(py_val) == str(insp):
            return False
        if (py_val == [] or py_val is list) and insp in ('[]', '"[]"', '[]'):
            return False
        if 'now' in str(py_val).lower() and insp and ('CURRENT_TIMESTAMP' in insp or 'now' in insp):
            return False
    if insp in ('[]', '"[]"') and (rend in ('[]', '"[]"', 'None', None)):
        if metadata_column.default is not None:
            arg = getattr(metadata_column.default, 'arg', None)
            if arg in ([], '[]', list):
                return False
            if callable(arg):
                try:
                    val = arg(None)
                    if val == []:
                        return False
                except Exception:
                    pass
    return None

def compare_type(context, inspected_column, metadata_column, inspected_type, metadata_type):
    if isinstance(inspected_type, (DateTime, sa.TIMESTAMP)) and isinstance(metadata_type, (DateTime, sa.TIMESTAMP)):
        return False
    if isinstance(metadata_type, (sa.Enum, String)) and isinstance(inspected_type, (sa.Enum, String)):
        return False
    return None

_reflected_fks_cache = {}

def _get_db_fks_for_table(bind, table_name):
    if not bind:
        return set()
    cache_key = (id(bind), table_name)
    if cache_key not in _reflected_fks_cache:
        try:
            insp = inspect(bind)
            fks = insp.get_foreign_keys(table_name)
            fk_sigs = set()
            for fk in fks:
                src_cols = tuple(fk.get('constrained_columns') or [])
                ref_tbl = fk.get('referred_table')
                ref_cols = tuple(fk.get('referred_columns') or [])
                fk_sigs.add((src_cols, ref_tbl, ref_cols))
            _reflected_fks_cache[cache_key] = fk_sigs
        except Exception:
            _reflected_fks_cache[cache_key] = set()
    return _reflected_fks_cache[cache_key]

def _get_metadata_fks_for_table(table_name):
    t = target_metadata.tables.get(table_name)
    if t is None:
        return set()
    sigs = set()
    for fk in t.foreign_key_constraints:
        src_cols = tuple(c.name for c in fk.columns)
        ref_tbl = fk.referred_table.name if fk.referred_table is not None else None
        if ref_tbl is None and hasattr(fk, 'elements') and fk.elements:
            try:
                ref_tbl = fk.elements[0].column.table.name
            except Exception:
                pass
        try:
            ref_cols = tuple(el.column.name for el in fk.elements)
        except Exception:
            ref_cols = tuple(getattr(el, 'target_fullname', '').split('.')[-1] for el in fk.elements)
        sigs.add((src_cols, ref_tbl, ref_cols))
    return sigs

def include_object(object, name, type_, reflected, compare_to):
    """Filter suppressing redundant SQLite primary-key indexes while enforcing foreign key drift detection.

    Suppresses false-positive drift caused by SQLite's lack of constraint naming and
    inability to reflect inline referential actions, while accurately detecting genuinely
    missing, extra, or mismatched foreign keys.
    """
    # Suppress redundant secondary indexes on SQLite INTEGER PRIMARY KEY
    if type_ == "index" and name in REDUNDANT_PRIMARY_KEY_INDEXES:
        return False

    if type_ == "foreign_key_constraint":
        tbl_name = getattr(getattr(object, "table", None), "name", None) or getattr(getattr(object, "parent", None), "name", None)
        if not tbl_name:
            return True

        src_cols = tuple(c.name for c in object.columns) if hasattr(object, "columns") else ()
        ref_tbl = (
            object.referred_table.name
            if hasattr(object, "referred_table") and object.referred_table is not None
            else None
        )
        if ref_tbl is None and hasattr(object, "elements") and object.elements:
            try:
                ref_tbl = object.elements[0].column.table.name
            except Exception:
                pass

        try:
            ref_cols = tuple(el.column.name for el in object.elements) if hasattr(object, "elements") else ()
        except Exception:
            ref_cols = tuple(getattr(el, "target_fullname", "").split(".")[-1] for el in getattr(object, "elements", []))

        sig = (src_cols, ref_tbl, ref_cols)

        if reflected:
            # Check if this reflected FK actually exists in metadata
            meta_sigs = _get_metadata_fks_for_table(tbl_name)
            if sig in meta_sigs:
                return False  # Match found: suppress false-positive drop from SQLite naming/option artifact
            return True  # Genuinely extraneous FK in DB: allow drop
        else:
            # Check if this metadata FK actually exists in the reflected DB
            try:
                bind = context.get_bind()
                db_sigs = _get_db_fks_for_table(bind, tbl_name)
                if sig in db_sigs:
                    return False  # Match found: suppress false-positive recreate
            except Exception:
                pass
            return True  # Genuinely missing FK in DB: allow create

    return True

def run_migrations_offline() -> None:
    url = get_url()
    is_sqlite = url.startswith("sqlite")
    context_kwargs = {
        "url": url,
        "target_metadata": target_metadata,
        "literal_binds": True,
        "dialect_opts": {"paramstyle": "named"},
        "compare_type": compare_type,
        "compare_server_default": compare_server_default,
        "include_object": include_object,
    }
    if is_sqlite:
        context_kwargs["render_as_batch"] = True
    context.configure(**context_kwargs)
    with context.begin_transaction():
        context.run_migrations()

def run_migrations_online() -> None:
    url = get_url()
    is_sqlite = url.startswith("sqlite")
    configuration = config.get_section(config.config_ini_section, {})
    configuration["sqlalchemy.url"] = url
    connect_args = {}
    if is_sqlite:
        connect_args["check_same_thread"] = False
    connectable = engine_from_config(
        configuration,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
        connect_args=connect_args,
    )
    with connectable.connect() as connection:
        dialect_name = connection.dialect.name
        context_kwargs = {
            "connection": connection,
            "target_metadata": target_metadata,
            "compare_type": compare_type,
            "compare_server_default": compare_server_default,
            "include_object": include_object,
        }
        if dialect_name == "sqlite":
            context_kwargs["render_as_batch"] = True
        context.configure(**context_kwargs)
        with context.begin_transaction():
            context.run_migrations()

if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
