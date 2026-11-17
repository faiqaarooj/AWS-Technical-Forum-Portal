import React from 'react';

export const Input = ({
  label,
  error,
  icon: Icon,
  type = 'text',
  className = '',
  id,
  ...props
}) => {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  const labelColor = 'text-[#172B24]';
  const inputStyle = 'bg-white border-[#E5EBE7] text-[#172B24] placeholder-[#A7B2AA] hover:border-[#2F8052] focus:border-[#2F8052]';

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className={`block text-xs font-semibold mb-1.5 transition-colors ${labelColor}`}>
          {label}
        </label>
      )}
      <div className="relative rounded-lg">
        {Icon && (
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#64756B]">
            <Icon className="w-4 h-4" />
          </div>
        )}
        <input
          id={inputId}
          type={type}
          className={`w-full border text-sm rounded-lg transition-colors focus:outline-none focus:ring-1 focus:ring-[#2F8052] focus:border-[#2F8052] ${
            Icon ? 'pl-9' : 'pl-3.5'
          } pr-3.5 py-2.5 ${inputStyle} ${
            error ? 'border-red-500/60 focus:ring-red-500 focus:border-red-500' : ''
          } ${className}`}
          {...props}
        />
      </div>
      {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
    </div>
  );
};

export const Textarea = ({ label, error, className = '', id, rows = 3, ...props }) => {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  const labelColor = 'text-[#172B24]';
  const inputStyle = 'bg-white border-[#E5EBE7] text-[#172B24] placeholder-[#A7B2AA] hover:border-[#2F8052] focus:border-[#2F8052]';

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className={`block text-xs font-semibold mb-1.5 transition-colors ${labelColor}`}>
          {label}
        </label>
      )}
      <textarea
        id={inputId}
        rows={rows}
        className={`w-full border text-sm rounded-lg p-3 transition-colors focus:outline-none focus:ring-1 focus:ring-[#2F8052] focus:border-[#2F8052] ${inputStyle} ${
          error ? 'border-red-500/60 focus:ring-red-500' : ''
        } ${className}`}
        {...props}
      />
      {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
    </div>
  );
};

export const Select = ({ label, error, options = [], className = '', id, ...props }) => {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  const labelColor = 'text-[#172B24]';
  const inputStyle = 'bg-white border-[#E5EBE7] text-[#172B24] hover:border-[#2F8052] focus:border-[#2F8052]';
  const optionStyle = 'bg-white text-[#172B24]';

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className={`block text-xs font-semibold mb-1.5 transition-colors ${labelColor}`}>
          {label}
        </label>
      )}
      <select
        id={inputId}
        className={`w-full border text-sm rounded-lg px-3 py-2.5 transition-colors focus:outline-none focus:ring-1 focus:ring-[#2F8052] focus:border-[#2F8052] ${inputStyle} ${
          error ? 'border-red-500/60' : ''
        } ${className}`}
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} className={optionStyle}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
    </div>
  );
};

export default Input;
