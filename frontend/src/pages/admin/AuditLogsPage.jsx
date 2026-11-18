import React, { useState, useEffect, useCallback } from 'react';
import { auditLogsAPI } from '../../services/api';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import { LoadingSpinner } from '../../components/common/StatCard';
import {
  AdminPageHeading,
  AdminStatusPill,
  AdminSectionCard,
  AdminEmptyState,
} from '../../components/admin/AdminUI';
import {
  ClipboardList,
  Search,
  RefreshCw,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import toast from 'react-hot-toast';

const ENTITY_OPTIONS = [
  { value: '', label: 'All Entities' },
  { value: 'user', label: 'User / Admin' },
  { value: 'domain_membership', label: 'Domain Membership' },
  { value: 'student_badge', label: 'Badges' },
  { value: 'submission', label: 'Submissions' },
  { value: 'learning_session', label: 'Sessions' },
  { value: 'system_setting', label: 'System Settings' },
  { value: 'email_log', label: 'Email Logs' },
];

export const AuditLogsPage = () => {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [actionFilter, setActionFilter] = useState('');
  const [entityFilter, setEntityFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const fetchLogs = useCallback(async () => {
    try {
      setLoading(true);
      const res = await auditLogsAPI.list({
        page,
        page_size: 20,
        action: actionFilter.trim() || undefined,
        entity_type: entityFilter || undefined,
      });
      setItems(res.data?.items || []);
      setTotal(res.data?.total || 0);
      setTotalPages(Math.max(1, res.data?.total_pages || 1));
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load audit logs');
    } finally {
      setLoading(false);
    }
  }, [page, actionFilter, entityFilter]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const formatDetails = (details) => {
    if (!details || typeof details !== 'object') return null;
    const entries = Object.entries(details).filter(([, v]) => v !== null && v !== undefined && v !== '');
    if (entries.length === 0) return null;
    return entries
      .slice(0, 4)
      .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
      .join(' · ');
  };

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title="Audit Logs"
        subtitle="Immutable, read-only trail of privileged administrative operations"
      />

      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full space-y-6">
        <AdminPageHeading
          eyebrow="Super Admin Governance"
          title="System Audit Trail"
          description="Read-only record of role changes, domain assignments, account status actions, badge issuances, and global settings updates."
          actions={
            <Button variant="secondary" size="sm" icon={RefreshCw} onClick={fetchLogs}>
              Refresh
            </Button>
          }
        />

        <div className="flex items-center gap-2 rounded-xl border border-[#C6E2D1] bg-[#E2F2E8]/60 px-4 py-2.5 text-xs text-[#276B45]">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            Audit logs are append-only and restricted to <strong>Super Admin</strong> accounts. Records cannot be modified or deleted.
          </span>
        </div>

        <AdminSectionCard
          eyebrow="Recorded Events"
          title={`Audit Entries (${total})`}
          subtitle="Filter by action keyword or entity type."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#7A8B82] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={actionFilter}
                  onChange={(e) => {
                    setActionFilter(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Filter by action..."
                  className="h-9 w-44 sm:w-52 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] pl-8 pr-3 text-xs text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                />
              </div>
              <select
                value={entityFilter}
                onChange={(e) => {
                  setEntityFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by entity type"
                className="h-9 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
              >
                {ENTITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          }
        >
          {loading ? (
            <LoadingSpinner text="Loading audit logs..." />
          ) : items.length === 0 ? (
            <AdminEmptyState
              icon={ClipboardList}
              title="No audit events match your filter"
              description="Privileged actions such as role updates, enrollments, and badge awards will appear here automatically."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E5EBE7] text-[10px] font-extrabold uppercase tracking-wider text-[#64756B]">
                      <th className="py-2.5 pr-3">Timestamp</th>
                      <th className="py-2.5 px-3">Actor</th>
                      <th className="py-2.5 px-3">Action</th>
                      <th className="py-2.5 px-3">Entity</th>
                      <th className="py-2.5 pl-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF1EE] text-xs">
                    {items.map((log) => (
                      <tr key={log.id} className="hover:bg-[#F7FAF8] transition-colors">
                        <td className="py-3 pr-3 whitespace-nowrap text-[11px] text-[#64756B]">
                          {log.timestamp ? new Date(log.timestamp).toLocaleString() : '—'}
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-bold text-[#172B24]">{log.actor_name || 'System'}</p>
                          <p className="text-[10px] text-[#64756B]">
                            {log.actor_email || 'system'}
                            {log.actor_role ? ` · ${log.actor_role}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-3">
                          <AdminStatusPill tone="neutral">{log.action}</AdminStatusPill>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-[11px] font-semibold text-[#52635A]">
                          {log.entity_type}
                          {log.entity_id !== null && log.entity_id !== undefined ? ` #${log.entity_id}` : ''}
                        </td>
                        <td className="py-3 pl-3 text-[11px] text-[#64756B] max-w-md truncate">
                          {formatDetails(log.details) || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="mt-4 pt-3 border-t border-[#EDF1EE] flex items-center justify-between text-xs text-[#64756B]">
                  <span>
                    Page <strong className="text-[#172B24]">{page}</strong> of{' '}
                    <strong className="text-[#172B24]">{totalPages}</strong> ({total} entries)
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={ChevronLeft}
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={ChevronRight}
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </AdminSectionCard>
      </div>
    </div>
  );
};

export default AuditLogsPage;

