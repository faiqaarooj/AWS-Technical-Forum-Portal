import React from 'react';

export const AdminPageHeading = ({ eyebrow, title, description, actions }) => (
  <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end">
    <div className="min-w-0">
      {eyebrow && (
        <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#2F8052]">
          {eyebrow}
        </span>
      )}
      <h1 className="mb-1 mt-1.5 font-['Manrope'] text-2xl font-extrabold tracking-[-0.03em] text-[#172B24] md:text-[28px]">
        {title}
      </h1>
      {description && (
        <p className="mb-0 max-w-2xl text-xs leading-5 text-[#64756B]">{description}</p>
      )}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

export const AdminMetricCard = ({ label, value, note, icon: Icon, onClick, accent = 'forest' }) => {
  const iconTone =
    accent === 'amber'
      ? 'bg-amber-50 text-amber-700'
      : accent === 'rose'
        ? 'bg-rose-50 text-rose-700'
        : accent === 'sky'
          ? 'bg-sky-50 text-sky-700'
          : 'bg-[#E2F2E8] text-[#2F8052]';

  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`w-full rounded-xl border border-[#E5EBE7] bg-white p-4 text-left shadow-[0_5px_18px_rgba(32,70,49,0.03)] transition-all ${
        onClick ? 'cursor-pointer hover:border-[#BFD9C8] hover:shadow-[0_8px_22px_rgba(32,70,49,0.06)]' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-semibold text-[#64756B]">{label}</span>
        {Icon && (
          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${iconTone}`}>
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <strong className="mt-3 block font-['Manrope'] text-2xl font-extrabold tracking-tight text-[#172B24]">
        {value}
      </strong>
      {note && <span className="mt-1 block text-[11px] text-[#7A8B82]">{note}</span>}
    </Wrapper>
  );
};

export const AdminStatusPill = ({ children, tone }) => {
  const text = String(children || '');
  const resolved =
    tone ||
    (/published|active|approved|completed/i.test(text)
      ? 'success'
      : /overdue|rejected|revoked|disabled|archived|danger|attention/i.test(text)
        ? 'danger'
        : /draft|pending|revision|changes|due soon|progress|submitted/i.test(text)
          ? 'warning'
          : 'neutral');

  const classes =
    resolved === 'success'
      ? 'bg-[#E2F2E8] text-[#276B45]'
      : resolved === 'danger'
        ? 'bg-rose-50 text-rose-700'
        : resolved === 'warning'
          ? 'bg-amber-50 text-amber-800'
          : 'bg-slate-100 text-slate-600';

  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${classes}`}>
      {children}
    </span>
  );
};

export const AdminSectionCard = ({ eyebrow, title, subtitle, action, children, className = '' }) => (
  <section
    className={`rounded-xl border border-[#E5EBE7] bg-white p-5 shadow-[0_5px_18px_rgba(32,70,49,0.03)] ${className}`}
  >
    {(eyebrow || title || subtitle || action) && (
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {eyebrow && (
            <span className="block text-[9px] font-extrabold uppercase tracking-[0.14em] text-[#2F8052]">
              {eyebrow}
            </span>
          )}
          {title && (
            <h2 className="mt-0.5 font-['Manrope'] text-base font-extrabold text-[#172B24]">
              {title}
            </h2>
          )}
          {subtitle && <p className="mt-0.5 text-xs text-[#64756B]">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    )}
    {children}
  </section>
);

export const AdminEmptyState = ({ icon: Icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D7E2DB] bg-[#F7FAF8] px-6 py-10 text-center">
    {Icon && (
      <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-[#E2F2E8] text-[#2F8052]">
        <Icon className="h-5 w-5" />
      </div>
    )}
    <h3 className="text-sm font-bold text-[#172B24]">{title}</h3>
    {description && <p className="mt-1 max-w-md text-xs leading-5 text-[#64756B]">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

