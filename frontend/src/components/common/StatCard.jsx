import React from 'react';
import { createPortal } from 'react-dom';

export const StatCard = ({ title, value, icon: Icon, trend, subtitle }) => {
  return (
    <div
      style={{ boxShadow: 'var(--card-shadow)' }}
      className="border border-[var(--border-color)] bg-[var(--surface-card)] rounded-xl p-4 transition-all hover:border-[var(--border-accent)]"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
          {title}
        </span>
        {Icon && (
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--color-accent-light)] text-[var(--color-accent-text)]">
            <Icon className="w-4 h-4" />
          </div>
        )}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <strong className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          {value}
        </strong>
        {trend && <span className="text-xs text-[var(--color-accent-text)] font-semibold">{trend}</span>}
      </div>
      {subtitle && (
        <p className="text-[10px] mt-1 text-[var(--text-muted)]">
          {subtitle}
        </p>
      )}
    </div>
  );
};

export const Modal = ({ isOpen, onClose, title, children, maxWidth = 'max-w-lg' }) => {
  if (!isOpen) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-white/30 backdrop-blur-md animate-in fade-in duration-150 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className={`border border-white/80 rounded-2xl w-full ${maxWidth} p-5 sm:p-6 relative my-auto max-h-[90vh] flex flex-col bg-white/95 backdrop-blur-xl text-[#172B24] shadow-[0_24px_64px_rgba(15,23,42,0.18)] ring-1 ring-slate-900/5`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3.5 border-b border-slate-200/70 mb-4 shrink-0">
          <h3 className="text-base sm:text-lg font-extrabold tracking-tight truncate pr-2 text-[#172B24]">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg border border-[#E5EBE7] text-[#64756B] hover:text-[#172B24] hover:bg-[#F7FAF8] transition-colors"
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>
        <div className="overflow-y-auto flex-1 pr-1">
          {children}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
};

export const LoadingSpinner = ({ text = 'Loading data...' }) => {
  return (
    <div className="flex flex-col items-center justify-center py-12 gap-3">
      <div className="w-8 h-8 border-2 rounded-full animate-spin border-[var(--color-accent-light)] border-t-[var(--color-accent)]" />
      <span className="text-xs font-medium text-[var(--text-secondary)]">{text}</span>
    </div>
  );
};

export const EmptyState = ({ title, message, icon: Icon, action }) => {
  return (
    <div className="flex flex-col items-center justify-center py-14 px-4 text-center border border-dashed border-[var(--border-color)] bg-[var(--surface-card)] text-[var(--text-primary)] rounded-xl">
      {Icon && (
        <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-4 bg-[var(--color-accent-light)] text-[var(--color-accent-text)]">
          <Icon className="w-6 h-6" />
        </div>
      )}
      <h4 className="text-sm font-bold text-[var(--text-primary)]">{title}</h4>
      <p className="text-xs max-w-sm mt-1 mb-5 text-[var(--text-secondary)]">{message}</p>
      {action}
    </div>
  );
};

export default StatCard;
