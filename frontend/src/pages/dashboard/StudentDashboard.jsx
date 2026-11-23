import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import { StudentJourneyView } from '../../components/student/StudentJourneyView';
import {
  TaskDocumentPreviewModal,
  TaskDetailsAndSubmitModal,
  getStudentTaskStatusMeta,
} from '../../components/student/StudentTaskModals';
import {
  StudentSessionsView,
  StudentResourcesView,
  StudentDomainsView,
  StudentAchievementsView,
  StudentProfileView,
  StudentSettingsView,
} from '../../components/student/StudentWorkspaceViews';
import TopBar from '../../components/layout/TopBar';
import {
  dashboardAPI,
  announcementsAPI,
  sessionResourcesAPI,
  curriculumAPI,
  tasksAPI,
} from '../../services/api';
import { LoadingSpinner } from '../../components/common/StatCard';
import UserAvatar from '../../components/common/UserAvatar';
import logoImg from '../../assets/logo.png';
import {
  Check,
  CheckCircle2,
  Clock,
  Lock,
  ArrowRight,
  ExternalLink,
  Calendar,
  Layers,
  Award,
  Video,
  FileCheck,
  Megaphone,
  Send,
  Star,
  Globe,
  Cloud,
  Terminal,
  BookOpen,
  FileText,
  Download,
  Eye,
  Link as LinkIcon,
  File,
  X,
  ChevronRight,
  AlertTriangle,
  UploadCloud,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { formatBytes } from '../../utils/studentFormatters';

const getFileTypeBadge = (resource) => {
  if (resource.type === 'link') {
    return {
      label: 'LINK',
      color: 'bg-indigo-500/15 border-indigo-500/30 text-indigo-400',
      icon: LinkIcon,
    };
  }
  const filename = resource.filename || resource.original_name || resource.title || '';
  const ext = filename.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'pdf':
      return { label: 'PDF', color: 'bg-rose-500/15 border-rose-500/30 text-rose-400', icon: FileText };
    case 'docx':
    case 'doc':
      return { label: 'DOCX', color: 'bg-blue-500/15 border-blue-500/30 text-blue-400', icon: FileText };
    case 'pptx':
    case 'ppt':
      return { label: 'PPTX', color: 'bg-amber-500/15 border-amber-500/30 text-amber-400', icon: FileText };
    case 'xlsx':
    case 'xls':
      return { label: 'XLSX', color: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400', icon: FileText };
    default:
      return { label: ext?.toUpperCase() || 'FILE', color: 'bg-purple-500/15 border-purple-500/30 text-purple-400', icon: File };
  }
};

function StatusPill({ status }) {
  const normalized = (status || 'Not Started').toLowerCase().replace(/\s+/g, '-');
  return <span className={`status status-${normalized}`}>{status}</span>;
}

export const StudentDashboard = () => {
  const { user } = useAuth();
  const { currentDomain, domains, selectDomain } = useDomain();
  const navigate = useNavigate();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const currentTab = searchParams.get('tab') || 'Dashboard';

  // State
  const [data, setData] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [myStarAwards, setMyStarAwards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeDomainTab, setActiveDomainTab] = useState('');

  // Modals
  const [selectedChallengeId, setSelectedChallengeId] = useState(null);
  const [challengeModalMode, setChallengeModalMode] = useState('details');
  const [docPreviewTask, setDocPreviewTask] = useState(null);

  const [selectedSession, setSelectedSession] = useState(null);
  const [selectedBadge, setSelectedBadge] = useState(null);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [pageNumber, setPageNumber] = useState(1);

  const handleOpenDocument = async (session, resource) => {
    const isCurriculum = resource?.source === 'curriculum';
    const sessId = session?.id || resource?.session_id || resource?.sessionId;
    const filename = resource.filename || resource.file_name || resource.original_name || resource.title || '';
    const ext = filename.split('.').pop()?.toLowerCase();
    setPreviewDoc({
      session: session || (sessId ? { id: sessId } : null),
      resource,
      blobUrl: null,
      loading: true,
      error: null,
      ext,
      filename,
    });
    setZoomLevel(100);
    setPageNumber(1);

    if (['pdf', 'txt', 'md', 'png', 'jpg', 'jpeg', 'webp', 'svg', 'gif'].includes(ext)) {
      try {
        const res = isCurriculum
          ? await curriculumAPI.fetchResourceBlob(resource.id, false)
          : await sessionResourcesAPI.fetchFileBlob(sessId, resource.id, false);
        const objUrl = URL.createObjectURL(res.data);
        setPreviewDoc((prev) => (prev ? { ...prev, blobUrl: objUrl, loading: false } : null));
      } catch (err) {
        setPreviewDoc((prev) =>
          prev ? { ...prev, loading: false, error: err.response?.data?.detail || 'Unable to load preview.' } : null
        );
      }
    } else {
      setPreviewDoc((prev) => (prev ? { ...prev, loading: false } : null));
    }
  };

  const handleCloseDocument = () => {
    if (previewDoc?.blobUrl) {
      URL.revokeObjectURL(previewDoc.blobUrl);
    }
    setPreviewDoc(null);
  };

  const handleDownloadDocument = async (session, resource) => {
    try {
      toast.loading('Downloading document...', { id: 'download' });
      const filename = resource.filename || resource.file_name || resource.title;
      if (resource?.source === 'curriculum') {
        await curriculumAPI.downloadResourceFile(resource.id, filename);
      } else {
        const sessId = session?.id || resource?.session_id || resource?.sessionId;
        await sessionResourcesAPI.downloadFile(sessId, resource.id, filename);
      }
      toast.success('Download complete!', { id: 'download' });
    } catch {
      toast.error('Download failed. Ensure you have proper permissions.', { id: 'download' });
    }
  };

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      const [dashRes, annRes, starRes] = await Promise.all([
        dashboardAPI.getStudentDashboard({ domain_id: currentDomain?.id || undefined }),
        announcementsAPI.list().catch(() => ({ data: [] })),
        curriculumAPI.getMyStarAwards({ domain_id: currentDomain?.id || undefined }).catch(() => ({ data: { items: [] } })),
      ]);
      setData(dashRes.data);
      const annList = Array.isArray(annRes.data) ? annRes.data : annRes.data?.items || [];
      setAnnouncements(annList);
      setMyStarAwards(starRes.data?.items || []);
    } catch {
      toast.error('Failed to load your learning journey dashboard');
    } finally {
      setLoading(false);
    }
  };

  const handleDismissStarNotification = async (awardId) => {
    try {
      await curriculumAPI.markStarAwardSeen(awardId);
      setMyStarAwards((prev) =>
        prev.map((a) => (a.id === awardId ? { ...a, is_unseen: false, student_seen_at: new Date().toISOString() } : a))
      );
    } catch {
      toast.error('Could not acknowledge achievement notification.');
    }
  };

  const handleToggleTaskChecklist = async (taskId, itemId, currentCompleted) => {
    try {
      await tasksAPI.toggleChecklist(taskId, itemId, !currentCompleted);
      // Optimistically update local dashboard state
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          challenges: (prev.challenges || []).map((t) => {
            if (t.id === taskId) {
              const updatedChecklist = (t.checklist || []).map((c) =>
                c.id === itemId ? { ...c, is_completed: !currentCompleted } : c
              );
              return { ...t, checklist: updatedChecklist };
            }
            return t;
          }),
        };
      });
    } catch {
      toast.error('Failed to update checklist item');
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [currentDomain]);

  const {
    current_phase = 1,
    current_week = 1,
    progress = { percent: 0, mandatory_total: 0, mandatory_approved: 0 },
    challenges = [],
    learning_sessions = [],
    badges = [],
    enrolled_domains = [],
  } = data || {};

  // Active domain calculation
  useEffect(() => {
    if (currentDomain?.name) {
      setActiveDomainTab(currentDomain.name);
    } else if (enrolled_domains.length > 0 && !activeDomainTab) {
      setActiveDomainTab(enrolled_domains[0].name || enrolled_domains[0].domain_name || '');
    } else if (domains.length > 0 && !activeDomainTab) {
      setActiveDomainTab(domains[0].name || domains[0].domain_name || '');
    }
  }, [currentDomain, enrolled_domains, domains]);

  // Student Profile Context
  const studentName = user?.profile?.full_name || user?.full_name || 'Student Builder';
  const studentRollNo = user?.profile?.student_id || user?.profile?.roll_number || null;
  const studentAvatar = user?.avatar_url || user?.profile?.avatar_url || null;

  // Metrics calculation
  const mandatoryChallenges = useMemo(() => {
    return challenges.filter((c) => c.is_mandatory || c.mandatory);
  }, [challenges]);

  const metrics = useMemo(() => {
    const assigned = mandatoryChallenges.length > 0 ? mandatoryChallenges.length : (progress.mandatory_total ?? 0);
    const approved = mandatoryChallenges.filter(
      (c) =>
        c.submission?.review?.decision === 'approved' ||
        (c.status || '').toLowerCase() === 'approved'
    ).length;
    const changes = mandatoryChallenges.filter(
      (c) =>
        ['changes_requested', 'revision_required', 'rejected'].includes(c.submission?.review?.decision) ||
        ['changes_requested', 'changes requested', 'revision_required', 'rejected'].includes((c.status || '').toLowerCase())
    ).length;
    const review = mandatoryChallenges.filter(
      (c) => {
        const decision = c.submission?.review?.decision;
        const st = (c.status || '').toLowerCase();
        const isApproved = decision === 'approved' || st === 'approved';
        const isNeedsAttention = ['changes_requested', 'revision_required', 'rejected'].includes(decision) ||
          ['changes_requested', 'changes requested', 'revision_required', 'rejected'].includes(st);
        if (isApproved || isNeedsAttention) return false;
        return Boolean(c.submission) || st === 'under review' || st === 'submitted';
      }
    ).length;
    const pending = Math.max(0, assigned - approved - review - changes);

    const completedSessions = learning_sessions.filter((s) => s.completed || s.status === 'completed').length;
    const totalSessions = learning_sessions.length;

    return {
      assigned,
      approved,
      pending,
      review,
      changes,
      sessionsCompleted: completedSessions,
      sessionsTotal: totalSessions,
    };
  }, [mandatoryChallenges, progress, learning_sessions]);

  // Actionable Challenges
  const actionableChallenges = useMemo(() => {
    return challenges.filter((c) => {
      const isApproved =
        c.submission?.review?.decision === 'approved' ||
        (c.status || '').toLowerCase() === 'approved';
      return !isApproved;
    });
  }, [challenges]);

  // Current domain track details
  const activeDomainInfo = useMemo(() => {
    const available = enrolled_domains.length > 0 ? enrolled_domains : domains;
    const matched =
      available.find((d) => (d.name || d.domain_name) === activeDomainTab) ||
      available[0] ||
      null;
    const domainName = matched?.name || matched?.domain_name || activeDomainTab || '';
    if (!domainName) return null;

    // Domain accent color and monogram
    let color = '#7357e8';
    if (domainName.toLowerCase().includes('cloud')) {
      color = '#0284c7';
    } else if (domainName.toLowerCase().includes('devops')) {
      color = '#10b981';
    } else if (domainName.toLowerCase().includes('web')) {
      color = '#6366f1';
    }

    const domainChallenges = challenges.filter(
      (c) => (c.domain_name || c.domain) === domainName
    );
    const assignedCount = domainChallenges.length;
    const completedCount = domainChallenges.filter(
      (c) =>
        c.submission?.review?.decision === 'approved' ||
        (c.status || '').toLowerCase() === 'approved'
    ).length;

    const monogram = domainName
      .split(' ')
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    return {
      name: domainName,
      color,
      lead: matched?.lead_name || matched?.domain_lead || 'Assigned Lead',
      assigned: assignedCount,
      completed: completedCount,
      monogram,
      stage: `Phase ${current_phase} · Week ${current_week}`,
    };
  }, [activeDomainTab, domains, enrolled_domains, challenges, current_phase, current_week]);

  if (loading) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center">
        <LoadingSpinner text="Loading your learning journey..." />
      </div>
    );
  }

  const effectiveDomains = enrolled_domains.length > 0 ? enrolled_domains : domains;

  const TAB_TITLES = {
    Dashboard: 'Dashboard',
    Journey: 'My Learning Journey',
    Sessions: 'Learning Sessions',
    Resources: 'Learning Resources',
    Domains: 'My Domains',
    Achievements: 'My Achievements',
    Profile: 'My Profile',
    Settings: 'Settings',
  };

  return (
    <div className="flex-1 flex flex-col min-h-screen bg-[var(--app-bg)]">
      <TopBar
        title={TAB_TITLES[currentTab] || 'Student Workspace'}
        breadcrumb={`Student Portal / ${TAB_TITLES[currentTab] || currentTab}`}
      />

      <div className="p-4 sm:p-6 lg:p-8 flex-1">
        {currentTab === 'Journey' ? (
          <StudentJourneyView
            currentDomain={currentDomain}
            enrolledDomains={effectiveDomains}
            onSelectDomain={selectDomain}
          />
        ) : currentTab === 'Sessions' ? (
          <StudentSessionsView
            currentDomain={currentDomain}
            enrolledDomains={effectiveDomains}
            onOpenDocument={handleOpenDocument}
            onDownloadDocument={handleDownloadDocument}
          />
        ) : currentTab === 'Resources' ? (
          <StudentResourcesView
            currentDomain={currentDomain}
            enrolledDomains={effectiveDomains}
            onOpenDocument={handleOpenDocument}
            onDownloadDocument={handleDownloadDocument}
          />
        ) : currentTab === 'Domains' ? (
          <StudentDomainsView
            currentDomain={currentDomain}
            enrolledDomains={effectiveDomains}
            onSelectDomain={selectDomain}
          />
        ) : currentTab === 'Achievements' ? (
          <StudentAchievementsView
            currentDomain={currentDomain}
            enrolledDomains={effectiveDomains}
            dashboardBadges={badges}
          />
        ) : currentTab === 'Profile' ? (
          <StudentProfileView enrolledDomains={effectiveDomains} />
        ) : currentTab === 'Settings' ? (
          <StudentSettingsView />
        ) : (
          <div className="space-y-6 max-w-7xl mx-auto pb-12">
            {/* Star Achievement Notification Banner (only when unseen admin star awards exist) */}
            {myStarAwards.filter((a) => a.is_unseen).length > 0 && (
              <div className="space-y-2.5">
                {myStarAwards
                  .filter((a) => a.is_unseen)
                  .map((award) => (
                    <div
                      key={award.id}
                      className="rounded-2xl border border-amber-200 bg-amber-50/90 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-600">
                          <Star className="w-5 h-5 fill-amber-400 text-amber-500" />
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-extrabold uppercase tracking-wider text-amber-800">
                              New Star Achievement Earned
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-amber-600 font-extrabold text-xs">
                              {Array.from({ length: award.stars }).map((_, i) => (
                                <Star key={i} className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                              ))}
                              <span className="ml-1">{award.stars} / 5</span>
                            </span>
                          </div>
                          <p className="text-sm font-extrabold text-slate-900">
                            {award.target_title}
                            {award.domain_name ? ` · ${award.domain_name}` : ''}
                          </p>
                          {award.reason && (
                            <p className="text-xs text-slate-700">{award.reason}</p>
                          )}
                          <p className="text-[11px] text-slate-500">
                            Awarded on{' '}
                            {award.awarded_at
                              ? new Date(award.awarded_at).toLocaleDateString()
                              : 'Recently'}
                            {award.awarded_by_name ? ` by ${award.awarded_by_name}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => navigate('/dashboard?tab=Achievements')}
                          className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 transition-colors"
                        >
                          View Achievements
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDismissStarNotification(award.id)}
                          className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors"
                          title="Acknowledge notification"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}

            {/* 1. ROYAL PURPLE GRADIENT WELCOME HERO SECTION */}
            <section className="welcome">
              <div className="welcome-copy">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-[11px] font-bold py-1 px-3 bg-white/15 text-white rounded-full border border-white/25 backdrop-blur-xs">
                    Phase {current_phase} · Week {current_week}
                  </span>
                  <div className="w-6 h-6 rounded-lg bg-white/15 border border-white/25 p-1 flex items-center justify-center">
                    <img src={logoImg} alt="Logo" className="w-full h-full object-contain" />
                  </div>
                </div>
                <h1>Welcome back, {studentName}</h1>
                <p>
                  {metrics.approved > 0
                    ? `${metrics.approved} of your mandatory challenges are approved! `
                    : 'Welcome to your community learning workspace. '}
                  {metrics.changes > 0
                    ? `${metrics.changes} challenge needs your attention with revisions. `
                    : ''}
                  {metrics.review > 0
                    ? `${metrics.review} submission is currently under review by your Domain Lead.`
                    : 'Complete your assigned practical challenges to earn Phase 1 completion.'}
                </p>
                <div className="welcome-meta">
                  {studentRollNo && <span>{studentRollNo}</span>}
                  <span>Phase {current_phase} · Week {current_week}</span>
                </div>
              </div>

              <div className="welcome-art">
          <div className="orb orb-one" />
          <div className="orb orb-two" />
          <div className="student-card">
            <UserAvatar
              avatarUrl={studentAvatar}
              name={studentName}
              size="lg"
              shape="rounded"
              tone="accent"
            />
            <div>
              <small>Verified Student</small>
              <strong>{studentName}</strong>
              <span>
                {effectiveDomains.length > 0
                  ? effectiveDomains.map((d) => d.name || d.domain_name).join(' · ')
                  : 'No track assigned yet'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. SIX-ITEM METRIC GRID */}
      <section className="metric-grid">
        <div className="metric-card">
          <div>
            <div className="metric-label">Mandatory assigned</div>
            <div className="metric-value">{metrics.assigned}</div>
            <div className="metric-note">Optional work excluded</div>
          </div>
          <div className="metric-icon">
            <Layers className="w-4 h-4" />
          </div>
        </div>

        <div className="metric-card accent">
          <div>
            <div className="metric-label">Approved</div>
            <div className="metric-value text-emerald-400">{metrics.approved}</div>
            <div className="metric-note">Domain Lead approved</div>
          </div>
          <div className="metric-icon">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
        </div>

        <div className="metric-card">
          <div>
            <div className="metric-label">Pending</div>
            <div className="metric-value">{metrics.pending}</div>
            <div className="metric-note">Not started / in progress</div>
          </div>
          <div className="metric-icon">
            <FileText className="w-4 h-4" />
          </div>
        </div>

        <div className="metric-card">
          <div>
            <div className="metric-label">Awaiting review</div>
            <div className="metric-value text-purple-400">{metrics.review}</div>
            <div className="metric-note">Submitted evidence</div>
          </div>
          <div className="metric-icon">
            <Clock className="w-4 h-4 text-purple-400" />
          </div>
        </div>

        <div className={`metric-card ${metrics.changes > 0 ? 'warning' : ''}`}>
          <div>
            <div className="metric-label">Needs attention</div>
            <div className={`metric-value ${metrics.changes > 0 ? 'text-amber-400' : ''}`}>
              {metrics.changes}
            </div>
            <div className="metric-note">Changes requested</div>
          </div>
          <div className="metric-icon">
            <AlertTriangle className={`w-4 h-4 ${metrics.changes > 0 ? 'text-amber-400' : ''}`} />
          </div>
        </div>

        <div className="metric-card">
          <div>
            <div className="metric-label">Sessions</div>
            <div className="metric-value">
              {metrics.sessionsCompleted} / {metrics.sessionsTotal}
            </div>
            <div className="metric-note">Completion status</div>
          </div>
          <div className="metric-icon">
            <Calendar className="w-4 h-4" />
          </div>
        </div>
      </section>

      {/* 3. DASHBOARD MAIN TWO-COLUMN GRID */}
      <div className="dashboard-grid">
        {/* Left Column: Learning Journey + Actionable Challenges */}
        <div className="dashboard-stack">
          {/* Learning Journey Card */}
          <section className="journey-card">
            <div className="section-title">
              <div>
                <span className="eyebrow">My learning journey</span>
                <h2>Foundation & Initial Evaluation</h2>
              </div>
              <button
                className="text-button"
                onClick={() => navigate('/dashboard?tab=Journey')}
              >
                Complete journey <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="journey-visual">
              <div className="journey-node active">
                <i>
                  <Check className="w-4 h-4" />
                </i>
                <div>
                  <small>Current period</small>
                  <strong>Week 1</strong>
                  <span>2 learning sessions · practical evaluation</span>
                </div>
              </div>

              <div className="journey-line">
                <span
                  style={{
                    width: `${Math.min(100, Math.round((metrics.approved / Math.max(1, metrics.assigned)) * 100))}%`,
                  }}
                />
              </div>

              <div className="journey-node locked">
                <i>
                  <Lock className="w-3.5 h-3.5" />
                </i>
                <div>
                  <small>Coming next</small>
                  <strong>Under Planning</strong>
                  <span>Designed after Phase 1 evaluation</span>
                </div>
              </div>
            </div>

            <div className="progress-caption">
              <span>Practical completion</span>
              <strong>
                {metrics.approved} of {metrics.assigned} mandatory challenges approved
              </strong>
            </div>
          </section>

          {/* Actionable Challenges Card — Clean Minimal Rows (Click to Open Details, Document & Submit) */}
          <section className="journey-card">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
              <h2 className="text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
                Challenges requiring action
              </h2>
              <button
                type="button"
                className="text-xs font-bold text-[var(--color-accent-text)] hover:text-[var(--color-accent-hover)] transition-colors cursor-pointer"
                onClick={() => navigate('/tasks')}
              >
                View all challenges
              </button>
            </div>

            {challenges.length === 0 ? (
              <div className="py-8 text-center">
                <div className="w-12 h-12 rounded-full bg-slate-500/10 border border-slate-500/20 text-slate-400 flex items-center justify-center mx-auto mb-3">
                  <FileText className="w-6 h-6" />
                </div>
                <h4 className="font-bold text-sm text-[var(--text-primary)]">No practical challenges assigned</h4>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  No tasks are currently published for this technical track. Check back soon!
                </p>
              </div>
            ) : actionableChallenges.length === 0 ? (
              <div className="py-8 text-center">
                <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-3">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h4 className="font-bold text-sm text-[var(--text-primary)]">All mandatory tasks approved!</h4>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  You have satisfied all current practical requirements. Great job!
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {actionableChallenges.map((item) => {
                  const statusMeta = getStudentTaskStatusMeta(item);

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate('/tasks')}
                      className="w-full py-4 px-2 -mx-2 rounded-xl flex items-center justify-between gap-4 text-left hover:bg-[var(--surface-hover)]/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <span className="w-11 h-11 rounded-2xl bg-[var(--color-accent-light)] text-[var(--color-accent-text)] flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--text-muted)] truncate">
                            {(item.domain_name || item.domain || 'Core').toUpperCase()} ·{' '}
                            {item.is_mandatory !== false ? 'MANDATORY' : 'OPTIONAL'}
                          </p>
                          <h4 className="text-[15px] font-extrabold text-[var(--text-primary)] mt-0.5 truncate">
                            {item.title}
                          </h4>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold shrink-0 ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Domains + Sessions + Announcements */}
        <div className="dashboard-stack">
          {/* Enrolled Tracks (My Domains) Card */}
          <section className="domain-card">
            <div className="section-title">
              <div>
                <span className="eyebrow">My domains</span>
                <h2>Enrolled tracks</h2>
              </div>
              <button
                className="text-button"
                onClick={() => navigate('/dashboard?tab=Domains')}
              >
                Manage view
              </button>
            </div>

            {/* Domain Tabs & Feature Card */}
            {effectiveDomains.length === 0 ? (
              <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                No enrolled domains yet. Contact your administrator for track assignment.
              </div>
            ) : (
              <>
                <div className="domain-tabs">
                  {effectiveDomains.map((item) => {
                    const name = item.name || item.domain_name;
                    const short = name.replace(' Development', '').replace(' Computing', '');
                    return (
                      <button
                        key={item.id || name}
                        className={activeDomainInfo?.name === name ? 'active' : ''}
                        onClick={() => {
                          setActiveDomainTab(name);
                          if (selectDomain && item.id) selectDomain(item);
                        }}
                      >
                        {short}
                      </button>
                    );
                  })}
                </div>

                {activeDomainInfo && (
                  <>
                    {/* Domain Feature Card */}
                    <div
                      className="domain-feature"
                      style={{
                        background: `linear-gradient(135deg, ${activeDomainInfo.color}, #1e293b)`,
                      }}
                    >
                      <div className="domain-monogram">
                        {activeDomainInfo.monogram}
                      </div>
                      <div>
                        <small>Current stage</small>
                        <h3>{activeDomainInfo.name}</h3>
                        <p>{activeDomainInfo.stage}</p>
                      </div>
                    </div>

                    {/* Domain Stats */}
                    <div className="domain-stats">
                      <div>
                        <strong>{activeDomainInfo.lead}</strong>
                        <span>Domain Lead</span>
                      </div>
                      <div>
                        <strong>{activeDomainInfo.assigned}</strong>
                        <span>Assigned</span>
                      </div>
                      <div>
                        <strong>{activeDomainInfo.completed}</strong>
                        <span>Approved</span>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </section>

          {/* Learning Sessions Card */}
          <section className="journey-card">
            <div className="section-title">
              <div>
                <span className="eyebrow">Week {current_week}</span>
                <h2>Learning sessions</h2>
              </div>
              <button
                className="text-button"
                onClick={() => navigate('/dashboard?tab=Sessions')}
              >
                All sessions
              </button>
            </div>

            {learning_sessions.length === 0 ? (
              <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                No learning sessions scheduled yet for this track.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-color)]">
                {learning_sessions.slice(0, 4).map((sess, idx) => {
                  const num = String(sess.session_number || idx + 1).padStart(2, '0');
                  return (
                    <button
                      key={sess.id || idx}
                      className="session-row"
                      onClick={() => setSelectedSession(sess)}
                    >
                      <span className="session-number">{num}</span>
                      <span>
                        <small>Session {num}</small>
                        <strong>{sess.title}</strong>
                        <em>
                          {sess.session_date
                            ? new Date(sess.session_date).toLocaleString()
                            : 'Date to be scheduled'}
                        </em>
                      </span>
                      <StatusPill status={sess.completed ? 'Completed' : 'Upcoming'} />
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Pinned Announcement Card */}
          {announcements.length > 0 && (
            <section className="announcement-card">
              <span className="pin-label">Pinned announcement</span>
              <h3>{announcements[0].title}</h3>
              <p className="line-clamp-2">
                {announcements[0].body || announcements[0].content || announcements[0].description}
              </p>
              <div className="flex items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] min-w-0">
                  <UserAvatar
                    avatarUrl={announcements[0].author_avatar_url}
                    name={announcements[0].author_name || 'Community Admin'}
                    size="xs"
                    shape="circle"
                    tone="brand"
                  />
                  <span className="truncate font-semibold text-[var(--text-primary)]">
                    Posted by: {announcements[0].author_name || 'Community Admin'}
                  </span>
                </div>
                <button
                  className="text-button text-xs shrink-0"
                  onClick={() => setSelectedAnnouncement(announcements[0])}
                >
                  Read full announcement <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
          </div>
        )}
      </div>

      {/* ======================================================================
          INTERACTIVE MODALS
          ====================================================================== */}

      {/* 1. Session Detail Modal */}
      {selectedSession && (
        <div className="figma-modal-layer">
          <div className="figma-modal-scrim" onClick={() => setSelectedSession(null)} />
          <div className="figma-modal">
            <button className="figma-modal-close" onClick={() => setSelectedSession(null)}>
              <X className="w-4 h-4" />
            </button>

            <div className="modal-heading">
              <div>
                <span className="eyebrow">
                  Week {selectedSession.week_number || current_week} · Session {String(selectedSession.session_number || 1).padStart(2, '0')}
                </span>
                <h2 className="text-xl font-extrabold mt-1">
                  {selectedSession.title || 'Learning Session Details'}
                </h2>
              </div>
              <StatusPill status={selectedSession.completed ? 'Completed' : 'Upcoming'} />
            </div>

            {selectedSession.description && (
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed mt-2">
                {selectedSession.description}
              </p>
            )}

            <div className="detail-grid">
              <div>
                <small>Learning period</small>
                <strong>Phase {selectedSession.phase_number || current_phase} · Week {selectedSession.week_number || current_week}</strong>
              </div>
              <div>
                <small>Date and time</small>
                <strong>
                  {selectedSession.session_date
                    ? new Date(selectedSession.session_date).toLocaleString()
                    : 'Date to be scheduled'}
                </strong>
              </div>
              <div>
                <small>Meeting Location</small>
                <strong>{selectedSession.meeting_url ? 'Virtual Meeting' : 'To be announced'}</strong>
              </div>
              <div>
                <small>Session status</small>
                <strong className="capitalize">{selectedSession.status || (selectedSession.completed ? 'Completed' : 'Upcoming')}</strong>
              </div>
            </div>

            {selectedSession.meeting_url && (
              <a
                href={selectedSession.meeting_url}
                target="_blank"
                rel="noreferrer"
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-bold text-xs hover:bg-emerald-500/20 transition-colors my-4"
              >
                <Video className="w-4 h-4" />
                Join Live Session Meeting
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}

            {/* Session Resources */}
            <div className="mt-4 mb-6">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                Session Learning Resources
              </h4>
              {selectedSession.resources && selectedSession.resources.length > 0 ? (
                <div className="space-y-2">
                  {selectedSession.resources.map((res) => {
                    const badge = getFileTypeBadge(res);
                    const BadgeIcon = badge.icon;
                    return (
                      <div
                        key={res.id}
                        className="flex items-center justify-between p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-secondary)]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className={`px-2 py-1 rounded text-[10px] font-bold border ${badge.color} flex items-center gap-1`}>
                            <BadgeIcon className="w-3 h-3" />
                            {badge.label}
                          </span>
                          <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {res.title || res.filename}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {res.type === 'document' ? (
                            <button
                              type="button"
                              onClick={() => handleOpenDocument(selectedSession, res)}
                              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-color)] hover:border-[#f4c453] text-[var(--text-secondary)] hover:text-[#f4c453] text-xs font-semibold flex items-center gap-1 transition-colors"
                              title="Preview Document with Zoom & Page Navigation"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Preview</span>
                            </button>
                          ) : (
                            <a
                              href={res.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-color)] hover:border-[#f4c453] text-[var(--text-secondary)] hover:text-[#f4c453] text-xs font-semibold flex items-center gap-1 transition-colors"
                              title="Open External URL"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDownloadDocument(selectedSession, res)}
                            className="p-1.5 rounded-lg border border-[var(--border-color)] hover:border-emerald-400 text-[var(--text-secondary)] hover:text-emerald-400 transition-colors"
                            title="Download File"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-secondary)] text-center text-xs text-[var(--text-muted)]">
                  Resources will be made accessible here by the session speaker.
                </div>
              )}
            </div>

            <div className="flex justify-end pt-3 border-t border-[var(--border-color)]">
              <button
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-color)]"
                onClick={() => setSelectedSession(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. In-App Document Preview Modal with Zoom, Scroll & Page Controls */}
      {previewDoc && (
        <div className="figma-modal-layer">
          <div className="figma-modal-scrim" onClick={handleCloseDocument} />
          <div className="figma-modal !max-w-4xl !w-[94vw]">
            <button className="figma-modal-close" onClick={handleCloseDocument}>
              <X className="w-4 h-4" />
            </button>

            {/* Header Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b border-[var(--border-color)]">
              <div className="flex items-center gap-2 truncate">
                <span className="pin-label !mb-0">{previewDoc.ext?.toUpperCase() || 'DOCUMENT'}</span>
                <h3 className="text-base font-extrabold text-[var(--text-primary)] truncate">
                  {previewDoc.filename || previewDoc.resource?.title}
                </h3>
                {previewDoc.resource?.file_size ? (
                  <span className="text-xs text-[var(--text-muted)]">({formatBytes(previewDoc.resource.file_size)})</span>
                ) : null}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Zoom Controls */}
                <div className="flex items-center gap-1 bg-[var(--surface-secondary)] p-1 rounded-lg border border-[var(--border-color)]">
                  <button
                    type="button"
                    onClick={() => setZoomLevel((z) => Math.max(50, z - 25))}
                    title="Zoom Out"
                    className="p-1 hover:bg-white/10 rounded text-[var(--text-secondary)] hover:text-white"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] font-mono px-1 text-[var(--text-primary)]">{zoomLevel}%</span>
                  <button
                    type="button"
                    onClick={() => setZoomLevel((z) => Math.min(250, z + 25))}
                    title="Zoom In"
                    className="p-1 hover:bg-white/10 rounded text-[var(--text-secondary)] hover:text-white"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomLevel(100)}
                    title="Reset Zoom"
                    className="text-[10px] px-1 hover:bg-white/10 rounded text-[var(--text-muted)] hover:text-white"
                  >
                    Reset
                  </button>
                </div>

                {/* Page Navigation */}
                {previewDoc.ext === 'pdf' && (
                  <div className="flex items-center gap-1.5 bg-[var(--surface-secondary)] px-2 py-1 rounded-lg border border-[var(--border-color)]">
                    <span className="text-[11px] text-[var(--text-muted)]">Page</span>
                    <input
                      type="number"
                      min="1"
                      value={pageNumber}
                      onChange={(e) => setPageNumber(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-12 bg-transparent text-center text-xs text-white rounded border border-[var(--border-color)] px-1 py-0.5 focus:outline-none"
                    />
                  </div>
                )}

                {previewDoc.blobUrl && (
                  <button
                    type="button"
                    onClick={() => window.open(previewDoc.blobUrl, '_blank')}
                    className="px-3 py-1.5 rounded-lg border border-[var(--border-color)] text-xs font-semibold hover:bg-white/10 flex items-center gap-1 text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <span>New Tab</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleDownloadDocument(previewDoc.session, previewDoc.resource)}
                  className="px-3 py-1.5 rounded-lg bg-[#f4c453] hover:bg-[#e5b746] text-black text-xs font-bold flex items-center gap-1 shadow-sm transition-colors cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Download</span>
                </button>
              </div>
            </div>

            {/* Viewer Body */}
            <div className="rounded-xl overflow-hidden bg-black/50 border border-[var(--border-color)] min-h-[500px] flex items-center justify-center">
              {previewDoc.loading ? (
                <div className="text-center py-12 space-y-3">
                  <div className="w-8 h-8 mx-auto border-2 border-[#f4c453] border-t-transparent rounded-full animate-spin" />
                  <p className="text-xs font-semibold text-[var(--text-muted)]">Loading secure preview...</p>
                </div>
              ) : previewDoc.error ? (
                <div className="text-center p-8 max-w-md space-y-3">
                  <p className="text-xs text-rose-400 font-semibold">{previewDoc.error}</p>
                  <button
                    type="button"
                    onClick={() => handleDownloadDocument(previewDoc.session, previewDoc.resource)}
                    className="px-4 py-2 rounded-xl bg-[#f4c453] hover:bg-[#e5b746] text-black text-xs font-bold"
                  >
                    Download File
                  </button>
                </div>
              ) : ['pdf', 'txt', 'md'].includes(previewDoc.ext) && previewDoc.blobUrl ? (
                <iframe
                  src={previewDoc.ext === 'pdf' ? `${previewDoc.blobUrl}#page=${pageNumber}&zoom=${zoomLevel}` : previewDoc.blobUrl}
                  className="w-full h-[65vh] rounded-xl border-0 bg-white"
                  title={previewDoc.resource?.title || previewDoc.filename}
                />
              ) : ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif'].includes(previewDoc.ext) && previewDoc.blobUrl ? (
                <div className="overflow-auto max-h-[68vh] w-full p-4 text-center">
                  <img
                    src={previewDoc.blobUrl}
                    alt={previewDoc.resource?.title}
                    style={{ transform: `scale(${zoomLevel / 100})`, transformOrigin: 'top center' }}
                    className="max-h-[60vh] mx-auto object-contain transition-transform"
                  />
                </div>
              ) : (
                <div className="text-center p-8 max-w-md space-y-4">
                  <div className="w-16 h-16 rounded-2xl bg-[#f4c453]/15 text-[#f4c453] flex items-center justify-center mx-auto">
                    <FileText className="w-8 h-8" />
                  </div>
                  <div>
                    <h4 className="text-base font-bold text-[var(--text-primary)]">{previewDoc.resource?.title}</h4>
                    <p className="text-xs text-[var(--text-muted)] mt-1">
                      This document is in {previewDoc.ext?.toUpperCase() || 'Office'} format. Click below to download or view in your local reader.
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => handleDownloadDocument(previewDoc.session, previewDoc.resource)}
                      className="px-4 py-2 rounded-xl bg-[#f4c453] hover:bg-[#e5b746] text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download File</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-3 mt-3 border-t border-[var(--border-color)]">
              <button
                type="button"
                onClick={handleCloseDocument}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-color)] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {selectedAnnouncement && (
        <div className="figma-modal-layer">
          <div className="figma-modal-scrim" onClick={() => setSelectedAnnouncement(null)} />
          <div className="figma-modal">
            <button className="figma-modal-close" onClick={() => setSelectedAnnouncement(null)}>
              <X className="w-4 h-4" />
            </button>

            <span className="pin-label">Official Announcement</span>
            <h2 className="text-xl font-extrabold mt-1 text-[var(--text-primary)]">
              {selectedAnnouncement.title}
            </h2>
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] mt-2 mb-4">
              <UserAvatar
                avatarUrl={selectedAnnouncement.author_avatar_url}
                name={selectedAnnouncement.author_name || 'Community Admin'}
                size="xs"
                shape="circle"
                tone="brand"
              />
              <span className="font-semibold text-[var(--text-primary)]">
                Posted by: {selectedAnnouncement.author_name || 'Community Admin'}
              </span>
              <span>·</span>
              <span>
                {selectedAnnouncement.published_at || selectedAnnouncement.created_at
                  ? new Date(selectedAnnouncement.published_at || selectedAnnouncement.created_at).toLocaleDateString()
                  : 'Active Announcement'}
              </span>
            </div>

            <p className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">
              {selectedAnnouncement.body || selectedAnnouncement.content || selectedAnnouncement.description}
            </p>

            {selectedAnnouncement.link_url && (
              <div className="pt-3">
                <a
                  href={selectedAnnouncement.link_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#E2F2E8] text-[#276B45] hover:bg-[#d0ead8] transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {selectedAnnouncement.link_text || 'Visit Attached Link'}
                </a>
              </div>
            )}

            <div className="flex justify-end pt-4 mt-6 border-t border-[var(--border-color)]">
              <button
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-color)]"
                onClick={() => setSelectedAnnouncement(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unified Task Details / Submission Modal & Authorized Document Preview Modal */}
      {selectedChallengeId && (() => {
        const activeTask = challenges.find((c) => c.id === selectedChallengeId);
        return activeTask ? (
          <TaskDetailsAndSubmitModal
            task={activeTask}
            initialMode={challengeModalMode}
            onClose={() => setSelectedChallengeId(null)}
            onOpenDocument={(t) => setDocPreviewTask(t)}
            onToggleChecklist={handleToggleTaskChecklist}
            onSubmitted={fetchDashboardData}
          />
        ) : null;
      })()}

      {docPreviewTask && (
        <TaskDocumentPreviewModal
          task={docPreviewTask}
          onClose={() => setDocPreviewTask(null)}
        />
      )}
    </div>
  );
};

export default StudentDashboard;
