import React from 'react';

export const StatCard = ({ title, value, icon: Icon, trend, subtitle, color = 'green' }) => {
  const colors = {
    gold: 'text-[#2F8052] bg-[#E2F2E8] border-[#E5EBE7]',
    green: 'text-[#2F8052] bg-[#E2F2E8] border-[#E5EBE7]',
    blue: 'text-sky-700 bg-sky-50 border-sky-200',
    red: 'text-rose-700 bg-rose-50 border-rose-200',
  };

  const cardBg = 'bg-white border-[#E5EBE7] shadow-xs hover:border-[#2F8052]/40';

  return (
    <div className={`border rounded-2xl p-5 transition-all ${cardBg}`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-[#64756B]">
          {title}
        </span>
        {Icon && (
          <div className={`p-2 rounded-xl border ${colors[color] || colors.green}`}>
            <Icon className="w-4 h-4" />
          </div>
        )}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-2xl font-extrabold tracking-tight text-[#172B24]">
          {value}
        </span>
        {trend && <span className="text-xs text-[#2F8052] font-semibold">{trend}</span>}
      </div>
      {subtitle && (
        <p className="text-xs mt-1 text-[#64756B]">
          {subtitle}
        </p>
      )}
    </div>
  );
};

export const Modal = ({ isOpen, onClose, title, children, maxWidth = 'max-w-lg' }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className={`border border-[#E5EBE7] rounded-2xl w-full ${maxWidth} p-4 sm:p-6 relative my-auto max-h-[90vh] flex flex-col bg-white text-[#172B24] shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 sm:pb-4 border-b border-[#E5EBE7] mb-4 shrink-0">
          <h3 className="text-base sm:text-lg font-bold truncate pr-2 text-[#172B24]">{title}</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg transition-colors text-[#64756B] hover:text-[#172B24] hover:bg-[#F7FAF8]"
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
};

export const LoadingSpinner = ({ text = 'Loading data...' }) => {
  return (
    <div className="flex flex-col items-center justify-center py-12 gap-3">
      <div className="w-8 h-8 border-2 rounded-full animate-spin border-[#E2F2E8] border-t-[#2F8052]" />
      <span className="text-xs font-medium text-[#64756B]">{text}</span>
    </div>
  );
};

export const EmptyState = ({ title, message, icon: Icon, action }) => {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center border border-dashed border-[#E5EBE7] bg-white text-[#172B24] rounded-2xl">
      {Icon && (
        <div className="w-12 h-12 rounded-2xl flex items-center justify-center mb-4 bg-[#E2F2E8] border border-[#E5EBE7] text-[#2F8052]">
          <Icon className="w-6 h-6" />
        </div>
      )}
      <h4 className="text-base font-bold text-[#172B24]">{title}</h4>
      <p className="text-xs max-w-sm mt-1 mb-5 text-[#64756B]">{message}</p>
      {action}
    </div>
  );
};

export default StatCard;
