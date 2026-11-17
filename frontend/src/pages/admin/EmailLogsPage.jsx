import React, { useState, useEffect } from 'react';
import { emailLogsAPI } from '../../services/api';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import Input, { Select } from '../../components/common/Input';
import { Card } from '../../components/common/Card';
import { StatusBadge } from '../../components/common/Badge';
import { StatCard, Modal, LoadingSpinner, EmptyState } from '../../components/common/StatCard';
import {
  Mail,
  Send,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertCircle,
  Clock,
  RotateCw,
  Eye,
  Server,
  ShieldCheck,
  FileText,
} from 'lucide-react';
import toast from 'react-hot-toast';

export const EmailLogsPage = () => {
  const [logs, setLogs] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Modals
  const [isTestModalOpen, setIsTestModalOpen] = useState(false);
  const [testSending, setTestSending] = useState(false);
  const [testForm, setTestForm] = useState({
    recipient_email: '',
    event_type: 'domain_enrollment',
    recipient_name: 'Student Builder',
  });

  const [previewLog, setPreviewLog] = useState(null);
  const [retryingId, setRetryingId] = useState(null);

  const fetchLogs = async () => {
    setLoading(true);
    try {
      const res = await emailLogsAPI.list({
        search: search || undefined,
        status: statusFilter || undefined,
        page,
        page_size: 20,
      });
      setLogs(res.data.items || []);
      setTotalPages(res.data.total_pages || 1);
    } catch {
      toast.error('Failed to load email logs');
    } finally {
      setLoading(false);
    }
  };

  const fetchStats = async () => {
    try {
      const res = await emailLogsAPI.getStats();
      setStats(res.data);
    } catch {
      console.error('Failed to load email stats');
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  useEffect(() => {
    fetchLogs();
  }, [search, statusFilter, page]);

  const handleRetry = async (logId) => {
    setRetryingId(logId);
    try {
      const res = await emailLogsAPI.retry(logId);
      toast.success(res.data.message || 'Email retried');
      fetchLogs();
      fetchStats();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to retry email delivery');
    } finally {
      setRetryingId(null);
    }
  };

  const handleTestSend = async (e) => {
    e.preventDefault();
    if (!testForm.recipient_email) {
      toast.error('Recipient email is required');
      return;
    }

    setTestSending(true);
    try {
      const res = await emailLogsAPI.testSend(testForm);
      toast.success(res.data.message || 'Test email dispatched');
      setIsTestModalOpen(false);
      fetchLogs();
      fetchStats();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to send test email');
    } finally {
      setTestSending(false);
    }
  };

  const getStatusBadge = (statusStr) => {
    switch (statusStr) {
      case 'sent':
      case 'delivered':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <CheckCircle2 className="w-3 h-3" />
            Sent & Delivered
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
            <AlertCircle className="w-3 h-3" />
            Failed
          </span>
        );
      case 'queued':
      case 'sending':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
            <Clock className="w-3 h-3" />
            {statusStr}
          </span>
        );
      default:
        return <span className="text-xs text-[#888]">{statusStr}</span>;
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title="Email Notifications & Delivery"
        subtitle="Audit real-time transactional emails, provider delivery receipts, and failure recovery"
        actions={
          <Button
            variant="primary"
            size="sm"
            icon={Send}
            onClick={() => setIsTestModalOpen(true)}
            className="theme-btn-primary"
          >
            Send Test Email
          </Button>
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl">
        {/* Email Metrics Cards */}
        {stats && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <StatCard
              title="Total Dispatched"
              value={stats.metrics.total}
              icon={Mail}
              subtitle="All lifetime notification events"
              color="blue"
            />
            <StatCard
              title="Delivered"
              value={stats.metrics.sent}
              icon={CheckCircle2}
              subtitle="Verified SMTP transmissions"
              color="green"
            />
            <StatCard
              title="Success Rate"
              value={`${stats.metrics.success_rate}%`}
              icon={ShieldCheck}
              subtitle="Successful delivery ratio"
              color="gold"
            />
            <StatCard
              title="Failed Deliveries"
              value={stats.metrics.failed}
              icon={AlertCircle}
              subtitle={stats.metrics.failed > 0 ? 'Action required: Check failure reason' : 'Zero delivery errors'}
              color={stats.metrics.failed > 0 ? 'red' : 'green'}
            />
            <div className="bg-white border border-[#E5EBE7] rounded-2xl p-5 shadow-xs flex flex-col justify-between hover:border-[#2F8052]/40 transition-all">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#64756B] block">
                    Active Provider
                  </span>
                  <div className="p-2 rounded-xl bg-[#E2F2E8] border border-[#E5EBE7] text-[#2F8052]">
                    <Server className="w-4 h-4 text-[#2F8052]" />
                  </div>
                </div>
                <div className="mt-2">
                  <span className="text-base font-extrabold text-[#172B24] uppercase tracking-tight block">
                    Gmail SMTP
                  </span>
                </div>
              </div>
              <p className="text-xs text-[#64756B] mt-2 truncate font-mono">
                {stats.config.from_email || stats.config.smtp_host}
              </p>
            </div>
          </div>
        )}

        {/* Filter and Search Bar */}
        <div className="flex flex-col sm:flex-row gap-3 items-center justify-between border border-[#E5EBE7] bg-white p-3.5 sm:p-4 rounded-2xl shadow-xs">
          <div className="w-full sm:w-80">
            <Input
              placeholder="Search by recipient, subject, event..."
              icon={Search}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="w-44">
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { label: 'All Statuses', value: '' },
                  { label: 'Sent / Delivered', value: 'sent' },
                  { label: 'Failed', value: 'failed' },
                  { label: 'Queued', value: 'queued' },
                ]}
              />
            </div>

            <Button
              variant="secondary"
              size="md"
              icon={RefreshCw}
              onClick={() => {
                fetchLogs();
                fetchStats();
              }}
              title="Refresh Logs"
            />
          </div>
        </div>

        {/* Email Logs Table */}
        <Card className="overflow-hidden p-0">
          {loading ? (
            <LoadingSpinner text="Loading notification logs..." />
          ) : logs.length === 0 ? (
            <EmptyState
              title="No email logs found"
              message="No email notifications match your filter criteria or no transactional emails have been triggered yet."
              icon={Mail}
              action={
                <Button
                  variant="primary"
                  size="sm"
                  icon={Send}
                  onClick={() => setIsTestModalOpen(true)}
                >
                  Send First Test Email
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[700px]">
                <thead>
                  <tr className="border-b border-[#E5EBE7] bg-[#F7FAF8] text-[#64756B] uppercase tracking-wider font-semibold">
                    <th className="py-3 px-4">Recipient</th>
                    <th className="py-3 px-4">Event Type</th>
                    <th className="py-3 px-4">Subject</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Provider</th>
                    <th className="py-3 px-4">Sent At</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5EBE7]">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#F7FAF8] transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-sm text-[#172B24]">{log.recipient_email}</div>
                        {log.recipient_user_id && (
                          <div className="text-[10px] font-mono text-[#64756B]">User ID #{log.recipient_user_id}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#E2F2E8] border border-[#E5EBE7] text-[#2F8052] font-semibold">
                          {log.event_type}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 max-w-xs truncate text-[#172B24]">
                        <span title={log.subject}>{log.subject}</span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {getStatusBadge(log.status)}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] uppercase text-[#64756B]">
                        {log.provider}
                      </td>
                      <td className="py-3.5 px-4 text-[11px] text-[#64756B] whitespace-nowrap">
                        {log.sent_at
                          ? new Date(log.sent_at).toLocaleString()
                          : new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="py-3.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={Eye}
                          onClick={() => setPreviewLog(log)}
                          title="Inspect Email Payload"
                        >
                          View
                        </Button>
                        <Button
                          variant={log.status === 'failed' ? 'danger' : 'secondary'}
                          size="sm"
                          icon={RotateCw}
                          isLoading={retryingId === log.id}
                          onClick={() => handleRetry(log.id)}
                          title="Retry delivery"
                        >
                          Retry
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination bar */}
          {totalPages > 1 && (
            <div className="p-4 border-t border-[#E5EBE7] flex items-center justify-between text-xs text-[#64756B]">
              <span>Page {page} of {totalPages}</span>
              <div className="space-x-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Test Email Send Modal */}
      <Modal
        isOpen={isTestModalOpen}
        onClose={() => setIsTestModalOpen(false)}
        title="Dispatch Test Email Notification"
      >
        <form onSubmit={handleTestSend} className="space-y-4">
          <p className="text-xs text-[#888]">
            Send an actual email or test delivery pipeline to a real recipient address. The notification record, delivery status, and provider response will be recorded.
          </p>

          <Input
            label="Recipient Email Address *"
            type="email"
            placeholder="e.g. your-email@gmail.com"
            value={testForm.recipient_email}
            onChange={(e) => setTestForm({ ...testForm, recipient_email: e.target.value })}
            required
          />

          <Input
            label="Recipient Name"
            placeholder="e.g. Faiqa Arooj"
            value={testForm.recipient_name}
            onChange={(e) => setTestForm({ ...testForm, recipient_name: e.target.value })}
          />

          <Select
            label="Notification Event Type *"
            value={testForm.event_type}
            onChange={(e) => setTestForm({ ...testForm, event_type: e.target.value })}
            options={[
              { label: 'Domain Enrollment Confirmation', value: 'domain_enrollment' },
              { label: 'Task Assignment Alert', value: 'task_assigned' },
              { label: 'Work Submission Confirmation', value: 'submission_confirmation' },
              { label: 'Submission Review & Feedback', value: 'submission_reviewed' },
              { label: 'Student Account Invitation', value: 'student_invitation' },
              { label: 'Password Reset Request', value: 'password_reset' },
              { label: 'Domain Removal Notice', value: 'domain_removal' },
            ]}
          />

          <div className="flex justify-end gap-2 pt-3 border-t border-white/10">
            <Button variant="ghost" onClick={() => setIsTestModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={testSending} className="theme-btn-primary">
              Dispatch Email
            </Button>
          </div>
        </form>
      </Modal>

      {/* Inspect Email Payload Modal */}
      <Modal
        isOpen={Boolean(previewLog)}
        onClose={() => setPreviewLog(null)}
        title={previewLog ? `Email Audit: ${previewLog.subject}` : 'Email Audit'}
        maxWidth="max-w-2xl"
      >
        {previewLog && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7]">
              <div>
                <span className="text-[10px] uppercase font-bold text-[#64756B]">Recipient</span>
                <p className="text-[#172B24] font-semibold mt-0.5">{previewLog.recipient_email}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#64756B]">Status & Provider</span>
                <div className="flex items-center gap-2 mt-0.5">
                  {getStatusBadge(previewLog.status)}
                  <span className="font-mono text-[#64756B] uppercase text-[10px]">({previewLog.provider})</span>
                </div>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#64756B]">Event Type</span>
                <p className="font-mono text-[#172B24] mt-0.5">{previewLog.event_type}</p>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#64756B]">Message ID</span>
                <p className="font-mono text-[#64756B] text-[11px] mt-0.5 truncate">{previewLog.provider_message_id || 'N/A'}</p>
              </div>
            </div>

            {previewLog.failure_reason && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700">
                <span className="font-bold block mb-1">Failure Reason:</span>
                <p className="font-mono text-[11px] leading-relaxed">{previewLog.failure_reason}</p>
              </div>
            )}

            <div className="flex justify-between items-center pt-2 border-t border-[#E5EBE7]">
              <span className="text-[11px] text-[#64756B]">
                Logged on {new Date(previewLog.created_at).toLocaleString()}
              </span>
              <div className="space-x-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleRetry(previewLog.id)}
                  isLoading={retryingId === previewLog.id}
                >
                  Retry Now
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setPreviewLog(null)}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default EmailLogsPage;

