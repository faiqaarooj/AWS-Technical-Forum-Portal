import React from 'react';
import { Plus } from 'lucide-react';
import Button from './Button';

/**
 * Strips repeated numeric/label prefixes like "Phase 1: Phase 1: Title" -> "Title".
 */
export const cleanPrefix = (rawTitle, prefix) => {
  if (!rawTitle) return '';
  const regex = new RegExp(`^${prefix}\\s*\\d*\\s*[:\\-—]?\\s*`, 'i');
  const cleaned = String(rawTitle).replace(regex, '').trim();
  return cleaned || String(rawTitle);
};

export const PageHeading = ({ eyebrow, title, description, actions, className = '' }) => (
  <div className={`mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end ${className}`}>
    <div className="min-w-0">
      {eyebrow && (
        <span className="block text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--color-accent-text)]">
          {eyebrow}
        </span>
      )}
      <h1 className="mb-1 mt-1.5 text-2xl font-extrabold tracking-[-0.03em] text-[var(--text-primary)] md:text-3xl">
        {title}
      </h1>
      {description && (
        <p className="mb-0 max-w-2xl text-xs leading-5 text-[var(--text-secondary)]">
          {description}
        </p>
      )}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

export const MetricCard = ({ label, value, note, icon: Icon }) => (
  <div
    className="rounded-xl border border-[var(--border-color)] bg-[var(--surface-card)] p-4 transition-colors"
    style={{ boxShadow: 'var(--card-shadow)' }}
  >
    <div className="flex items-start justify-between gap-2">
      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">{label}</span>
      {Icon && (
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--color-accent-light)] text-[var(--color-accent-text)]">
          <Icon className="h-4 w-4" />
        </span>
      )}
    </div>
    <strong className="mt-3 block text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
      {value}
    </strong>
    {note && <span className="mt-1 block text-[10px] text-[var(--text-muted)]">{note}</span>}
  </div>
);

export const StatusPill = ({ children, tone: explicitTone }) => {
  const text = String(children || '');
  let styleObj;

  if (
    explicitTone === 'success' ||
    (!explicitTone && /published|active|completed|approved|eligible/i.test(text))
  ) {
    styleObj = { backgroundColor: 'var(--status-success-bg)', color: 'var(--status-success-text)' };
  } else if (
    explicitTone === 'danger' ||
    (!explicitTone && /attention|archived|revoked|rejected|overdue|changes|revision/i.test(text))
  ) {
    styleObj = { backgroundColor: 'var(--status-danger-bg)', color: 'var(--status-danger-text)' };
  } else if (
    explicitTone === 'warning' ||
    (!explicitTone && /draft|pending|progress|review|submitted/i.test(text))
  ) {
    styleObj = { backgroundColor: 'var(--status-warning-bg)', color: 'var(--status-warning-text)' };
  } else {
    styleObj = { backgroundColor: 'var(--status-neutral-bg)', color: 'var(--status-neutral-text)' };
  }

  return (
    <span
      style={styleObj}
      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold whitespace-nowrap"
    >
      {children}
    </span>
  );
};

export const ActionIcon = ({ icon: Icon, label, onClick, danger = false, disabled = false }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    disabled={disabled}
    onClick={onClick}
    className={`grid h-8 w-8 place-items-center rounded-lg border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
      danger
        ? 'border-[var(--border-color)] text-[var(--text-secondary)] hover:border-red-400/50 hover:bg-red-500/10 hover:text-red-500'
        : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:border-[var(--border-accent)] hover:bg-[var(--color-accent-light)] hover:text-[var(--color-accent-text)]'
    }`}
  >
    {Icon && <Icon className="h-3.5 w-3.5" />}
  </button>
);

export const SmallStat = ({ value, label }) => (
  <div>
    <strong className="block text-sm font-extrabold text-[var(--text-primary)]">{value}</strong>
    <span className="text-[10px] text-[var(--text-muted)]">{label}</span>
  </div>
);

export const InfoRow = ({ label, value }) => (
  <div className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] py-2.5 text-xs last:border-b-0">
    <span className="text-[var(--text-secondary)]">{label}</span>
    <strong className="text-right font-semibold text-[var(--text-primary)] truncate max-w-[65%]">
      {value}
    </strong>
  </div>
);

