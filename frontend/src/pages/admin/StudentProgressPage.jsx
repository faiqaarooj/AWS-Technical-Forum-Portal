import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { studentsAPI, resolveBadgeArtworkUrl } from '../../services/api';
import { SecureBadgeArtwork } from '../../components/common/SecureBadgeArtwork';
import { useDomain } from '../../context/DomainContext';
import { useAuth } from '../../context/AuthContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import { LoadingSpinner } from '../../components/common/StatCard';
import UserAvatar from '../../components/common/UserAvatar';
import {
  AdminPageHeading,
  AdminMetricCard,
  AdminStatusPill,
  AdminSectionCard,
  AdminEmptyState,
} from '../../components/admin/AdminUI';
import {
  Users,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Eye,
  ArrowLeft,
  Award,
  Search,
  ExternalLink,
  FileText,
  Lock,
  TrendingUp,
  ChevronDown,
  ChevronUp,
  Star,
} from 'lucide-react';
import toast from 'react-hot-toast';

const formatShortDate = (iso) => {
  if (!iso) return '—';
  try {
    const dt = new Date(iso);
    const day = String(dt.getDate()).padStart(2, '0');
    const month = dt.toLocaleString('en-US', { month: 'short' });
    const year = dt.getFullYear();
    return `${day}-${month}-${year}`;
  } catch {
    return '—';
  }
};

const getProgressTone = (statusText) => {
  switch (statusText) {
    case 'Completed':
    case 'approved':
      return 'success';
    case 'Needs Attention':
    case 'changes_requested':
    case 'rejected':
    case 'overdue':
      return 'danger';
    case 'Pending Review':
    case 'submitted':
    case 'under_review':
    case 'In Progress':
    case 'in_progress':
      return 'warning';
    default:
      return 'neutral';
  }
};

const formatTaskStatusLabel = (statusKey) => {
  const map = {
    approved: 'Approved',
    submitted: 'Pending Review',
    under_review: 'Under Review',
    changes_requested: 'Changes Requested',
    rejected: 'Rejected',
    overdue: 'Overdue',
    in_progress: 'In Progress',
    not_started: 'Not Started',
  };
  return map[statusKey] || statusKey;
};

