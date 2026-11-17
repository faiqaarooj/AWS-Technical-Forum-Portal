import React from 'react';

export const Card = ({ children, className = '', hover = false, onClick }) => {
  const themeStyle = 'bg-white border-[#E5EBE7] text-[#172B24] shadow-xs';
  const hoverStyle = hover
    ? 'hover:border-[#2F8052]/40 hover:shadow-md cursor-pointer'
    : '';

  const sanitizedClassName = className
    .replace(/bg-\[#131d31\]/g, '')
    .replace(/border-\[#1f2d48\]/g, '')
    .replace(/bg-\[#0b1120\]/g, '')
    .replace(/bg-\[#18181b\]/g, '');

  return (
    <div
      onClick={onClick}
      className={`border rounded-2xl p-5 transition-all duration-200 ${themeStyle} ${hoverStyle} ${sanitizedClassName}`}
    >
      {children}
    </div>
  );
};

export const CardHeader = ({ title, subtitle, action, className = '' }) => {
  return (
    <div className={`flex items-center justify-between pb-4 border-b border-[#E5EBE7] mb-4 ${className}`}>
      <div>
        <h3 className="text-base font-bold tracking-tight text-[#172B24]">{title}</h3>
        {subtitle && <p className="text-xs mt-0.5 text-[#64756B]">{subtitle}</p>}
      </div>
      {action && <div>{action}</div>}
    </div>
  );
};

export default Card;