export const ProgressBar = ({ value = 0, large = false }) => {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  return (
    <div className="flex items-center gap-2">
      <div
        className={`flex-1 overflow-hidden rounded-full bg-[var(--border-color)] ${
          large ? 'h-2.5' : 'h-1.5'
        }`}
      >
        <div
          className="h-full rounded-full bg-[var(--color-accent)] transition-all duration-300"
          style={{ width: `${clamped}%` }}
        />
      </div>
      <strong className="text-[10px] font-bold text-[var(--text-primary)] w-8 text-right">
        {clamped}%
      </strong>
    </div>
  );
};

export const DataTable = ({ headers, children, minWidth = 'min-w-[780px]' }) => (
  <div
    className="overflow-x-auto rounded-xl border border-[var(--border-color)] bg-[var(--surface-card)]"
    style={{ boxShadow: 'var(--card-shadow)' }}
  >
    <table className={`w-full ${minWidth} text-left border-collapse`}>
      <thead>
        <tr className="bg-[var(--table-header-bg)] border-b border-[var(--border-color)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
          {headers.map((header, idx) => (
            <th key={`${header}-${idx}`} className="px-4 py-3 whitespace-nowrap">
              {header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--border-subtle)]">{children}</tbody>
    </table>
  </div>
);

export const ListRow = ({ icon: Icon, title, subtitle, meta, status, actions }) => (
  <div className="flex items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5 transition-colors hover:border-[var(--border-accent)]">
    {Icon && (
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[var(--color-accent-light)] text-[var(--color-accent-text)]">
        <Icon className="h-4 w-4" />
      </span>
    )}
    <div className="min-w-0 flex-1">
      <strong className="block truncate text-xs font-bold text-[var(--text-primary)]">{title}</strong>
      {subtitle && (
        <p className="mb-0 mt-0.5 line-clamp-1 text-[11px] text-[var(--text-secondary)]">
          {subtitle}
        </p>
      )}
    </div>
    {meta && (
      <span className="hidden text-[11px] text-[var(--text-muted)] md:block whitespace-nowrap">
        {meta}
      </span>
    )}
    {status && <StatusPill>{status}</StatusPill>}
    {actions && <div className="flex items-center gap-1 shrink-0">{actions}</div>}
  </div>
);

export const EmptyPanel = ({ icon: Icon, title, text, actionLabel, onAction }) => (
  <div className="rounded-xl border border-dashed border-[var(--border-color)] bg-[var(--surface-card)] px-6 py-12 text-center">
    {Icon && (
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-[var(--color-accent-light)] text-[var(--color-accent-text)]">
        <Icon className="h-5 w-5" />
      </span>
    )}
    <h3 className="mb-1 mt-4 text-sm font-bold text-[var(--text-primary)]">{title}</h3>
    <p className="mx-auto mb-4 max-w-md text-xs leading-5 text-[var(--text-secondary)]">{text}</p>
    {actionLabel && onAction && (
      <Button variant="primary" size="sm" icon={Plus} onClick={onAction}>
        {actionLabel}
      </Button>
    )}
  </div>
);

export const SectionList = ({ title, actionLabel, onAction, empty, emptyText, emptyIcon, children }) => (
  <div>
    <div className="mb-3 flex items-center justify-between gap-3">
      <h3 className="text-sm font-bold text-[var(--text-primary)]">{title}</h3>
      {actionLabel && onAction && (
        <Button variant="primary" size="sm" icon={Plus} onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
    {empty ? (
      <EmptyPanel
        icon={emptyIcon}
        title="Nothing here yet"
        text={emptyText}
        actionLabel={actionLabel}
        onAction={onAction}
      />
    ) : (
      <div className="grid gap-2.5">{children}</div>
    )}
  </div>
);

export const FormSection = ({ title, description, children }) => (
  <section className="border-b border-[var(--border-subtle)] p-5 last:border-b-0">
    <div className="mb-4">
      <h3 className="mb-0.5 text-sm font-bold text-[var(--text-primary)]">{title}</h3>
      {description && <p className="mb-0 text-[11px] text-[var(--text-secondary)]">{description}</p>}
    </div>
    {children}
  </section>
);

