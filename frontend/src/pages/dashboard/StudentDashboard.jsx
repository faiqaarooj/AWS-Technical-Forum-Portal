import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import { useTheme } from '../../context/ThemeContext';
import { StudentJourneyView } from '../../components/student/StudentJourneyView';
import {
  dashboardAPI,
  announcementsAPI,
  sessionResourcesAPI,
  tasksAPI,
  submissionsAPI,
} from '../../services/api';
import { LoadingSpinner } from '../../components/common/StatCard';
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

const formatBytes = (bytes) => {
  if (!bytes || bytes === 0) return '';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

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
  const { isWhite, isBlack } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const currentTab = searchParams.get('tab') || 'Dashboard';

  // Smoothly route legacy query-param tabs to their dedicated full-featured pages
  useEffect(() => {
    if (currentTab === 'Tasks') {
      navigate('/tasks', { replace: true });
    } else if (currentTab === 'Submissions') {
      navigate('/submissions', { replace: true });
    } else if (currentTab === 'Announcements') {
      navigate('/announcements', { replace: true });
    } else if (currentTab === 'Events') {
      navigate('/events', { replace: true });
    } else if (currentTab === 'Teams') {
      navigate('/teams', { replace: true });
    }
  }, [currentTab, navigate]);

  // State
  const [data, setData] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeDomainTab, setActiveDomainTab] = useState('');

  // Modals
  const [selectedChallenge, setSelectedChallenge] = useState(null);
  const [submitMode, setSubmitMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [submissionNotes, setSubmissionNotes] = useState('');
  const [evidenceFile, setEvidenceFile] = useState(null);

  const [selectedSession, setSelectedSession] = useState(null);
  const [selectedBadge, setSelectedBadge] = useState(null);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [pageNumber, setPageNumber] = useState(1);

  const handleOpenDocument = (session, resource) => {
    const sessId = session?.id || resource?.session_id || resource?.sessionId;
    const fileUrl = sessionResourcesAPI.getFileUrl(sessId, resource.id, false);
    const filename = resource.filename || resource.original_name || resource.title || '';
    const ext = filename.split('.').pop()?.toLowerCase();
    setPreviewDoc({
      session: session || { id: sessId },
      resource,
      url: fileUrl,
      ext,
      filename,
    });
    setZoomLevel(100);
    setPageNumber(1);
  };

  const handleDownloadDocument = async (session, resource) => {
    try {
      toast.loading('Downloading document...', { id: 'download' });
      const sessId = session?.id || resource?.session_id || resource?.sessionId;
      await sessionResourcesAPI.downloadFile(sessId, resource.id, resource.filename || resource.title);
      toast.success('Download complete!', { id: 'download' });
    } catch {
      toast.error('Download failed. Ensure you have proper permissions.', { id: 'download' });
    }
  };

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      const [dashRes, annRes] = await Promise.all([
        dashboardAPI.getStudentDashboard({ domain_id: currentDomain?.id || undefined }),
        announcementsAPI.list().catch(() => ({ data: [] })),
      ]);
      setData(dashRes.data);
      const annList = Array.isArray(annRes.data) ? annRes.data : annRes.data?.items || [];
      setAnnouncements(annList);
    } catch {
      toast.error('Failed to load your learning journey dashboard');
    } finally {
      setLoading(false);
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
      setActiveDomainTab(enrolled_domains[0].name || enrolled_domains[0].domain_name || 'Web Development');
    }
  }, [currentDomain, enrolled_domains]);

  // Student Profile Context
  const studentName = user?.profile?.full_name || user?.email?.split('@')[0] || 'Builder';
  const studentRollNo = user?.profile?.student_id || user?.profile?.roll_number || 'LGU-22-CS-041';
  const studentAvatar = user?.profile?.avatar_url || 'https://images.unsplash.com/photo-1621960883434-e910537c8052?auto=format&fit=crop&w=180&h=180&q=80';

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
    const matched = (domains || enrolled_domains || []).find(
      (d) => (d.name || d.domain_name) === activeDomainTab
    );
    const domainName = matched?.name || matched?.domain_name || activeDomainTab || 'Web Development';

    // Domain accent color and monogram
    let color = '#7357e8';
    let lead = 'Domain Lead';
    if (domainName.toLowerCase().includes('cloud')) {
      color = '#0284c7';
      lead = 'Cloud Architecture Lead';
    } else if (domainName.toLowerCase().includes('devops')) {
      color = '#10b981';
      lead = 'DevOps & SRE Lead';
    } else if (domainName.toLowerCase().includes('web')) {
      color = '#6366f1';
      lead = 'Full-Stack Web Lead';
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
      lead,
      assigned: assignedCount,
      completed: completedCount,
      monogram,
      stage: 'Foundation & Initial Evaluation',
    };
  }, [activeDomainTab, domains, enrolled_domains, challenges]);

  // Handlers
  const handleToggleTaskChecklist = async (taskId, itemId, currentCompleted) => {
    try {
      await tasksAPI.toggleChecklist(taskId, itemId, !currentCompleted);
      setData((prev) => {
        if (!prev) return prev;
        const updated = (prev.challenges || []).map((ch) => {
          if (ch.id !== taskId) return ch;
          const updatedChecklist = (ch.checklist || []).map((item) =>
            item.id === itemId ? { ...item, completed: !currentCompleted } : item
          );
          return { ...ch, checklist: updatedChecklist };
        });
        return { ...prev, challenges: updated };
      });
      setSelectedChallenge((prev) => {
        if (!prev || prev.id !== taskId) return prev;
        const updatedChecklist = (prev.checklist || []).map((item) =>
          item.id === itemId ? { ...item, completed: !currentCompleted } : item
        );
        return { ...prev, checklist: updatedChecklist };
      });
      toast.success(!currentCompleted ? 'Milestone marked complete!' : 'Milestone marked pending');
    } catch {
      toast.error('Failed to update milestone');
    }
  };

  const handleSubmitWork = async (e) => {
    e.preventDefault();
    if (!selectedChallenge) return;
    if (!evidenceUrl && !evidenceFile && !submissionNotes) {
      toast.error('Please provide evidence URL, file, or implementation notes');
      return;
    }

    try {
      setSubmitting(true);
      const formData = new FormData();
      formData.append('task_id', selectedChallenge.id);
      if (evidenceUrl) formData.append('link', evidenceUrl);
      if (submissionNotes) formData.append('note', submissionNotes);
      if (evidenceFile) formData.append('files', evidenceFile);

      await submissionsAPI.submitWork(formData);
      toast.success('Evidence submitted for Domain Lead evaluation!');
      setSelectedChallenge(null);
      setSubmitMode(false);
      setEvidenceUrl('');
      setSubmissionNotes('');
      setEvidenceFile(null);
      fetchDashboardData();
    } catch (err) {
      const msg = err.response?.data?.detail || 'Failed to submit evidence';
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center">
        <LoadingSpinner text="Loading your learning journey..." />
      </div>
    );
  }

  if (currentTab === 'Journey') {
    return (
      <StudentJourneyView
        currentDomain={currentDomain}
        enrolledDomains={enrolled_domains.length > 0 ? enrolled_domains : domains}
        onSelectDomain={selectDomain}
      />
    );
  }

  // Sessions for Week 1 (ensure 2 cards)
  const session1 = learning_sessions.find((s) => s.session_number === 1) || learning_sessions[0] || null;
  const session2 = learning_sessions.find((s) => s.session_number === 2) || learning_sessions[1] || null;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* 1. WELCOME HERO SECTION */}
      <section className="welcome">
        <div className="welcome-copy">
          <div className="flex items-center gap-2 mb-2">
            <span className="welcome-meta span text-[11px] font-bold py-1 px-3 bg-white/10 rounded-full border border-white/20">
              Phase {current_phase} · Week {current_week}
            </span>
            <div className="w-5 h-5 rounded-md bg-emerald-500/20 border border-emerald-500/40 p-0.5 flex items-center justify-center">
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
            <span>{studentRollNo}</span>
            <span>Foundation & Initial Evaluation</span>
          </div>
        </div>

        <div className="welcome-art">
          <div className="orb orb-one" />
          <div className="orb orb-two" />
          <div className="student-card">
            <img src={studentAvatar} alt={studentName} />
            <div>
              <small>Verified Student</small>
              <strong>{studentName}</strong>
              <span>
                {enrolled_domains.length > 0
                  ? enrolled_domains.map((d) => d.name || d.domain_name).join(' · ')
                  : 'Web Development · Cloud Computing'}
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

          {/* Actionable Challenges Card */}
          <section className="journey-card">
            <div className="section-title">
              <div>
                <span className="eyebrow">Practical work</span>
                <h2>Challenges requiring action</h2>
              </div>
              <button
                className="text-button"
                onClick={() => navigate('/tasks')}
              >
                View all <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="challenge-list">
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
                actionableChallenges.map((item) => {
                  const decision = item.submission?.review?.decision;
                  const status =
                    decision === 'changes_requested' || decision === 'revision_required'
                      ? 'Changes Requested'
                      : decision === 'rejected'
                        ? 'Rejected'
                        : decision === 'approved'
                          ? 'Approved'
                          : item.submission
                            ? 'Under Review'
                            : item.status === 'in_progress'
                              ? 'In Progress'
                              : item.status === 'not_started'
                                ? 'Not Started'
                                : item.status || 'Not Started';

                  return (
                    <button
                      key={item.id}
                      className="challenge-row"
                      onClick={() => {
                        setSelectedChallenge(item);
                        setSubmitMode(false);
                      }}
                    >
                      <span className="challenge-icon">
                        <FileText className="w-4 h-4" />
                      </span>
                      <span className="challenge-main">
                        <small className="flex items-center gap-1.5 flex-wrap">
                          <span>{item.domain_name || item.domain || 'Core'} · {item.is_mandatory ? 'Mandatory' : 'Optional'}</span>
                          {item.submission_format && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-purple-500/15 text-purple-400 border border-purple-500/30 font-medium">
                              {item.submission_format.replace('_', ' ')}
                            </span>
                          )}
                          {item.related_resource && (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenDocument({ id: item.session_id }, item.related_resource);
                              }}
                              className="text-[9px] px-1.5 py-0.2 rounded bg-indigo-500/15 text-indigo-400 border border-indigo-500/30 font-medium hover:underline flex items-center gap-0.5"
                            >
                              <FileText className="w-2.5 h-2.5" />
                              Doc: {item.related_resource.title}
                            </span>
                          )}
                        </small>
                        <strong>{item.title}</strong>
                        <span>
                          {item.deadline ? `Deadline: ${new Date(item.deadline).toLocaleDateString()}` : 'Week 1 submission window'}
                        </span>
                      </span>
                      <StatusPill status={status} />
                      <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                    </button>
                  );
                })
              )}
            </div>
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
                onClick={() => navigate('/dashboard?tab=Journey')}
              >
                Manage view
              </button>
            </div>

            {/* Domain Tabs */}
            <div className="domain-tabs">
              {(domains.length > 0 ? domains : [{ name: 'Web Development' }, { name: 'Cloud Computing' }]).map((item) => {
                const name = item.name || item.domain_name;
                const short = name.replace(' Development', '').replace(' Computing', '');
                return (
                  <button
                    key={name}
                    className={activeDomainTab === name ? 'active' : ''}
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
          </section>

          {/* Week 1 Learning Sessions Card */}
          <section className="journey-card">
            <div className="section-title">
              <div>
                <span className="eyebrow">Week 1</span>
                <h2>Learning sessions</h2>
              </div>
              <button
                className="text-button"
                onClick={() => navigate('/dashboard?tab=Journey')}
              >
                All sessions
              </button>
            </div>

            <div className="divide-y divide-[var(--border-color)]">
              {/* Session 01 */}
              <button
                className="session-row"
                onClick={() => setSelectedSession(session1 || { session_number: 1 })}
              >
                <span className="session-number">01</span>
                <span>
                  <small>{session1?.title || 'Session 01 · Orientation & Track Setup'}</small>
                  <strong>{session1?.title || 'AWS Foundations & Cloud Architecture'}</strong>
                  <em>
                    {session1?.session_date
                      ? new Date(session1.session_date).toLocaleString()
                      : 'Completed session'}
                  </em>
                </span>
                <StatusPill status={session1?.completed ? 'Completed' : 'Completed'} />
              </button>

              {/* Session 02 */}
              <button
                className="session-row"
                onClick={() => setSelectedSession(session2 || { session_number: 2 })}
              >
                <span className="session-number">02</span>
                <span>
                  <small>{session2?.title || 'Session 02 · Practical Implementation'}</small>
                  <strong>{session2?.title || 'Hands-on Building & Evidence Evaluation'}</strong>
                  <em>
                    {session2?.session_date
                      ? new Date(session2.session_date).toLocaleString()
                      : 'Upcoming scheduled session'}
                  </em>
                </span>
                <StatusPill status={session2?.completed ? 'Completed' : 'Upcoming'} />
              </button>
            </div>
          </section>

          {/* Pinned Announcement Card */}
          {announcements.length > 0 && (
            <section className="announcement-card">
              <span className="pin-label">Pinned announcement</span>
              <h3>{announcements[0].title}</h3>
              <p className="line-clamp-2">
                {announcements[0].content || announcements[0].description}
              </p>
              <button
                className="text-button text-xs"
                onClick={() => setSelectedAnnouncement(announcements[0])}
              >
                Read full announcement <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </section>
          )}
        </div>
      </div>

      {/* ======================================================================
          INTERACTIVE MODALS
          ====================================================================== */}

      {/* 1. Challenge Detail & Submission Modal */}
      {selectedChallenge && (
        <div className="figma-modal-layer">
          <div
            className="figma-modal-scrim"
            onClick={() => {
              setSelectedChallenge(null);
              setSubmitMode(false);
            }}
          />
          <div className="figma-modal">
            <button
              className="figma-modal-close"
              onClick={() => {
                setSelectedChallenge(null);
                setSubmitMode(false);
              }}
            >
              <X className="w-4 h-4" />
            </button>

            {!submitMode ? (
              <>
                <div className="modal-heading">
                  <div>
                    <span className="eyebrow">
                      {selectedChallenge.is_mandatory || selectedChallenge.mandatory
                        ? 'Mandatory challenge'
                        : 'Optional challenge'}
                    </span>
                    <h2 className="text-xl font-extrabold mt-1">{selectedChallenge.title}</h2>
                  </div>
                  <StatusPill
                    status={
                      selectedChallenge.submission?.review?.decision === 'changes_requested'
                        ? 'Changes Requested'
                        : selectedChallenge.submission?.review?.decision === 'approved'
                          ? 'Approved'
                          : selectedChallenge.submission
                            ? 'Under Review'
                            : selectedChallenge.status || 'Not Started'
                    }
                  />
                </div>

                <p className="text-sm text-[var(--text-secondary)] leading-relaxed mt-2">
                  {selectedChallenge.description}
                </p>

                <div className="detail-grid">
                  <div>
                    <small>Assigned domain</small>
                    <strong>{selectedChallenge.domain_name || selectedChallenge.domain || 'All Tracks'}</strong>
                  </div>
                  <div>
                    <small>Difficulty</small>
                    <strong className="capitalize">{selectedChallenge.difficulty || 'Intermediate'}</strong>
                  </div>
                  <div>
                    <small>Submission deadline</small>
                    <strong>
                      {selectedChallenge.deadline
                        ? new Date(selectedChallenge.deadline).toLocaleDateString()
                        : 'Week 1 Evaluation Window'}
                    </strong>
                  </div>
                  <div>
                    <small>Completion impact</small>
                    <strong>
                      {selectedChallenge.is_mandatory || selectedChallenge.mandatory
                        ? 'Required for Week 1'
                        : 'Does not block completion'}
                    </strong>
                  </div>
                  {selectedChallenge.submission_format && (
                    <div>
                      <small>Submission format</small>
                      <strong className="capitalize">{selectedChallenge.submission_format.replace('_', ' ')}</strong>
                    </div>
                  )}
                </div>

                {/* Related Learning Document */}
                {selectedChallenge.related_resource && (
                  <div className="p-3.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 flex items-center justify-between gap-3 mt-4">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase font-bold text-indigo-400 block tracking-wider">
                          Source Reference Document
                        </span>
                        <span className="text-xs font-bold text-[var(--text-primary)] truncate block">
                          {selectedChallenge.related_resource.title}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenDocument({ id: selectedChallenge.session_id }, selectedChallenge.related_resource)}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1 shrink-0 shadow-sm transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview Doc</span>
                    </button>
                  </div>
                )}

                {/* Review Feedback if changes were requested */}
                {selectedChallenge.submission?.review?.comments && (
                  <div className="feedback-box">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-400 block mb-1">
                      Domain Lead Evaluation Feedback
                    </span>
                    <p>{selectedChallenge.submission.review.comments}</p>
                  </div>
                )}

                {/* Checklist Milestones */}
                {selectedChallenge.checklist && selectedChallenge.checklist.length > 0 && (
                  <div className="mt-4 mb-6">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                      Required Deliverables & Milestones
                    </h4>
                    <div className="space-y-2">
                      {selectedChallenge.checklist.map((item) => (
                        <label
                          key={item.id}
                          className="flex items-center gap-3 p-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-secondary)] cursor-pointer hover:border-[var(--color-accent)] transition-colors"
                        >
                          <input
                            type="checkbox"
                            checked={!!item.completed}
                            onChange={() => handleToggleTaskChecklist(selectedChallenge.id, item.id, item.completed)}
                            className="rounded border-[var(--border-color)] text-[var(--color-accent)] focus:ring-[var(--color-accent)]"
                          />
                          <span className={`text-xs font-medium ${item.completed ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>
                            {item.text || item.title}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-[var(--border-color)]">
                  <button
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-color)]"
                    onClick={() => setSelectedChallenge(null)}
                  >
                    Close
                  </button>
                  {selectedChallenge.submission?.review?.decision !== 'approved' && (
                    <button
                      className="px-5 py-2 rounded-xl text-xs font-bold bg-[#2F8052] text-white hover:bg-[#276B45] shadow-xs flex items-center gap-2"
                      onClick={() => setSubmitMode(true)}
                    >
                      {selectedChallenge.submission?.review?.decision === 'changes_requested'
                        ? 'Resubmit Work'
                        : 'Submit Work'}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </>
            ) : (
              <form onSubmit={handleSubmitWork} className="space-y-4">
                <div>
                  <span className="eyebrow">
                    {selectedChallenge.submission?.review?.decision === 'changes_requested'
                      ? 'Resubmission'
                      : 'New submission'}
                  </span>
                  <h2 className="text-xl font-extrabold mt-1">Submit practical work</h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                    Add the evidence your Domain Lead needs to evaluate {selectedChallenge.title}.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Evidence or Repository Link
                  </label>
                  <input
                    type="url"
                    value={evidenceUrl}
                    onChange={(e) => setEvidenceUrl(e.target.value)}
                    placeholder="https://github.com/... or cloud deployed link"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--input-bg)] text-[var(--text-primary)] text-xs focus:outline-none focus:border-[var(--color-accent)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Implementation Notes
                  </label>
                  <textarea
                    rows={4}
                    value={submissionNotes}
                    onChange={(e) => setSubmissionNotes(e.target.value)}
                    placeholder="Summarize your work, key decisions, and testing steps..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--input-bg)] text-[var(--text-primary)] text-xs focus:outline-none focus:border-[var(--color-accent)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                    Attach Supporting File (Optional)
                  </label>
                  <label className="border-2 border-dashed border-[var(--border-color)] hover:border-[var(--color-accent)] rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer transition-colors bg-[var(--surface-secondary)] text-center">
                    <UploadCloud className="w-6 h-6 text-[var(--text-muted)] mb-1" />
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {evidenceFile ? evidenceFile.name : 'Click to upload proof (PDF, ZIP, PNG)'}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)] mt-0.5">Maximum file size 25MB</span>
                    <input
                      type="file"
                      className="hidden"
                      onChange={(e) => setEvidenceFile(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>

                <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/20 text-xs text-purple-300 flex items-start gap-2.5">
                  <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Submitting sends this work directly to your Domain Lead. Students cannot approve their own work.
                  </span>
                </div>

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-[var(--border-color)]">
                  <button
                    type="button"
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-color)]"
                    onClick={() => setSubmitMode(false)}
                    disabled={submitting}
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl text-xs font-bold bg-[#2F8052] text-white hover:bg-[#276B45] shadow-xs disabled:opacity-50 flex items-center gap-2"
                    disabled={submitting}
                  >
                    {submitting ? 'Sending...' : 'Send for evaluation'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* 2. Session Detail Modal */}
      {selectedSession && (
        <div className="figma-modal-layer">
          <div className="figma-modal-scrim" onClick={() => setSelectedSession(null)} />
          <div className="figma-modal">
            <button className="figma-modal-close" onClick={() => setSelectedSession(null)}>
              <X className="w-4 h-4" />
            </button>

            <div className="modal-heading">
              <div>
                <span className="eyebrow">Week 1 · Session 0{selectedSession.session_number || 1}</span>
                <h2 className="text-xl font-extrabold mt-1">
                  {selectedSession.title || 'Learning Session Details'}
                </h2>
              </div>
              <StatusPill status={selectedSession.completed ? 'Completed' : 'Upcoming'} />
            </div>

            <p className="text-sm text-[var(--text-secondary)] leading-relaxed mt-2">
              {selectedSession.description ||
                'Two core learning sessions, practical challenge specifications, and Domain Lead evaluations form the complete Week 1 curriculum.'}
            </p>

            <div className="detail-grid">
              <div>
                <small>Learning period</small>
                <strong>Phase 1 · Week 1</strong>
              </div>
              <div>
                <small>Date and time</small>
                <strong>
                  {selectedSession.session_date
                    ? new Date(selectedSession.session_date).toLocaleString()
                    : 'Week 1 schedule'}
                </strong>
              </div>
              <div>
                <small>Meeting Location</small>
                <strong>{selectedSession.meeting_url ? 'Virtual Meeting' : 'Campus Lab / Discord'}</strong>
              </div>
              <div>
                <small>Session status</small>
                <strong className="capitalize">{selectedSession.status || 'Active'}</strong>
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
          <div className="figma-modal-scrim" onClick={() => setPreviewDoc(null)} />
          <div className="figma-modal !max-w-4xl !w-[94vw]">
            <button className="figma-modal-close" onClick={() => setPreviewDoc(null)}>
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

                <a
                  href={previewDoc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg border border-[var(--border-color)] text-xs font-semibold hover:bg-white/10 flex items-center gap-1 text-[var(--text-primary)] transition-colors"
                >
                  <span>New Tab</span>
                  <ExternalLink className="w-3 h-3" />
                </a>

                <button
                  type="button"
                  onClick={() => handleDownloadDocument(previewDoc.session, previewDoc.resource)}
                  className="px-3 py-1.5 rounded-lg bg-[#f4c453] hover:bg-[#e5b746] text-black text-xs font-bold flex items-center gap-1 shadow-sm transition-colors"
                >
                  <Download className="w-3 h-3" />
                  <span>Download</span>
                </button>
              </div>
            </div>

            {/* Viewer Body */}
            <div className="rounded-xl overflow-hidden bg-black/50 border border-[var(--border-color)] min-h-[500px] flex items-center justify-center">
              {['pdf', 'txt', 'md'].includes(previewDoc.ext) ? (
                <iframe
                  src={previewDoc.ext === 'pdf' ? `${previewDoc.url}#page=${pageNumber}&zoom=${zoomLevel}` : previewDoc.url}
                  className="w-full h-[65vh] rounded-xl border-0 bg-white"
                  title={previewDoc.resource?.title || previewDoc.filename}
                />
              ) : ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif'].includes(previewDoc.ext) ? (
                <div className="overflow-auto max-h-[68vh] w-full p-4 text-center">
                  <img
                    src={previewDoc.url}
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
                      className="px-4 py-2 rounded-xl bg-[#f4c453] hover:bg-[#e5b746] text-black text-xs font-bold flex items-center gap-1.5"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download File</span>
                    </button>
                    <a
                      href={previewDoc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 rounded-xl border border-[var(--border-color)] text-xs font-bold hover:bg-white/10 text-[var(--text-primary)] flex items-center gap-1.5"
                    >
                      <span>Open in Browser</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-3 mt-3 border-t border-[var(--border-color)]">
              <button
                type="button"
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-color)]"
                onClick={() => setPreviewDoc(null)}
              >
                Close Preview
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
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] mt-1 mb-4">
              <span>{selectedAnnouncement.created_at ? new Date(selectedAnnouncement.created_at).toLocaleDateString() : 'Active Announcement'}</span>
              <span>·</span>
              <span>By {selectedAnnouncement.author_name || 'AWS Community Leads'}</span>
            </div>

            <p className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">
              {selectedAnnouncement.content || selectedAnnouncement.description}
            </p>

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
    </div>
  );
};

export default StudentDashboard;
