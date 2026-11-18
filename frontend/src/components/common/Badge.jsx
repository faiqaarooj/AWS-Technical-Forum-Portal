import React from 'react';

export const Badge = ({ variant = 'default', children, className = '' }) => {
  const variants = {
    default: 'bg-[#F7FAF8] text-[#64756B] border-[#E5EBE7]',
    success: 'bg-[#E2F2E8] text-[#2F8052] border-[#2F8052]/30',
    warning: 'bg-amber-50 text-amber-800 border-amber-200',
    danger: 'bg-rose-50 text-rose-700 border-rose-200',
    gold: 'bg-amber-50 text-amber-800 border-amber-200',
    info: 'bg-sky-50 text-sky-800 border-sky-200',
    purple: 'bg-amber-50 text-amber-800 border-amber-200',
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
        variants[variant] || variants.default
      } ${className}`}
    >
      {children}
    </span>
  );
};

export const StatusBadge = ({ status }) => {
  const map = {
    active: { label: 'Active', variant: 'success' },
    pending: { label: 'Pending Activation', variant: 'warning' },
    disabled: { label: 'Deactivated', variant: 'danger' },
    invitation_expired: { label: 'Expired', variant: 'default' },

    // Tasks
    not_started: { label: 'Not Started', variant: 'default' },
    in_progress: { label: 'In Progress', variant: 'info' },
    submitted: { label: 'Submitted', variant: 'warning' },
    under_review: { label: 'Under Review', variant: 'purple' },
    revision_required: { label: 'Revision Required', variant: 'danger' },
    changes_requested: { label: 'Revision Required', variant: 'danger' },
    rejected: { label: 'Rejected', variant: 'danger' },
    approved: { label: 'Approved', variant: 'success' },
    overdue: { label: 'Overdue', variant: 'danger' },

    // Priority
    low: { label: 'Low', variant: 'default' },
    medium: { label: 'Medium', variant: 'info' },
    high: { label: 'High', variant: 'warning' },
    urgent: { label: 'Urgent', variant: 'danger' },
  };

  const current = map[status] || { label: status || 'Unknown', variant: 'default' };

  return <Badge variant={current.variant}>{current.label}</Badge>;
};

export default Badge;

