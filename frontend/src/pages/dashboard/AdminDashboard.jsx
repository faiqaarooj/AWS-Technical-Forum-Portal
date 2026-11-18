import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { dashboardAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import UserAvatar from '../../components/common/UserAvatar';
import { LoadingSpinner } from '../../components/common/StatCard';
import {
  AdminPageHeading,
  AdminMetricCard,
  AdminStatusPill,
  AdminSectionCard,
  AdminEmptyState,
} from '../../components/admin/AdminUI';
import {
  Users,
  FileCheck,
  CheckSquare,
  Video,
  Sparkles,
  PlusCircle,
  UserPlus,
  Megaphone,
  Shield,
  ClipboardList,
  Clock,
  Calendar,
  ChevronRight,
  AlertTriangle,
  Lock,
  BookOpen,
} from 'lucide-react';
import toast from 'react-hot-toast';

const formatShortDate = (iso) => {
  if (!iso) return 'Not scheduled';
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return 'Not scheduled';
  }
};

export const AdminDashboard = () => {
  const { user, isSuperAdmin, isMainAdmin, isDomainAdmin } = useAuth();
  const { currentDomain, domains } = useDomain();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeQueueTab, setActiveQueueTab] = useState('reviews');

  const fetchDashboard = useCallback(async () => {
    try {
      setLoading(true);
      const res = await dashboardAPI.getAdminDashboard({
        domain_id: currentDomain?.id || undefined,
      });
      setData(res.data);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load admin overview metrics');
    } finally {
      setLoading(false);
    }
  }, [currentDomain]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const metrics = data?.metrics || {};
  const scope = data?.scope || {};
  const recentSubmissions = data?.recent_submissions || [];
  const upcomingDeadlines = data?.upcoming_deadlines || [];
  const scheduledSessions = data?.scheduled_sessions || [];
  const studentsNeedingFollowup = data?.students_needing_followup || [];

  const hasNoAssignedDomains =
    scope.has_assigned_domains === false || (isDomainAdmin && domains.length === 0);

  const displayName =
    user?.full_name ||
    user?.profile?.full_name ||
    user?.display_name ||
    (isSuperAdmin ? 'Super Admin' : isMainAdmin ? 'Main Admin' : 'Domain Admin');

  const eyebrow = currentDomain
    ? `${currentDomain.name} Workspace`
    : isSuperAdmin
      ? 'Global Administration'
      : 'Community Operations';

  const headingDescription = hasNoAssignedDomains
    ? 'No domain workspace is assigned to this account yet. Contact a Super Admin to gain domain access.'
    : currentDomain
      ? `Live student activity, submission reviews, deadlines, and sessions scoped strictly to ${currentDomain.name}.`
      : 'Live community metrics, pending reviews, upcoming deadlines, and active sessions across all technical domains.';

  const quickActions = [
    {
      label: 'Learning Journey',
      note: currentDomain ? `Manage phases & weeks in ${currentDomain.name}` : 'Manage curriculum phases & weeks',
      path: '/learning-journey',
      icon: Sparkles,
      show: !hasNoAssignedDomains,
    },
    {
      label: 'Create Task',
      note: 'Publish a new challenge or assignment',
      path: '/tasks?openCreate=true',
      icon: PlusCircle,
      show: !hasNoAssignedDomains,
    },
    {
      label: 'Review Submissions',
      note:
        metrics.pending_reviews > 0
          ? `${metrics.pending_reviews} pending student review${metrics.pending_reviews === 1 ? '' : 's'}`
          : 'Inspect and evaluate student deliverables',
      path: '/submissions',
      icon: FileCheck,
      show: !hasNoAssignedDomains,
    },
    {
      label: 'Invite Student',
      note: 'Add a builder to the directory or domain',
      path: '/students?openInvite=true',
      icon: UserPlus,
      show: !hasNoAssignedDomains,
    },
    {
      label: 'Post Announcement',
      note: currentDomain ? `Notify ${currentDomain.name} learners` : 'Broadcast a community update',
      path: '/announcements',
      icon: Megaphone,
      show: !hasNoAssignedDomains,
    },
    {
      label: 'Admin Team & Roles',
      note: 'Assign Main Admins and Domain Admins',
      path: '/admins',
      icon: Shield,
      show: isSuperAdmin,
    },
    {
      label: 'System Audit Logs',
      note: 'Inspect privileged administrative actions',
      path: '/audit-logs',
      icon: ClipboardList,
      show: isSuperAdmin,
    },
  ].filter((a) => a.show);

  const queueTabs = [
    { id: 'reviews', label: 'Pending Reviews', count: recentSubmissions.length },
    { id: 'deadlines', label: 'Upcoming Deadlines', count: upcomingDeadlines.length },
    { id: 'followup', label: 'Needs Follow-Up', count: studentsNeedingFollowup.length },
  ];

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title="Overview"
        subtitle={
          currentDomain
            ? `${currentDomain.name} administrative workspace`
            : 'Community-wide administrative workspace'
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full space-y-6">
        <AdminPageHeading
          eyebrow={eyebrow}
          title={`Welcome back, ${displayName}`}
          description={headingDescription}
          actions={
            !hasNoAssignedDomains && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={FileCheck}
                  onClick={() => navigate('/submissions')}
                >
                  Review Desk
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  icon={Sparkles}
                  onClick={() => navigate('/learning-journey')}
                >
                  Manage Journey
                </Button>
              </>
            )
          }
        />

        {hasNoAssignedDomains ? (
          <AdminEmptyState
            icon={Lock}
            title="Workspace Access Pending Domain Assignment"
            description="Your Domain Admin account currently has no assigned technical domains. All domain data remains fail-closed until a Super Admin assigns your domain in Admin Team & Roles."
          />
        ) : loading ? (
          <LoadingSpinner
            text={`Loading live metrics for ${currentDomain?.name || 'All Domains'}...`}
          />
        ) : (
          <>
            {/* 4 Live KPI Metric Cards (100% DB-backed) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              <AdminMetricCard
                label={currentDomain ? `${currentDomain.name} Students` : 'Active Students'}
                value={metrics.active_students ?? 0}
                note={`${metrics.total_students ?? 0} enrolled · ${metrics.pending_invitations ?? 0} pending invite`}
                icon={Users}
                onClick={() => navigate('/students')}
              />
              <AdminMetricCard
                label="Pending Reviews"
                value={metrics.pending_reviews ?? 0}
                note={
                  currentDomain
                    ? `Unreviewed latest submissions in ${currentDomain.name}`
                    : 'Unreviewed latest student submissions'
                }
                icon={FileCheck}
                accent={metrics.pending_reviews > 0 ? 'amber' : 'forest'}
                onClick={() => navigate('/submissions')}
              />
              <AdminMetricCard
                label="Open Tasks"
                value={metrics.open_tasks ?? 0}
                note={`${metrics.overdue_tasks ?? 0} overdue · ${metrics.upcoming_deadlines_count ?? 0} due soon`}
                icon={CheckSquare}
                accent={metrics.overdue_tasks > 0 ? 'rose' : 'sky'}
                onClick={() => navigate('/tasks')}
              />
              <AdminMetricCard
                label="Published Sessions"
                value={metrics.scheduled_sessions_count ?? 0}
                note={`${metrics.active_phases_count ?? 0} active phases · ${metrics.active_teams ?? 0} teams`}
                icon={Video}
                onClick={() => navigate('/sessions')}
              />
            </div>

            {/* Main Operational Grid */}
            <div className="grid grid-cols-1 xl:grid-cols-[1.4fr_0.9fr] gap-5">
              {/* Left Column: Actionable Needs Attention Queue */}
              <div className="space-y-5 min-w-0">
                <AdminSectionCard
                  eyebrow="Needs Attention"
                  title="Operational Queue"
                  subtitle={
                    currentDomain
                      ? `Live items requiring action in ${currentDomain.name}`
                      : 'Live items requiring administrative action across domains'
                  }
                  action={
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          activeQueueTab === 'reviews'
                            ? '/submissions'
                            : activeQueueTab === 'deadlines'
                              ? '/tasks'
                              : '/students'
                        )
                      }
                      className="text-xs font-bold text-[#2F8052] hover:underline"
                    >
                      Open full list
                    </button>
                  }
                >
                  {/* Tabs */}
                  <div className="mb-4 flex flex-wrap gap-1.5 border-b border-[#EDF1EE] pb-3">
                    {queueTabs.map((tab) => {
                      const active = activeQueueTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveQueueTab(tab.id)}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                            active
                              ? 'bg-[#E2F2E8] text-[#276B45]'
                              : 'text-[#64756B] hover:bg-[#F7FAF8] hover:text-[#172B24]'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span
                            className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                              active ? 'bg-white text-[#276B45]' : 'bg-[#EDF1EE] text-[#52635A]'
                            }`}
                          >
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Tab 1: Pending Reviews */}
                  {activeQueueTab === 'reviews' &&
                    (recentSubmissions.length > 0 ? (
                      <div className="divide-y divide-[#EDF1EE]">
                        {recentSubmissions.map((sub) => (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => navigate(`/submissions?selected=${sub.id}`)}
                            className="w-full py-3 px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#F7FAF8] transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <UserAvatar
                                avatarUrl={sub.submitter_avatar_url}
                                name={sub.submitter_name || 'Student'}
                                size="sm"
                                shape="circle"
                                tone="accent"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-bold text-[#172B24] truncate">
                                    {sub.task_title || 'Task Submission'}
                                  </span>
                                  {sub.domain_name && (
                                    <span className="rounded bg-[#E2F2E8] px-1.5 py-0.5 text-[10px] font-bold text-[#276B45]">
                                      {sub.domain_name}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#64756B]">
                                  <span>{sub.submitter_name}</span>
                                  <span>·</span>
                                  <span>v{sub.version}</span>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {formatShortDate(sub.submitted_at)}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <AdminStatusPill>
                              {(sub.review_status || 'submitted').replace(/_/g, ' ')}
                            </AdminStatusPill>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <AdminEmptyState
                        icon={FileCheck}
                        title="All submissions reviewed"
                        description={
                          currentDomain
                            ? `No submissions awaiting review in ${currentDomain.name}.`
                            : 'No pending student submissions right now.'
                        }
                      />
                    ))}

                  {/* Tab 2: Upcoming Deadlines */}
                  {activeQueueTab === 'deadlines' &&
                    (upcomingDeadlines.length > 0 ? (
                      <div className="divide-y divide-[#EDF1EE]">
                        {upcomingDeadlines.map((task) => (
                          <button
                            key={task.id}
                            type="button"
                            onClick={() => navigate('/tasks')}
                            className="w-full py-3 px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#F7FAF8] transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-bold text-[#172B24] truncate">
                                  {task.title}
                                </span>
                                {task.domain_name && (
                                  <span className="rounded bg-[#E2F2E8] px-1.5 py-0.5 text-[10px] font-bold text-[#276B45]">
                                    {task.domain_name}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#64756B]">
                                <span>Due {formatShortDate(task.deadline)}</span>
                                <span>·</span>
                                <span>
                                  {task.submissions_count ?? 0} submission
                                  {task.submissions_count === 1 ? '' : 's'}
                                </span>
                                {task.phase_number && (
                                  <>
                                    <span>·</span>
                                    <span>
                                      P{task.phase_number}
                                      {task.week_number ? ` W${task.week_number}` : ''}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                            <AdminStatusPill
                              tone={
                                task.is_overdue
                                  ? 'danger'
                                  : task.is_due_soon
                                    ? 'warning'
                                    : 'neutral'
                              }
                            >
                              {task.is_overdue
                                ? 'Overdue'
                                : task.is_due_soon
                                  ? 'Due Soon'
                                  : 'Scheduled'}
                            </AdminStatusPill>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <AdminEmptyState
                        icon={Calendar}
                        title="No task deadlines scheduled"
                        description="Published tasks with due dates will appear here sorted by urgency."
                      />
                    ))}

                  {/* Tab 3: Students Needing Follow-Up */}
                  {activeQueueTab === 'followup' &&
                    (studentsNeedingFollowup.length > 0 ? (
                      <div className="divide-y divide-[#EDF1EE]">
                        {studentsNeedingFollowup.map((student) => (
                          <button
                            key={student.user_id}
                            type="button"
                            onClick={() => navigate('/students')}
                            className="w-full py-3 px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#F7FAF8] transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <UserAvatar
                                avatarUrl={student.avatar_url}
                                name={student.full_name || 'Student'}
                                size="sm"
                                shape="circle"
                                tone="accent"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#172B24] truncate">
                                  {student.full_name}
                                  {student.student_id ? ` (${student.student_id})` : ''}
                                </p>
                                <p className="mt-0.5 text-[11px] text-[#64756B] truncate">
                                  {student.reason}
                                </p>
                              </div>
                            </div>
                            <AdminStatusPill>
                              {(student.status_badge || 'pending').replace(/_/g, ' ')}
                            </AdminStatusPill>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <AdminEmptyState
                        icon={AlertTriangle}
                        title="No students flagged for follow-up"
                        description="Students with pending invitations or unresolved revision requests appear here."
                      />
                    ))}
                </AdminSectionCard>

                {/* Published / Scheduled Sessions Summary */}
                <AdminSectionCard
                  eyebrow="Learning Schedule"
                  title="Published Sessions"
                  subtitle="Upcoming and published curriculum sessions with attached study materials."
                  action={
                    <button
                      type="button"
                      onClick={() => navigate('/sessions')}
                      className="text-xs font-bold text-[#2F8052] hover:underline"
                    >
                      Manage sessions
                    </button>
                  }
                >
                  {scheduledSessions.length > 0 ? (
                    <div className="divide-y divide-[#EDF1EE]">
                      {scheduledSessions.map((sess) => (
                        <button
                          key={sess.id}
                          type="button"
                          onClick={() => navigate('/sessions')}
                          className="w-full py-3 px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#F7FAF8] transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-[#172B24] truncate">
                                Session {sess.session_number}: {sess.title}
                              </span>
                              {sess.domain_name && (
                                <span className="rounded bg-[#E2F2E8] px-1.5 py-0.5 text-[10px] font-bold text-[#276B45]">
                                  {sess.domain_name}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#64756B]">
                              Phase {sess.phase_number || 1} · Week {sess.week_number || 1} ·{' '}
                              {formatShortDate(sess.scheduled_at)}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#F7FAF8] border border-[#E5EBE7] px-2.5 py-1 text-[10px] font-bold text-[#52635A] shrink-0">
                            <BookOpen className="w-3 h-3 text-[#2F8052]" />
                            {sess.resources_count ?? 0} file{sess.resources_count === 1 ? '' : 's'}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <AdminEmptyState
                      icon={Video}
                      title="No published sessions yet"
                      description="Schedule sessions and attach study materials in the Sessions workspace."
                      action={
                        <Button variant="secondary" size="sm" onClick={() => navigate('/sessions')}>
                          Open Sessions
                        </Button>
                      }
                    />
                  )}
                </AdminSectionCard>
              </div>

              {/* Right Column: Role-Aware Quick Actions */}
              <div className="space-y-5">
                <AdminSectionCard
                  eyebrow="Quick Actions"
                  title="Authorized Workflows"
                  subtitle="Direct shortcuts to working administrative destinations."
                >
                  <div className="grid gap-2">
                    {quickActions.map((act) => {
                      const Icon = act.icon;
                      return (
                        <button
                          key={act.path}
                          type="button"
                          onClick={() => navigate(act.path)}
                          className="flex items-center gap-3 rounded-lg border border-[#EDF1EE] p-3 text-left transition-all hover:border-[#BFD9C8] hover:bg-[#F7FAF8]"
                        >
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#E2F2E8] text-[#2F8052]">
                            <Icon className="h-4 w-4" />
                          </span>
                          <span className="min-w-0">
                            <strong className="block text-xs font-bold text-[#172B24] truncate">
                              {act.label}
                            </strong>
                            <small className="block text-[11px] text-[#64756B] truncate">
                              {act.note}
                            </small>
                          </span>
                          <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-[#8A9990]" />
                        </button>
                      );
                    })}
                  </div>
                </AdminSectionCard>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default AdminDashboard;
