import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { studentsAPI, teamsAPI, authAPI, domainsAPI } from '../../services/api';
import { useDomain } from '../../context/DomainContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import Input, { Select } from '../../components/common/Input';
import { Card } from '../../components/common/Card';
import { StatusBadge } from '../../components/common/Badge';
import { Modal, LoadingSpinner, EmptyState } from '../../components/common/StatCard';
import UserAvatar from '../../components/common/UserAvatar';
import {
  Users,
  UserPlus,
  Upload,
  Search,
  Filter,
  RefreshCw,
  Mail,
  ShieldAlert,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  Globe,
  Cloud,
  Terminal,
  Layers,
  Settings,
  Check,
} from 'lucide-react';
import toast from 'react-hot-toast';

export const StudentsListPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { currentDomain, domains, selectDomain } = useDomain();
  const [students, setStudents] = useState([]);
  const [teams, setTeams] = useState([]);
  const [allDomains, setAllDomains] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Modals
  const [isInviteOpen, setIsInviteOpen] = useState(searchParams.get('openInvite') === 'true');
  const [isCSVOpen, setIsCSVOpen] = useState(false);
  const [managingStudent, setManagingStudent] = useState(null);
  const [domainUpdating, setDomainUpdating] = useState(false);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    email: '',
    full_name: '',
    student_id: '',
    phone: '',
    team_id: '',
  });

  // CSV Import State
  const [csvFile, setCsvFile] = useState(null);
  const [csvPreview, setCsvPreview] = useState(null);
  const [csvLoading, setCsvLoading] = useState(false);

  const fetchStudents = async () => {
    setLoading(true);
    try {
      const res = await studentsAPI.list({
        search: search || undefined,
        team_id: teamFilter ? Number(teamFilter) : undefined,
        status: statusFilter || undefined,
        domain_id: currentDomain?.id || undefined,
        page,
      });
      setStudents(res.data.items || []);
      setTotalPages(res.data.total_pages || 1);
    } catch {
      toast.error('Failed to load students directory');
    } finally {
      setLoading(false);
    }
  };

  const fetchTeams = async () => {
    try {
      const [tRes, dRes] = await Promise.all([
        teamsAPI.list(),
        domainsAPI.list(),
      ]);
      setTeams(tRes.data || []);
      setAllDomains(dRes.data || []);
    } catch {
      console.error('Failed to fetch teams or domains');
    }
  };

  const handleToggleDomainEnrollment = async (domainId, isCurrentlyEnrolled) => {
    if (!managingStudent) return;
    setDomainUpdating(true);
    try {
      if (isCurrentlyEnrolled) {
        await domainsAPI.removeStudent(domainId, managingStudent.user_id);
        toast.success('Removed from domain workspace');
      } else {
        await domainsAPI.enrollStudent(domainId, {
          user_id: managingStudent.user_id,
          role: 'member',
          status: 'active',
        });
        toast.success('Enrolled in domain workspace');
      }
      await fetchStudents();

      setManagingStudent((prev) => {
        if (!prev) return null;
        const currentList = prev.enrolled_domains || [];
        const updatedList = isCurrentlyEnrolled
          ? currentList.filter((d) => d.id !== domainId)
          : [...currentList, allDomains.find((d) => d.id === domainId)];
        return { ...prev, enrolled_domains: updatedList };
      });
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update domain membership');
    } finally {
      setDomainUpdating(false);
    }
  };

  useEffect(() => {
    fetchTeams();
  }, []);

  useEffect(() => {
    fetchStudents();
  }, [search, teamFilter, statusFilter, page, currentDomain]);

  const handleInviteSubmit = async (e) => {
    e.preventDefault();
    setInviteLoading(true);
    try {
      const payload = {
        email: inviteForm.email,
        full_name: inviteForm.full_name,
        student_id: inviteForm.student_id,
        phone: inviteForm.phone || null,
        team_id: inviteForm.team_id ? Number(inviteForm.team_id) : null,
        domain_id: currentDomain?.id || null,
      };
      const res = await authAPI.inviteStudent(payload);
      if (res.data?.email_sent) {
        toast.success(`Invitation email sent to ${inviteForm.email}`);
      } else {
        toast.error(
          `Student account created, but email failed to send${res.data?.email_error ? `: ${res.data.email_error}` : '. Check Email Logs to retry.'}`,
          { duration: 6000 }
        );
      }
      setIsInviteOpen(false);
      setInviteForm({ email: '', full_name: '', student_id: '', phone: '', team_id: '' });
      fetchStudents();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to create student invitation');
    } finally {
      setInviteLoading(false);
    }
  };

  const handleStatusToggle = async (profileId, currentStatus) => {
    const nextStatus = currentStatus === 'active' ? 'disabled' : 'active';
    try {
      await studentsAPI.updateStatus(profileId, nextStatus);
      toast.success(`Account marked as ${nextStatus}`);
      fetchStudents();
    } catch {
      toast.error('Failed to update status');
    }
  };

  const handleResend = async (profileId) => {
    try {
      const res = await studentsAPI.resendInvitation(profileId);
      if (res.data?.email_sent) {
        toast.success(res.data.message || 'Invitation email sent!');
      } else {
        toast.error(
          res.data?.email_error
            ? `Email delivery failed: ${res.data.email_error}`
            : (res.data?.message || 'Invitation email delivery failed. Check Email Logs to retry.'),
          { duration: 6000 }
        );
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to resend invitation email');
    }
  };

  const handleCsvPreview = async (e) => {
    e.preventDefault();
    if (!csvFile) {
      toast.error('Please select a CSV file first');
      return;
    }
    setCsvLoading(true);
    const formData = new FormData();
    formData.append('file', csvFile);
    try {
      const res = await studentsAPI.previewCSV(formData);
      setCsvPreview(res.data);
      toast.success(`Validated ${res.data.valid_count} valid rows`);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to parse CSV file');
    } finally {
      setCsvLoading(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!csvPreview || !csvPreview.valid_rows?.length) return;
    setCsvLoading(true);
    try {
      const res = await studentsAPI.confirmBulkImport(csvPreview.valid_rows, currentDomain?.id || null);
      if (res.data?.emails_failed > 0) {
        toast.error(res.data.message, { duration: 6000 });
      } else {
        toast.success(res.data.message);
      }
      setIsCSVOpen(false);
      setCsvPreview(null);
      setCsvFile(null);
      fetchStudents();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Bulk import failed');
    } finally {
      setCsvLoading(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      <TopBar title="Students" />

      <div className="p-5 sm:p-7 lg:p-9 space-y-6 max-w-[1400px] w-full">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-['Manrope'] text-2xl md:text-[30px] font-extrabold tracking-[-0.03em] text-[#172B24] leading-tight">
              Students Directory
            </h1>
            <p className="mt-1 text-xs text-[#64756B]">
              Manage student builder accounts, team roles, and domain enrollments.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={Upload}
              onClick={() => setIsCSVOpen(true)}
            >
              Bulk Import CSV
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={UserPlus}
              onClick={() => setIsInviteOpen(true)}
            >
              Add Student
            </Button>
          </div>
        </div>
        {/* Domain Workspace Selector Bar */}
        <div className="p-3 rounded-2xl border border-[#E5EBE7] bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] uppercase font-bold tracking-wider text-[#64756B] px-2">
              Workspace:
            </span>

            <button
              onClick={() => selectDomain(null)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                currentDomain === null
                  ? 'bg-[#2F8052] text-white shadow-xs font-bold'
                  : 'text-[#172B24] hover:bg-[#E2F2E8] hover:text-[#172B24]'
              }`}
            >
              <Layers className={`w-3.5 h-3.5 ${currentDomain === null ? 'text-white' : 'text-indigo-600'}`} />
              <span>All Students</span>
            </button>

            {allDomains.map((d) => {
              const isSelected = currentDomain && currentDomain.id === d.id;
              return (
                <button
                  key={d.id}
                  onClick={() => selectDomain(d)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    isSelected
                      ? 'bg-[#2F8052] text-white shadow-xs font-bold'
                      : 'text-[#172B24] hover:bg-[#E2F2E8] hover:text-[#172B24]'
                  }`}
                >
                  {d.code === 'web' && <Globe className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-blue-600'}`} />}
                  {d.code === 'cloud' && <Cloud className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-amber-600'}`} />}
                  {d.code === 'devops' && <Terminal className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-emerald-600'}`} />}
                  <span>{d.name}</span>
                </button>
              );
            })}
          </div>

          <div className="text-xs text-[#64756B] px-2 flex items-center gap-2">
            <span>Showing members enrolled in:</span>
            <span className="font-semibold text-[#172B24]">
              {currentDomain ? currentDomain.name : 'All Technical Domains'}
            </span>
          </div>
        </div>

        {/* Filters and search bar */}
        <div className="flex flex-col sm:flex-row gap-3 items-center justify-between bg-white border border-[#E5EBE7] p-4 rounded-2xl shadow-xs">
          <div className="w-full sm:w-80">
            <Input
              placeholder="Search by name, ID, or email..."
              icon={Search}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 w-full sm:w-auto">
            <div className="w-full sm:w-44">
              <Select
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                options={[
                  { label: 'All Teams', value: '' },
                  ...teams.map((t) => ({ label: t.name, value: String(t.id) })),
                ]}
              />
            </div>

            <div className="w-44">
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { label: 'All Statuses', value: '' },
                  { label: 'Active', value: 'active' },
                  { label: 'Pending', value: 'pending' },
                  { label: 'Deactivated', value: 'disabled' },
                ]}
              />
            </div>

            <Button
              variant="secondary"
              size="md"
              icon={RefreshCw}
              onClick={fetchStudents}
              title="Refresh Directory"
            />
          </div>
        </div>

        {/* Students Table */}
        <Card className="overflow-hidden p-0">
          {loading ? (
            <LoadingSpinner text="Loading student members..." />
          ) : students.length === 0 ? (
            <EmptyState
              title="No students found"
              message="No student accounts match your filter criteria or no members have been added yet."
              icon={Users}
              action={
                <Button
                  variant="primary"
                  size="sm"
                  icon={UserPlus}
                  onClick={() => setIsInviteOpen(true)}
                >
                  Invite First Student
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#E5EBE7] bg-[#F7FAF8] text-[#52635A] text-[10px] uppercase tracking-[0.12em] font-extrabold">
                    <th className="py-3.5 pl-6 pr-4">Student</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Student ID</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Enrolled Domains</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Assigned Team</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Role</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3.5 pl-4 pr-6 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EE]">
                  {students.map((st) => (
                    <tr key={st.id} className="hover:bg-[#F7FAF8]/80 transition-colors">
                      <td className="py-4 pl-6 pr-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <UserAvatar
                            avatarUrl={st.avatar_url}
                            name={st.full_name || st.email}
                            size="sm"
                            shape="circle"
                            tone="accent"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-[#172B24] truncate">{st.full_name}</div>
                            <div className="text-xs text-[#52635A] truncate">{st.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-4 font-mono text-xs font-medium text-[#3E5047] whitespace-nowrap">
                        {st.student_id}
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex flex-wrap gap-1.5 min-w-[140px] max-w-[240px]">
                          {(st.enrolled_domains || []).map((d) => {
                            const pillTone =
                              d.code === 'web'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : d.code === 'cloud'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-[#E2F2E8] text-[#276B45] border-[#C6E2D1]';
                            return (
                              <span
                                key={d.id}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap ${pillTone}`}
                              >
                                {d.name}
                              </span>
                            );
                          })}
                          {(!st.enrolled_domains || st.enrolled_domains.length === 0) && (
                            <span className="text-xs font-medium text-[#64756B]">No domains</span>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        {st.team_name ? (
                          <span className="text-xs font-semibold text-[#172B24]">{st.team_name}</span>
                        ) : (
                          <span className="text-xs font-medium text-[#64756B]">Unassigned</span>
                        )}
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap text-xs font-medium text-[#3E5047]">
                        {st.role_name || 'Member'}
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <StatusBadge status={st.account_status} />
                      </td>
                      <td className="py-4 pl-4 pr-6 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => navigate(`/student-progress/${st.user_id || st.id}`)}
                            title="Inspect student learning progress"
                          >
                            Progress
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setManagingStudent(st)}
                            title="Manage Domain Enrollments"
                          >
                            Domains
                          </Button>
                          {st.account_status === 'pending' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleResend(st.id)}
                              title="Resend activation link"
                            >
                              Get Link
                            </Button>
                          )}
                          <Button
                            variant={st.account_status === 'active' ? 'danger' : 'secondary'}
                            size="sm"
                            onClick={() => handleStatusToggle(st.id, st.account_status)}
                          >
                            {st.account_status === 'active' ? 'Disable' : 'Enable'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination bar */}
          {totalPages > 1 && (
            <div className="px-6 py-4 border-t border-[#E5EBE7] bg-[#F7FAF8]/60 flex items-center justify-between text-xs text-[#52635A] font-medium">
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

      {/* Modal: Invite Single Student */}
      <Modal
        isOpen={isInviteOpen}
        onClose={() => setIsInviteOpen(false)}
        title="Invite New Student"
      >
        <form onSubmit={handleInviteSubmit} className="space-y-4">
          <Input
            label="Full Name *"
            placeholder="e.g. Bilal Ahmed"
            value={inviteForm.full_name}
            onChange={(e) => setInviteForm({ ...inviteForm, full_name: e.target.value })}
            required
          />
          <Input
            label="University / Student Email *"
            type="email"
            placeholder="e.g. bilal@lgu.edu.pk"
            value={inviteForm.email}
            onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
            required
          />
          <Input
            label="Student Registration ID *"
            placeholder="e.g. LGU-FA23-SE-045"
            value={inviteForm.student_id}
            onChange={(e) => setInviteForm({ ...inviteForm, student_id: e.target.value })}
            required
          />
          <Input
            label="Phone Number (Optional)"
            placeholder="+92 300 0000000"
            value={inviteForm.phone}
            onChange={(e) => setInviteForm({ ...inviteForm, phone: e.target.value })}
          />
          <Select
            label="Assign Team"
            value={inviteForm.team_id}
            onChange={(e) => setInviteForm({ ...inviteForm, team_id: e.target.value })}
            options={[
              { label: 'Select a team (optional)', value: '' },
              ...teams.map((t) => ({ label: t.name, value: String(t.id) })),
            ]}
          />

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="ghost" onClick={() => setIsInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={inviteLoading}>
              Create Invitation
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Bulk CSV Import */}
      <Modal
        isOpen={isCSVOpen}
        onClose={() => {
          setIsCSVOpen(false);
          setCsvPreview(null);
        }}
        title="Bulk Student Onboarding via CSV"
        maxWidth="max-w-2xl"
      >
        {!csvPreview ? (
          <form onSubmit={handleCsvPreview} className="space-y-4">
            <p className="text-xs text-[#52635A]">
              Upload a CSV file containing student records. The file must include columns:{' '}
              <span className="text-[#2F8052] font-semibold font-mono">full_name, student_id, email, team, role</span>.
            </p>

            <div className="border-2 border-dashed border-[#D7E2DB] hover:border-[#2F8052]/60 rounded-xl p-8 text-center bg-[#F7FAF8] transition-colors">
              <FileSpreadsheet className="w-10 h-10 text-[#2F8052] mx-auto mb-3" />
              <input
                type="file"
                accept=".csv"
                onChange={(e) => setCsvFile(e.target.files[0])}
                className="block w-full text-xs text-[#52635A] file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#E2F2E8] file:text-[#276B45] hover:file:bg-[#d3ebd9] cursor-pointer"
              />
              <p className="text-[11px] text-[#64756B] mt-2">Maximum file size: 5MB</p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setIsCSVOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={csvLoading} disabled={!csvFile}>
                Validate & Preview
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#E2F2E8] border border-[#C6E2D1] text-[#276B45] font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                <span>{csvPreview.valid_count} Valid rows ready to import</span>
              </div>
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4" />
                <span>{csvPreview.invalid_count} Invalid / Duplicated rows</span>
              </div>
            </div>

            {/* Error table preview */}
            {csvPreview.invalid_rows?.length > 0 && (
              <div className="max-h-40 overflow-y-auto border border-rose-200 rounded-lg p-2 bg-rose-50 text-xs space-y-1">
                {csvPreview.invalid_rows.map((inv, idx) => (
                  <div key={idx} className="text-rose-700 text-[11px]">
                    Row {inv.row}: {inv.reasons?.join(', ') || inv.reason}
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-between items-center pt-4 border-t border-[#E5EBE7]">
              <Button variant="ghost" onClick={() => setCsvPreview(null)}>
                Back to File
              </Button>
              <Button
                variant="primary"
                onClick={handleConfirmImport}
                isLoading={csvLoading}
                disabled={csvPreview.valid_count === 0}
              >
                Confirm Import ({csvPreview.valid_count} Students)
              </Button>
            </div>
          </div>
        )}
      </Modal>
      {/* Domain Management Modal */}
      <Modal
        isOpen={Boolean(managingStudent)}
        onClose={() => setManagingStudent(null)}
        title="Manage Domains"
        maxWidth="max-w-lg"
      >
        {managingStudent && (
          <div className="space-y-4">
            {/* Clean Student Summary Bar */}
            <div className="p-3.5 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] flex items-start gap-3">
              <UserAvatar
                avatarUrl={managingStudent.avatar_url}
                name={managingStudent.full_name || managingStudent.email}
                size="sm"
                shape="circle"
                tone="accent"
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-[#172B24] truncate">
                  {managingStudent.full_name}
                </div>
                <div className="text-[11px] font-mono text-[#52635A] truncate">
                  {managingStudent.email} &middot; ID: {managingStudent.student_id}
                </div>
                <p className="mt-1.5 text-[11px] text-[#64756B] leading-relaxed">
                  Students only see sessions, resources, tasks, and progress for their enrolled domains.
                </p>
              </div>
            </div>

            {/* Pure-White Minimal Domain Enrollment Rows */}
            <div className="space-y-2.5">
              {allDomains.map((domain) => {
                const isEnrolled = (managingStudent.enrolled_domains || []).some(
                  (d) => d.id === domain.id
                );

                return (
                  <div
                    key={domain.id}
                    className={`p-4 rounded-xl border flex items-center justify-between gap-4 transition-colors ${
                      isEnrolled
                        ? 'bg-[#F7FAF8]/60 border-[#2F8052]/35'
                        : 'bg-white border-[#E5EBE7] hover:border-[#C8D6CD]'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#F7FAF8] border border-[#E5EBE7]">
                        {domain.code === 'web' ? (
                          <Globe className="w-4 h-4 text-blue-600" />
                        ) : domain.code === 'cloud' ? (
                          <Cloud className="w-4 h-4 text-amber-600" />
                        ) : (
                          <Terminal className="w-4 h-4 text-[#2F8052]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-[#172B24]">{domain.name}</span>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${
                              isEnrolled
                                ? 'bg-[#E2F2E8] text-[#276B45] border-[#C6E2D1]'
                                : 'bg-slate-100 text-[#52635A] border-[#E5EBE7]'
                            }`}
                          >
                            {isEnrolled ? 'Enrolled' : 'Not Enrolled'}
                          </span>
                        </div>
                        {domain.description && (
                          <p className="text-[11px] text-[#64756B] mt-1 leading-relaxed line-clamp-2">
                            {domain.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0">
                      <Button
                        variant={isEnrolled ? 'danger' : 'primary'}
                        size="sm"
                        isLoading={domainUpdating}
                        onClick={() => handleToggleDomainEnrollment(domain.id, isEnrolled)}
                      >
                        {isEnrolled ? 'Remove' : 'Enroll'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end pt-3 border-t border-[#E5EBE7]">
              <Button variant="secondary" size="sm" onClick={() => setManagingStudent(null)}>
                Done
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default StudentsListPage;
