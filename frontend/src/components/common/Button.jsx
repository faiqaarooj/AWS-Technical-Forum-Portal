import React from 'react';

export const Button = ({
  children,
  variant = 'primary', // 'primary', 'secondary', 'danger', 'ghost', 'outline'
  size = 'md',        // 'sm', 'md', 'lg'
  isLoading = false,
  disabled = false,
  className = '',
  icon: Icon,
  type = 'button',
  onClick,
  ...props
}) => {
  const baseStyles =
    'inline-flex items-center justify-center font-semibold rounded-lg transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/40 disabled:opacity-50 disabled:cursor-not-allowed select-none active:scale-[0.98]';

  const variants = {
    primary:
      'border border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-accent-contrast)] font-bold hover:bg-[var(--color-accent-hover)] shadow-xs',
    secondary:
      'border border-[var(--border-color)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] hover:border-[var(--border-accent)] font-semibold',
    outline:
      'border border-[var(--border-color)] bg-transparent text-[var(--text-primary)] hover:bg-[var(--color-accent-light)] hover:text-[var(--color-accent-text)] hover:border-[var(--border-accent)]',
    danger:
      'border border-red-400/30 bg-[var(--status-danger-bg)] text-[var(--status-danger-text)] hover:opacity-90 font-semibold',
    ghost:
      'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]',
  };

  const sizes = {
    sm: 'min-h-9 text-xs px-3 py-1.5 gap-1.5',
    md: 'min-h-10 text-xs px-4 py-2 gap-2',
    lg: 'min-h-11 text-sm px-5 py-2.5 gap-2.5',
  };

  return (
    <button
      type={type}
      disabled={disabled || isLoading}
      onClick={onClick}
      className={`${baseStyles} ${variants[variant] || variants.primary} ${sizes[size] || sizes.md} ${className}`}
      {...props}
    >
      {isLoading ? (
        <span className="inline-block w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin mr-1" />
      ) : Icon ? (
        <Icon className="w-3.5 h-3.5 shrink-0" />
      ) : null}
      {children}
    </button>
  );
};

export default Button;
