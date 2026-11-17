import React from 'react';

export const Card = ({ children, className = '', hover = false, onClick }) => {
  const hoverStyle = hover
    ? 'hover:border-[var(--border-accent)] hover:shadow-md cursor-pointer'
    : '';

  const sanitizedClassName = className
    .replace(/bg-\[#131d31\]/g, '')
    .replace(/border-\[#1f2d48\]/g, '')
    .replace(/bg-\[#0b1120\]/g, '')
    .replace(/bg-\[#18181b\]/g, '');

  return (
    <div
      onClick={onClick}
      style={{ boxShadow: 'var(--card-shadow)' }}
      className={`border border-[var(--border-color)] bg-[var(--surface-card)] text-[var(--text-primary)] rounded-xl p-5 transition-all duration-200 ${hoverStyle} ${sanitizedClassName}`}
    >
      {children}
    </div>
  );
};

export const CardHeader = ({ title, subtitle, action, className = '' }) => {
  return (
    <div className={`flex items-center justify-between pb-4 border-b border-[var(--border-subtle)] mb-4 ${className}`}>
      <div>
        <h3 className="text-base font-bold tracking-tight text-[var(--text-primary)]">{title}</h3>
        {subtitle && <p className="text-xs mt-0.5 text-[var(--text-secondary)]">{subtitle}</p>}
      </div>
      {action && <div>{action}</div>}
    </div>
  );
};

export default Card;
