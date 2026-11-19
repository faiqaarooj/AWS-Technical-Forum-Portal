import React, { useState, useEffect, useCallback } from 'react';
import { studentsAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import { LoadingSpinner } from '../../components/common/StatCard';
import {
  AdminPageHeading,
  AdminStatusPill,
  AdminEmptyState,
} from '../../components/admin/AdminUI';
import {
  Search,
  ShieldAlert,
  Trash2,
  Lock,
  CheckCircle2,
  AlertTriangle,
  Database,
  FileWarning,
  ShieldCheck,
  UserX,
  RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';

const DEPENDENCY_LABELS = [
  { key: 'user_account', label: 'Student Account (users)' },
  { key: 'student_profile', label: 'Student Profile (student_profiles)' },
  { key: 'domain_memberships', label: 'Domain Memberships' },
  { key: 'task_assignments', label: 'Direct Task Assignments' },
  { key: 'task_progress', label: 'Task Progress Records' },
  { key: 'checklist_progress', label: 'Checklist Progress Items' },
  { key: 'submissions', label: 'Task Submissions & Resubmissions' },
  { key: 'reviews', label: 'Reviews & Feedback on Submissions' },
  { key: 'project_submissions', label: 'Capstone Project Submissions' },
  { key: 'phase_progress', label: 'Phase Progress Records' },
  { key: 'star_awards', label: 'Phase / Week Star Awards' },
  { key: 'earned_badges', label: 'Earned Student Badges' },
  { key: 'notifications', label: 'In-App / Scheduled Notifications' },
  { key: 'email_logs', label: 'Email Notification Logs (PII)' },
  { key: 'uploaded_files_total', label: 'Student Uploaded Files (Avatar + Attachments)' },
];

export const PermanentStudentDeletionPage = () => {
  const { isSuperAdmin } = useAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [students, setStudents] = useState([]);
  const [searching, setSearching] = useState(false);

  const [selectedUserId, setSelectedUserId] = useState(null);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Explicit confirmation controls
  const [confirmIdentifier, setConfirmIdentifier] = useState('');
  const [explicitConfirm, setExplicitConfirm] = useState(false);
  const [showFinalGlassModal, setShowFinalGlassModal] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Verified post-deletion result
  const [deletionReport, setDeletionReport] = useState(null);

  const loadStudents = useCallback(async (q = '') => {
    if (!isSuperAdmin) return;
    try {
      setSearching(true);
      const res = await studentsAPI.list({ search: q.trim() || undefined, per_page: 50 });
      const rows = Array.isArray(res.data) ? res.data : res.data?.students || res.data?.items || [];
      setStudents(rows);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to search students');
    } finally {
      setSearching(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    loadStudents('');
  }, [loadStudents]);

  const handleSelectStudent = async (stu) => {
    const uid = stu.user_id || stu.id;
    setSelectedUserId(uid);
    setPreview(null);
    setDeletionReport(null);
    setConfirmIdentifier('');
    setExplicitConfirm(false);
    setShowFinalGlassModal(false);

    try {
      setPreviewLoading(true);
      const res = await studentsAPI.getDeletionPreview(uid);
      setPreview(res.data);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to inspect student dependencies.');
      setSelectedUserId(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const identifierMatches = (() => {
    if (!preview?.student) return false;
    const typed = confirmIdentifier.trim();
    if (!typed) return false;
    const email = (preview.student.email || '').trim().toLowerCase();
    const regId = (preview.student.student_id || '').trim();
    return (email && typed.toLowerCase() === email) || (regId && typed === regId);
  })();

  const handleExecutePermanentDelete = async () => {
    if (!selectedUserId || !identifierMatches || !explicitConfirm) return;
    try {
      setDeleting(true);
      const res = await studentsAPI.permanentDelete(selectedUserId, {
        confirm_identifier: confirmIdentifier.trim(),
        explicit_confirm: true,
      });
      setDeletionReport(res.data);
      setPreview(null);
      setSelectedUserId(null);
      setConfirmIdentifier('');
      setExplicitConfirm(false);
      setShowFinalGlassModal(false);
      toast.success(res.data?.message || 'Student permanently deleted.');
      await loadStudents(searchQuery);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Permanent deletion failed.');
    } finally {
      setDeleting(false);
    }
  };

  if (!isSuperAdmin) {
    return (
      <div className="flex-1 flex flex-col">
        <TopBar title="Permanent Student Deletion" subtitle="Super Admin Restricted" />
        <div className="p-6 max-w-4xl">
          <AdminEmptyState
            icon={Lock}
            title="Super Admin Access Required"
            description="Only Super Administrators may access Permanent Student Deletion. Main Admins and Domain Admins do not have permission."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title="Permanent Student Deletion"
        subtitle="Super Admin Danger Zone · Irreversible account & data erasure"
      />

      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full space-y-6">
        <AdminPageHeading
          eyebrow="Super Admin Only · Strictly Separate from Deactivation"
          title="Permanent Student Deletion"
          description="Permanently erase a student account, all student-specific records, and uploaded files while preserving shared projects, shared resources, badge definitions, teams, and institutional audit integrity."
        />

        {/* High-Visibility Caution Notice */}
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-5 py-4 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="text-xs leading-5 text-rose-950 space-y-1">
            <p className="font-extrabold">Irreversible Operation — Not Ordinary Deactivation</p>
            <p className="text-rose-900">
              To temporarily suspend a student while keeping their records, use <strong>Disable</strong> inside the Students Directory instead.
              Permanent deletion immediately revokes active tokens, removes all student-owned database rows and files, and retains only a minimal PII-free audit record.
            </p>
          </div>
        </div>

        {/* Post-Deletion Verification Report */}
        {deletionReport && (
          <div className="rounded-xl border border-[#BFD9C8] bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#E5EBE7] pb-3.5">
              <div className="flex items-start gap-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E2F2E8] text-[#2F8052]">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-[#172B24]">{deletionReport.message}</h2>
                  <p className="text-xs text-[#52635A] mt-0.5">
                    Deleted User ID #{deletionReport.deleted_user_id} · Minimal PII-free Audit Log #{deletionReport.audit_log_id || '—'}
                  </p>
                </div>
              </div>
              <AdminStatusPill tone={deletionReport.residual_records_verified ? 'success' : 'warning'}>
                {deletionReport.residual_records_verified ? '0 Residual DB Rows Verified' : 'Check Verification'}
              </AdminStatusPill>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] p-3.5 space-y-1">
                <div className="font-extrabold text-[#172B24] flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-[#2F8052]" />
                  Database Cleanup
                </div>
                <p className="text-[#52635A]">
                  Total student records removed:{' '}
                  <strong>
                    {Object.values(deletionReport.deleted_counts || {}).reduce((a, b) => a + (Number(b) || 0), 0)}
                  </strong>
                </p>
                <p className="text-[#52635A]">
                  Shared FK references safely nullified:{' '}
                  <strong>
                    {Object.values(deletionReport.nullified_references || {}).reduce((a, b) => a + (Number(b) || 0), 0)}
                  </strong>
                </p>
              </div>

              <div className="rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] p-3.5 space-y-1">
                <div className="font-extrabold text-[#172B24] flex items-center gap-1.5">
                  <FileWarning className="w-3.5 h-3.5 text-[#2F8052]" />
                  File Cleanup
                </div>
                <p className="text-[#52635A]">
                  Deleted: <strong>{deletionReport.file_cleanup?.deleted || 0}</strong> / Attempted:{' '}
                  <strong>{deletionReport.file_cleanup?.attempted || 0}</strong>
                </p>
                <p className="text-[#52635A]">
                  Already missing: {deletionReport.file_cleanup?.already_missing || 0} · Failed:{' '}
                  <strong className={deletionReport.file_cleanup?.failed ? 'text-rose-700' : ''}>
                    {deletionReport.file_cleanup?.failed || 0}
                  </strong>
                </p>
              </div>

              <div className="rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] p-3.5 space-y-1">
                <div className="font-extrabold text-[#172B24] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#2F8052]" />
                  Session &amp; Token Revocation
                </div>
                <p className="text-[#52635A]">
                  Local JWTs &amp; Activation Links:{' '}
                  <strong className="text-[#276B45]">Invalidated</strong>
                </p>
                <p className="text-[#52635A]">
                  Firebase Auth: <strong>{deletionReport.auth_revocation?.firebase || 'not_configured'}</strong>
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Two-Column Super Admin Deletion Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-5 items-start">
          {/* LEFT: Dedicated Student Search */}
          <div className="rounded-xl border border-[#E5EBE7] bg-white p-4 shadow-[0_5px_18px_rgba(32,70,49,0.03)] space-y-3">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#2F8052]">
                Step 1 · Locate Student
              </span>
              <h2 className="text-sm font-extrabold text-[#172B24]">Search Student Accounts</h2>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadStudents(searchQuery);
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A8B82]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Name, email, or student ID..."
                  className="w-full rounded-lg border border-[#D7E2DB] bg-white pl-8 pr-2.5 py-1.5 text-xs text-[#172B24] placeholder:text-[#8A9A91] focus:border-[#2F8052] focus:outline-none"
                />
              </div>
              <Button type="submit" variant="secondary" size="sm" icon={RefreshCw}>
                Find
              </Button>
            </form>

            {searching ? (
              <LoadingSpinner text="Searching students..." />
            ) : students.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D7E2DB] bg-[#F7FAF8] px-4 py-8 text-center text-xs text-[#64756B]">
                No matching student accounts found.
              </div>
            ) : (
              <div className="space-y-2 max-h-[62vh] overflow-y-auto pr-0.5">
                {students.map((stu) => {
                  const uid = stu.user_id || stu.id;
                  const isSelected = selectedUserId === uid;
                  return (
                    <button
                      key={uid}
                      type="button"
                      onClick={() => handleSelectStudent(stu)}
                      className={`w-full text-left rounded-xl border p-3 transition-all space-y-1 ${
                        isSelected
                          ? 'border-rose-400 bg-rose-50/50 shadow-xs'
                          : 'border-[#E5EBE7] bg-white hover:border-[#BFD9C8] hover:bg-[#F7FAF8]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#172B24] truncate">
                          {stu.full_name || 'Student'}
                        </span>
                        <AdminStatusPill>{stu.account_status || 'pending'}</AdminStatusPill>
                      </div>
                      <div className="text-[11px] text-[#52635A] truncate">{stu.email}</div>
                      {stu.student_id && (
                        <div className="text-[10px] font-bold text-[#64756B]">ID: {stu.student_id}</div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* RIGHT: Live Dependency Summary & Explicit Confirmation */}
          <div className="rounded-xl border border-[#E5EBE7] bg-white p-5 sm:p-6 shadow-[0_5px_18px_rgba(32,70,49,0.03)] min-h-[440px]">
            {previewLoading ? (
              <LoadingSpinner text="Auditing live student dependencies across all tables and files..." />
            ) : !preview ? (
              <div className="flex flex-col items-center justify-center text-center py-16">
                <div className="mb-3 grid h-12 w-12 place-items-center rounded-xl bg-rose-50 text-rose-600">
                  <UserX className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-extrabold text-[#172B24]">Select a Student to Audit Dependencies</h3>
                <p className="mt-1 max-w-md text-xs leading-5 text-[#64756B]">
                  Choose a student from the left to inspect every database record and uploaded file tied to their account before any permanent deletion action becomes available.
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Selected Student Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5EBE7] pb-4">
                  <div>
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-700">
                      Step 2 · Pre-Deletion Dependency Audit
                    </span>
                    <h2 className="text-lg font-extrabold text-[#172B24] mt-0.5">
                      {preview.student.full_name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#52635A] mt-1">
                      <span>{preview.student.email}</span>
                      {preview.student.student_id && (
                        <>
                          <span>·</span>
                          <span className="font-bold text-[#172B24]">ID: {preview.student.student_id}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>User #{preview.student.user_id}</span>
                    </div>
                  </div>
                  <AdminStatusPill>{preview.student.account_status}</AdminStatusPill>
                </div>

                {/* Exact Real-Time Dependency Counts Grid */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#172B24]">
                    Student-Specific Records &amp; Files to Be Permanently Deleted
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {DEPENDENCY_LABELS.map((item) => {
                      const count = preview.dependencies?.[item.key] ?? 0;
                      return (
                        <div
                          key={item.key}
                          className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                            count > 0
                              ? 'border-rose-200 bg-rose-50/40 text-[#172B24]'
                              : 'border-[#E5EBE7] bg-[#F7FAF8] text-[#64756B]'
                          }`}
                        >
                          <span className="truncate font-medium">{item.label}</span>
                          <span
                            className={`font-extrabold shrink-0 ${
                              count > 0 ? 'text-rose-700' : 'text-[#7A8B82]'
                            }`}
                          >
                            {count}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Shared Institutional Records Safety Guarantee */}
                <div className="rounded-xl border border-[#BFD9C8] bg-[#F7FAF8] p-4 text-xs text-[#2E3F35] space-y-1">
                  <div className="font-extrabold text-[#276B45] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" />
                    Shared Institutional Data Preserved
                  </div>
                  <p>{preview.shared_records_preserved?.note}</p>
                  {(preview.shared_records_preserved?.team_lead_links_to_nullify || 0) > 0 && (
                    <p className="font-semibold text-[#172B24]">
                      Team leadership links to be safely unassigned (team preserved):{' '}
                      {preview.shared_records_preserved.team_lead_links_to_nullify}
                    </p>
                  )}
                </div>

                {/* Step 3: Exact Identifier & Explicit Confirmation */}
                <div className="rounded-xl border border-rose-200 bg-rose-50/30 p-4 space-y-4">
                  <div>
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-700">
                      Step 3 · Exact Identifier Confirmation
                    </span>
                    <p className="text-xs text-[#3F5247] mt-1">
                      Type the student&apos;s exact email (<strong>{preview.student.email}</strong>)
                      {preview.student.student_id ? (
                        <>
                          {' '}
                          or exact Student ID (<strong>{preview.student.student_id}</strong>)
                        </>
                      ) : null}{' '}
                      to unlock Permanent Deletion.
                    </p>
                  </div>

                  <input
                    type="text"
                    value={confirmIdentifier}
                    onChange={(e) => setConfirmIdentifier(e.target.value)}
                    placeholder={`Enter ${preview.student.email}${preview.student.student_id ? ` or ${preview.student.student_id}` : ''}`}
                    className="w-full rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs text-[#172B24] placeholder:text-[#8A9A91] focus:border-rose-500 focus:outline-none"
                  />

                  <label className="flex items-start gap-2.5 text-xs text-[#172B24] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={explicitConfirm}
                      onChange={(e) => setExplicitConfirm(e.target.checked)}
                      className="mt-0.5 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span>
                      I understand this permanently deletes this student&apos;s account, submissions, reviews, badges, star awards, and uploaded files, revokes active sessions, and cannot be undone.
                    </span>
                  </label>

                  <div className="flex justify-end">
                    <Button
                      variant="danger"
                      size="sm"
                      icon={Trash2}
                      disabled={!identifierMatches || !explicitConfirm}
                      onClick={() => setShowFinalGlassModal(true)}
                    >
                      Permanently Delete Student
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Final Frosted-Glass Confirmation Modal */}
      {showFinalGlassModal && preview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-white/30 backdrop-blur-md"
          onClick={() => setShowFinalGlassModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/80 bg-white/95 backdrop-blur-xl p-6 shadow-[0_24px_64px_rgba(15,23,42,0.18)] ring-1 ring-slate-900/5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-600">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-[#172B24]">Final Confirmation</h3>
                <p className="mt-1 text-xs leading-5 text-[#52635A]">
                  Permanently erase <strong className="text-[#172B24]">{preview.student.full_name}</strong> ({preview.student.email}) and{' '}
                  <strong>{preview.dependencies?.uploaded_files_total || 0}</strong> uploaded file(s)? This action is irreversible.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setShowFinalGlassModal(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                icon={Trash2}
                isLoading={deleting}
                onClick={handleExecutePermanentDelete}
              >
                Confirm Permanent Deletion
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PermanentStudentDeletionPage;