export const StudentProgressPage = () => {
  const { userId } = useParams();
  const navigate = useNavigate();
  const { currentDomain, domains, allDomains } = useDomain();
  const { isDomainAdmin, isGlobalAdmin } = useAuth();

  const authorizedDomains = isGlobalAdmin && allDomains.length > 0 ? allDomains : domains;
  const hasNoAssignedDomains = isDomainAdmin && authorizedDomains.length === 0;

  // Overview state
  const [summary, setSummary] = useState({
    total_students: 0,
    actively_progressing: 0,
    pending_reviews: 0,
    outstanding_work: 0,
  });
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Individual Student Detail state
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [expandedDomainIds, setExpandedDomainIds] = useState({});

  const fetchOverview = useCallback(async () => {
    if (userId) return;
    if (hasNoAssignedDomains) {
      setRows([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await studentsAPI.getProgress({
        domain_id: currentDomain?.id || undefined,
        status: statusFilter || undefined,
        search: search.trim() || undefined,
      });
      setSummary(
        res.data?.summary || {
          total_students: 0,
          actively_progressing: 0,
          pending_reviews: 0,
          outstanding_work: 0,
        }
      );
      setRows(res.data?.items || []);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load student progress');
    } finally {
      setLoading(false);
    }
  }, [userId, currentDomain?.id, statusFilter, search, hasNoAssignedDomains]);

  const fetchDetail = useCallback(async () => {
    if (!userId) return;
    try {
      setDetailLoading(true);
      const res = await studentsAPI.getStudentProgress(userId, {
        domain_id: currentDomain?.id || undefined,
      });
      setDetail(res.data);
      const initialExpanded = {};
      (res.data?.domains || []).forEach((d) => {
        initialExpanded[d.domain_id] = true;
      });
      setExpandedDomainIds(initialExpanded);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load student progress details');
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, [userId, currentDomain?.id]);

  useEffect(() => {
    if (userId) {
      fetchDetail();
    } else {
      const timer = setTimeout(() => {
        fetchOverview();
      }, 200);
      return () => clearTimeout(timer);
    }
  }, [userId, fetchDetail, fetchOverview]);

  // ============================================================================
  // INDIVIDUAL STUDENT DETAIL VIEW
  // ============================================================================
  if (userId) {
    return (
      <div className="flex-1 flex flex-col bg-[#F7FAF8] min-h-screen">
        <TopBar title="Student Progress" />

        <div className="p-5 sm:p-7 lg:p-9 max-w-[1400px] w-full space-y-6">
          <button
            type="button"
            onClick={() => navigate('/student-progress')}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2F8052] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to progress
          </button>

          {detailLoading ? (
            <div className="py-16 flex justify-center">
              <LoadingSpinner text="Loading student progress..." />
            </div>
          ) : !detail ? (
            <AdminEmptyState
              icon={Users}
              title="Student progress unavailable"
              description="This student record could not be loaded or is outside your authorized domain scope."
              action={
                <Button variant="secondary" size="sm" onClick={() => navigate('/student-progress')}>
                  Return to Student Progress
                </Button>
              }
            />
          ) : (
            <>
              {/* Student Profile Header Card */}
              <div className="rounded-2xl border border-[#E5EBE7] bg-white p-6 shadow-[0_5px_18px_rgba(32,70,49,0.03)] space-y-6">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-center gap-4 min-w-0">
                    <UserAvatar
                      avatarUrl={detail.student.avatar_url}
                      name={detail.student.full_name}
                      size="xl"
                      shape="rounded"
                      tone="subtle"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <AdminStatusPill>
                          {detail.student.account_status === 'active'
                            ? 'Active'
                            : detail.student.account_status}
                        </AdminStatusPill>
                        {detail.student.team_name && detail.student.team_name !== 'Unassigned' && (
                          <span className="rounded-full bg-[#F7FAF8] border border-[#E5EBE7] px-2.5 py-0.5 text-[10px] font-semibold text-[#52635A]">
                            {detail.student.team_name}
                          </span>
                        )}
                      </div>
                      {detail.student.full_name === 'Profile Pending' ? (
                        <div className="flex items-center gap-2 mt-1.5">
                          <span className="font-semibold text-sm text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                            Profile Pending
                          </span>
                        </div>
                      ) : (
                        <h1 className="mt-1.5 font-['Manrope'] text-2xl sm:text-[28px] font-extrabold tracking-[-0.03em] text-[#172B24] truncate">
                          {detail.student.full_name}
                        </h1>
                      )}
                      <p className="text-xs text-[#52635A] mt-0.5 truncate">
                        {detail.student.student_id && detail.student.student_id !== 'N/A' && (
                          <span className="font-mono">{detail.student.student_id} &middot; </span>
                        )}
                        {detail.student.email}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] px-4 py-3 text-xs lg:max-w-xs shrink-0">
                    <div className="font-bold text-[#172B24]">Lahore Garrison University</div>
                    <p className="mt-1 text-[11px] text-[#64756B] leading-relaxed">
                      Multiple domains are tracked independently below. Only verified, approved practical tasks count toward completion %.
                    </p>
                  </div>
                </div>

                {/* Domain Learning Progress Cards */}
                <div className="space-y-4">
                  <h2 className="font-['Manrope'] text-base font-extrabold text-[#172B24]">
                    Domain learning progress
                  </h2>

                  {detail.domains.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#D7E2DB] bg-[#F7FAF8] p-8 text-center text-xs text-[#64756B]">
                      This student is not currently enrolled in any domain within your authorized scope.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {detail.domains.map((dom) => {
                        const isExpanded = Boolean(expandedDomainIds[dom.domain_id]);
                        return (
                          <div
                            key={dom.domain_id}
                            className="rounded-2xl border border-[#E5EBE7] bg-white overflow-hidden"
                          >
                            {/* Domain Summary Header */}
                            <div className="p-5 space-y-4">
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                  <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#2F8052]">
                                    {dom.domain_name}
                                  </span>
                                  <h3 className="mt-0.5 font-['Manrope'] text-base font-extrabold text-[#172B24]">
                                    {dom.current_phase_title}
                                  </h3>
                                </div>
                                <div className="flex items-center gap-2">
                                  <AdminStatusPill tone={getProgressTone(dom.status)}>
                                    {dom.status}
                                  </AdminStatusPill>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedDomainIds((prev) => ({
                                        ...prev,
                                        [dom.domain_id]: !prev[dom.domain_id],
                                      }))
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-2.5 py-1 text-[11px] font-semibold text-[#52635A] hover:text-[#172B24]"
                                  >
                                    {isExpanded ? (
                                      <>
                                        Hide Tasks <ChevronUp className="w-3.5 h-3.5" />
                                      </>
                                    ) : (
                                      <>
                                        Inspect Tasks <ChevronDown className="w-3.5 h-3.5" />
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>

                              {/* Forest-Sage Progress Bar */}
                              <div className="flex items-center gap-3">
                                <div className="h-2 flex-1 rounded-full bg-[#E5EBE7] overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-[#2F8052] transition-all"
                                    style={{ width: `${dom.progress_percent}%` }}
                                  />
                                </div>
                                <span className="text-xs font-extrabold text-[#172B24] w-10 text-right">
                                  {dom.progress_percent}%
                                </span>
                              </div>

                              {/* Verified Breakdown Metrics */}
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-1">
                                <div>
                                  <div className="text-sm font-extrabold text-[#172B24]">
                                    {dom.tasks_approved} / {dom.tasks_total}
                                  </div>
                                  <div className="text-[11px] text-[#64756B]">
                                    Approved Tasks
                                  </div>
                                </div>
                                <div>
                                  <div className="text-sm font-extrabold text-amber-700">
                                    {dom.pending_review_count}
                                  </div>
                                  <div className="text-[11px] text-[#64756B]">Pending Review</div>
                                </div>
                                <div>
                                  <div className="text-sm font-extrabold text-rose-700">
                                    {dom.needs_attention_count}
                                  </div>
                                  <div className="text-[11px] text-[#64756B]">
                                    Needs Attention
                                  </div>
                                </div>
                                <div>
                                  <div className="text-sm font-extrabold text-[#2F8052]">
                                    {dom.earned_badges_count}
                                  </div>
                                  <div className="text-[11px] text-[#64756B]">Earned Badges</div>
                                </div>
                              </div>
                            </div>

                            {/* Phase & Week Task Breakdown */}
                            {isExpanded && (
                              <div className="border-t border-[#EDF1EE] bg-[#F7FAF8]/60 p-5 space-y-4">
                                {(dom.phases || []).length === 0 ? (
                                  <p className="text-xs text-[#64756B]">
                                    No published tasks assigned in this domain yet.
                                  </p>
                                ) : (
                                  dom.phases.map((ph) => (
                                    <div
                                      key={`${dom.domain_id}-${ph.phase_number}-${ph.week_number}`}
                                      className="rounded-xl border border-[#E5EBE7] bg-white overflow-hidden"
                                    >
                                      <div className="px-4 py-2.5 bg-[#F7FAF8] border-b border-[#EDF1EE] flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <span className="font-bold text-[#172B24]">
                                          Phase {ph.phase_number}: {ph.phase_title} &middot; Week{' '}
                                          {ph.week_number}
                                        </span>
                                        <span className="text-[11px] font-semibold text-[#52635A]">
                                          {ph.tasks_approved} / {ph.tasks_total} approved
                                        </span>
                                      </div>

                                      <div className="divide-y divide-[#EDF1EE]">
                                        {(ph.tasks || []).map((t) => (
                                          <div
                                            key={t.task_id}
                                            className="px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                                          >
                                            <div className="min-w-0 space-y-1">
                                              <div className="flex flex-wrap items-center gap-2">
                                                <span className="font-bold text-[#172B24]">
                                                  {t.title}
                                                </span>
                                                <AdminStatusPill tone={getProgressTone(t.status)}>
                                                  {formatTaskStatusLabel(t.status)}
                                                </AdminStatusPill>
                                                {t.is_mandatory && (
                                                  <span className="text-[10px] font-semibold text-[#52635A] bg-[#F7FAF8] border border-[#E5EBE7] px-1.5 py-0.5 rounded">
                                                    Mandatory
                                                  </span>
                                                )}
                                              </div>

                                              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#64756B]">
                                                {t.deadline && (
                                                  <span>Due: {formatShortDate(t.deadline)}</span>
                                                )}
                                                {t.submitted_at && (
                                                  <span>
                                                    Submitted v{t.submission_version || 1} on{' '}
                                                    {formatShortDate(t.submitted_at)}
                                                  </span>
                                                )}
                                                {t.latest_review?.star_rating && (
                                                  <span className="font-semibold text-amber-700">
                                                    ★ {t.latest_review.star_rating}/5
                                                  </span>
                                                )}
                                              </div>

                                              {t.latest_review?.feedback && (
                                                <p className="text-[11px] text-[#52635A] bg-[#F7FAF8] border border-[#E5EBE7] rounded-lg px-2.5 py-1.5 mt-1">
                                                  <strong className="text-[#172B24]">Feedback:</strong>{' '}
                                                  {t.latest_review.feedback}
                                                </p>
                                              )}
                                            </div>

                                            <div className="flex items-center gap-2 shrink-0">
                                              {t.submission_id && (
                                                <Link
                                                  to={`/submissions?taskId=${t.task_id}`}
                                                  className="inline-flex items-center gap-1 rounded-lg border border-[#C6E2D1] bg-[#E2F2E8]/70 px-2.5 py-1.5 text-[11px] font-bold text-[#276B45] hover:bg-[#E2F2E8]"
                                                >
                                                  <FileText className="w-3.5 h-3.5" />
                                                  Review Submission
                                                </Link>
                                              )}
                                              <Link
                                                to="/tasks"
                                                className="inline-flex items-center gap-1 rounded-lg border border-[#E5EBE7] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#52635A] hover:text-[#172B24] hover:bg-[#F7FAF8]"
                                              >
                                                Task <ExternalLink className="w-3 h-3" />
                                              </Link>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Achievement History (Real Uploaded Badge Artwork) */}
                <div className="space-y-3 pt-2">
                  <h2 className="font-['Manrope'] text-base font-extrabold text-[#172B24]">
                    Achievement history
                  </h2>

                  {(detail.achievements || []).length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[#D7E2DB] bg-[#F7FAF8]/60 py-10 px-6 text-center">
                      <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-xl bg-[#E2F2E8] text-[#2F8052]">
                        <Award className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-bold text-[#172B24]">No achievements yet</p>
                      <p className="mt-1 text-xs text-[#64756B]">
                        Approved badge awards will appear here.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {detail.achievements.map((ach) => {
                        const artworkSrc = resolveBadgeArtworkUrl(ach.artwork_url);
                        return (
                          <div
                            key={ach.id}
                            className="rounded-2xl border border-[#E5EBE7] bg-[#F7FAF8]/50 p-4 flex items-start gap-3.5"
                          >
                            {ach.artwork_url ? (
                              <div className="h-16 w-16 rounded-xl border border-[#E5EBE7] bg-white p-1.5 flex items-center justify-center overflow-hidden shrink-0">
                                <SecureBadgeArtwork
                                  src={ach.artwork_url}
                                  alt={ach.badge_title}
                                  imgClassName="h-full w-full object-contain"
                                />
                              </div>
                            ) : (
                              <div className="h-12 w-12 rounded-xl bg-[#E2F2E8] text-[#2F8052] grid place-items-center shrink-0">
                                <Award className="w-6 h-6" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#2F8052]">
                                {ach.category}
                              </span>
                              <div className="text-sm font-extrabold text-[#172B24] truncate">
                                {ach.badge_title}
                              </div>
                              <div className="text-[11px] text-[#64756B] mt-0.5">
                                {ach.domain_name} &middot; {formatShortDate(ach.awarded_at)}
                              </div>
                              {ach.verification_id && (
                                <a
                                  href={`/verify/${ach.verification_id}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-[#2F8052] hover:underline"
                                >
                                  Verify Credential <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Phase & Week Star Awards (Strictly Separate from Task Progress % & Badges) */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-[#172B24]">
                      Phase &amp; Week Star Awards ({detail.total_stars || 0} ★ total)
                    </h2>
                    <span className="text-[11px] font-semibold text-[#64756B]">
                      Admin-evaluated recognition · Independent of progress %
                    </span>
                  </div>
                  {(detail.star_awards || []).length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#D7E2DB] bg-[#F7FAF8] px-6 py-8 text-center">
                      <Star className="w-6 h-6 text-amber-400 mx-auto mb-2" />
                      <p className="text-xs font-bold text-[#172B24]">No Phase or Week star awards yet</p>
                      <p className="text-[11px] text-[#64756B] mt-0.5">
                        Authorized admins can award 1–5 stars inside Learning Journey.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {detail.star_awards.map((sa) => (
                        <div
                          key={sa.id}
                          className="rounded-xl border border-[#E5EBE7] bg-white p-4 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded bg-[#F1F5F2] px-2 py-0.5 text-[10px] font-bold uppercase text-[#3F5247]">
                                {sa.domain_name || 'Domain'} · {sa.target_type}
                              </span>
                              <span className="inline-flex items-center gap-0.5 text-amber-600 font-extrabold text-xs">
                                {Array.from({ length: sa.stars }).map((_, idx) => (
                                  <Star key={idx} className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                                ))}
                                <span className="ml-1">{sa.stars}/5</span>
                              </span>
                            </div>
                            <div className="text-xs font-extrabold text-[#172B24]">{sa.target_title}</div>
                            {sa.reason && (
                              <p className="text-xs text-[#3F5247] leading-5">{sa.reason}</p>
                            )}
                            <div className="text-[11px] text-[#64756B]">
                              Awarded by {sa.awarded_by_name || 'Admin'} &middot; {formatShortDate(sa.awarded_at)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // STUDENT PROGRESS OVERVIEW TABLE VIEW
  // ============================================================================
  return (
    <div className="flex-1 flex flex-col bg-[#F7FAF8] min-h-screen">
      <TopBar title="Student Progress" />

      <div className="p-5 sm:p-7 lg:p-9 max-w-[1400px] w-full space-y-6">
        <AdminPageHeading
          title="Student Progress"
          description="Monitor verified practical task completion, pending reviews, and earned achievements independently within each technical domain."
        />

        {hasNoAssignedDomains ? (
          <AdminEmptyState
            icon={Lock}
            title="No Domain Workspace Assigned"
            description="Your Domain Admin account has no assigned technical domains yet. Contact a Super Admin to gain access."
          />
        ) : (
          <>
            {/* Real Database-Backed KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <AdminMetricCard
                label="Total Students"
                value={summary.total_students}
                note={currentDomain ? currentDomain.name : 'Across authorized domains'}
                icon={Users}
                onClick={() => setStatusFilter('')}
              />
              <AdminMetricCard
                label="Actively Progressing"
                value={summary.actively_progressing}
                note="Started, submitted, or approved"
                icon={TrendingUp}
                accent="forest"
                onClick={() => setStatusFilter(statusFilter === 'In Progress' ? '' : 'In Progress')}
              />
              <AdminMetricCard
                label="Pending Reviews"
                value={summary.pending_reviews}
                note="Submitted work awaiting evaluation"
                icon={Clock}
                accent="amber"
                onClick={() =>
                  setStatusFilter(statusFilter === 'Pending Review' ? '' : 'Pending Review')
                }
              />
              <AdminMetricCard
                label="Outstanding Work"
                value={summary.outstanding_work}
                note="Changes requested or overdue"
                icon={AlertTriangle}
                accent="rose"
                onClick={() =>
                  setStatusFilter(statusFilter === 'Needs Attention' ? '' : 'Needs Attention')
                }
              />
            </div>

            {/* Search & Status Filter Toolbar */}
            <div className="rounded-xl border border-[#E5EBE7] bg-white p-3.5 shadow-[0_5px_18px_rgba(32,70,49,0.03)] flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#64756B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search by student name, ID, email, or phase..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] pl-9 pr-3 py-2 text-xs text-[#172B24] placeholder-[#8A9A91] focus:border-[#2F8052] focus:bg-white focus:outline-none"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 py-2 text-xs font-medium text-[#172B24] focus:border-[#2F8052] focus:bg-white focus:outline-none"
              >
                <option value="">All Statuses</option>
                <option value="Needs Attention">Needs Attention</option>
                <option value="Pending Review">Pending Review</option>
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
                <option value="Not Started">Not Started</option>
              </select>

              {(search || statusFilter) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('');
                  }}
                >
                  Clear
                </Button>
              )}
            </div>

            {/* Linear Progress Table */}
            {loading ? (
              <div className="py-16 flex justify-center">
                <LoadingSpinner text="Computing verified student progress..." />
              </div>
            ) : rows.length === 0 ? (
              <AdminEmptyState
                icon={Users}
                title="No student progress records found"
                description={
                  search || statusFilter
                    ? 'No enrolled students match your current search or status filter.'
                    : 'Students enrolled in the selected technical domain will appear here.'
                }
              />
            ) : (
              <div className="rounded-2xl border border-[#E5EBE7] bg-white shadow-[0_5px_18px_rgba(32,70,49,0.03)] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#EDF1EE] bg-[#F7FAF8] text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#52635A]">
                        <th className="py-3.5 pl-6 pr-4">Student</th>
                        <th className="py-3.5 px-4">Current Phase</th>
                        <th className="py-3.5 px-4 whitespace-nowrap">Tasks (Approved / Total)</th>
                        <th className="py-3.5 px-4 whitespace-nowrap">Progress %</th>
                        <th className="py-3.5 px-4 whitespace-nowrap">Pending / Needs Attn</th>
                        <th className="py-3.5 px-4 whitespace-nowrap">Earned Badges</th>
                        <th className="py-3.5 px-4 whitespace-nowrap">Last Activity</th>
                        <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
                        <th className="py-3.5 pl-4 pr-6 text-right">
                          <span className="sr-only">Inspect</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF1EE]">
                      {rows.map((row) => (
                        <tr
                          key={row.user_id}
                          onClick={() => navigate(`/student-progress/${row.user_id}`)}
                          className="cursor-pointer hover:bg-[#F7FAF8]/80 transition-colors"
                        >
                          <td className="py-4 pl-6 pr-4">
                            <div className="flex items-center gap-3 min-w-[190px]">
                              <UserAvatar
                                avatarUrl={row.avatar_url}
                                name={row.full_name === 'Profile Pending' ? row.email : row.full_name}
                                size="sm"
                                shape="circle"
                                tone={row.full_name === 'Profile Pending' ? 'subtle' : 'accent'}
                              />
                              <div className="min-w-0">
                                {row.full_name === 'Profile Pending' ? (
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-xs text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                                      Profile Pending
                                    </span>
                                  </div>
                                ) : (
                                  <div className="font-bold text-sm text-[#172B24] truncate">
                                    {row.full_name}
                                  </div>
                                )}
                                <div className="text-[11px] text-[#64756B] truncate mt-0.5">
                                  {row.student_id && row.student_id !== 'N/A' ? `${row.student_id} · ` : ''}{row.email}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-4 px-4 max-w-[200px]">
                            <span className="text-xs font-medium text-[#172B24] block truncate">
                              {row.current_phase_title}
                            </span>
                            {!currentDomain && row.enrolled_domains?.length > 0 && (
                              <span className="text-[10px] text-[#64756B] block truncate">
                                {row.enrolled_domains.map((d) => d.name).join(', ')}
                              </span>
                            )}
                          </td>

                          <td className="py-4 px-4 whitespace-nowrap font-bold text-[#172B24]">
                            {row.tasks_approved} / {row.tasks_total}
                          </td>

                          <td className="py-4 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-2.5 min-w-[130px]">
                              <div className="h-2 w-24 rounded-full bg-[#E5EBE7] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[#2F8052] transition-all"
                                  style={{ width: `${row.progress_percent}%` }}
                                />
                              </div>
                              <span className="text-xs font-bold text-[#172B24]">
                                {row.progress_percent}%
                              </span>
                            </div>
                          </td>

                          <td className="py-4 px-4 whitespace-nowrap">
                            {row.pending_review_count === 0 && row.needs_attention_count === 0 ? (
                              <span className="text-xs text-[#64756B]">—</span>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                {row.pending_review_count > 0 && (
                                  <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                    {row.pending_review_count} pending
                                  </span>
                                )}
                                {row.needs_attention_count > 0 && (
                                  <span className="inline-flex items-center rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                    {row.needs_attention_count} needs attn
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="py-4 px-4 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 font-semibold text-[#172B24]">
                              <Award className="w-3.5 h-3.5 text-[#2F8052]" />
                              {row.earned_badges_count}
                            </span>
                          </td>

                          <td className="py-4 px-4 whitespace-nowrap text-[#52635A]">
                            {formatShortDate(row.last_activity_at)}
                          </td>

                          <td className="py-4 px-4 whitespace-nowrap">
                            <AdminStatusPill tone={getProgressTone(row.status)}>
                              {row.status}
                            </AdminStatusPill>
                          </td>

                          <td className="py-4 pl-4 pr-6 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/student-progress/${row.user_id}`);
                              }}
                              title="Inspect student progress"
                              aria-label={`Inspect ${row.full_name}`}
                              className="grid h-8 w-8 ml-auto place-items-center rounded-lg border border-[#E5EBE7] bg-white text-[#52635A] hover:border-[#BFD9C8] hover:text-[#172B24] transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default StudentProgressPage;

