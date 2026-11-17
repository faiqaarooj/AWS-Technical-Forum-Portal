import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { dashboardAPI } from '../../services/api';
import { useDomain } from '../../context/DomainContext';
import { StatCard, LoadingSpinner } from '../../components/common/StatCard';
import { Card, CardHeader } from '../../components/common/Card';
import Button from '../../components/common/Button';
import { StatusBadge } from '../../components/common/Badge';
import TopBar from '../../components/layout/TopBar';
import UserAvatar from '../../components/common/UserAvatar';
import {
  Users,
  Layers,
  CheckSquare,
  AlertTriangle,
  FileCheck,
  UserPlus,
  PlusCircle,
  Megaphone,
  ArrowRight,
  Clock,
  Globe,
  Cloud,
  Terminal,
  Filter,
} from 'lucide-react';
import toast from 'react-hot-toast';

export const AdminDashboard = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const { currentDomain, domains, allDomains, selectDomain } = useDomain();
  const navigate = useNavigate();

  const fetchDashboard = async () => {
    try {
      setLoading(true);
      const res = await dashboardAPI.getAdminDashboard({
        domain_id: currentDomain?.id || undefined,
      });
      setData(res.data);
    } catch {
      toast.error('Failed to load admin dashboard metrics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, [currentDomain]);

  const domainOptions = allDomains.length > 0 ? allDomains : domains;

  const getDomainIcon = (code) => {
    switch (code) {
      case 'web':
        return <Globe className="w-5 h-5 text-blue-400" />;
      case 'cloud':
        return <Cloud className="w-5 h-5 text-amber-400" />;
      case 'devops':
        return <Terminal className="w-5 h-5 text-emerald-400" />;
      default:
        return <Layers className="w-5 h-5 text-indigo-400" />;
    }
  };

  const getDomainFocus = (code) => {
    switch (code) {
      case 'web':
        return 'React • JavaScript • Modern UI/UX • REST APIs • Frontend Performance';
      case 'cloud':
        return 'AWS Core • VPC Networking • EC2 & S3 • Serverless Lambda • Cloud Architecture';
      case 'devops':
        return 'CI/CD Pipelines • Docker Containers • GitHub Actions • Linux • Infrastructure Automation';
      default:
        return 'Cross-functional technical engineering and chapter operations';
    }
  };

  const { metrics, recent_submissions, domain_info } = data || {
    metrics: {},
    recent_submissions: [],
    domain_info: null,
  };

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title={currentDomain ? `${currentDomain.name} Workspace` : 'Admin Overview'}
        subtitle={
          currentDomain
            ? `Isolated administrative workspace for ${currentDomain.name}`
            : 'Manage chapter operations, assign tasks, and review student progress'
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6 sm:space-y-8 max-w-7xl">
        {/* Workspace Selector & Status Banner */}
        <div className="p-4 rounded-2xl border border-[#E5EBE7] bg-white transition-all shadow-xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-[#E5EBE7]">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-[#E2F2E8] border border-[#E5EBE7] shrink-0">
                {currentDomain ? getDomainIcon(currentDomain.code) : <Layers className="w-5 h-5 text-[#2F8052]" />}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-[#172B24]">
                    {currentDomain ? `${currentDomain.name} Workspace` : 'Global Community Operations'}
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                      currentDomain?.code === 'web'
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : currentDomain?.code === 'cloud'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : currentDomain?.code === 'devops'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-[#E2F2E8] text-[#2F8052] border-[#2F8052]/30'
                    }`}
                  >
                    {currentDomain ? 'Domain Isolated' : 'All Domains'}
                  </span>
                </div>
                <p className="text-xs text-[#475569] mt-0.5">
                  {currentDomain
                    ? getDomainFocus(currentDomain.code)
                    : 'Showing aggregated community metrics across Web Development, Cloud Computing, and DevOps.'}
                </p>
              </div>
            </div>

            {/* Quick Workspace Switcher & Action Buttons in Workspace Bar */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7]">
                <span className="text-[11px] text-[#475569] font-bold px-1.5">Switch:</span>
                <button
                  onClick={() => selectDomain(null)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    currentDomain === null
                      ? 'bg-[#2F8052] text-white shadow-xs font-bold'
                      : 'text-[#172B24] hover:bg-[#E2F2E8]'
                  }`}
                >
                  All
                </button>
                {domainOptions.map((d) => {
                  const isSelected = currentDomain?.id === d.id;
                  return (
                    <button
                      key={d.id}
                      onClick={() => selectDomain(d)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        isSelected
                          ? 'bg-[#2F8052] text-white shadow-xs font-bold'
                          : 'text-[#172B24] hover:bg-[#E2F2E8]'
                      }`}
                    >
                      {d.code === 'web' && <Globe className={`w-3 h-3 ${isSelected ? 'text-white' : 'text-blue-600'}`} />}
                      {d.code === 'cloud' && <Cloud className={`w-3 h-3 ${isSelected ? 'text-white' : 'text-amber-600'}`} />}
                      {d.code === 'devops' && <Terminal className={`w-3 h-3 ${isSelected ? 'text-white' : 'text-emerald-600'}`} />}
                      <span>{d.name}</span>
                    </button>
                  );
                })}
              </div>

              {/* Workspace Action Buttons */}
              <div className="flex items-center gap-1.5 pl-1">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={UserPlus}
                  onClick={() => navigate('/students?openInvite=true')}
                >
                  Add Student
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  icon={PlusCircle}
                  onClick={() => navigate('/tasks?openCreate=true')}
                  className="text-xs px-2.5 py-1.5"
                >
                  <span className="hidden xs:inline">Create </span>Task
                </Button>
              </div>
            </div>
          </div>

          {currentDomain && (
            <div className="pt-2.5 flex items-center justify-between text-xs text-[#475569]">
              <span>
                🎯 Active Filter: Metrics, pending reviews, and submissions below are scoped strictly to{' '}
                <strong className="text-[#172B24]">{currentDomain.name}</strong>.
              </span>
              <button
                onClick={() => selectDomain(null)}
                className="text-[11px] font-semibold text-[#2F8052] hover:underline"
              >
                Clear domain filter
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <LoadingSpinner text={`Updating metrics for ${currentDomain?.name || 'All Domains'}...`} />
        ) : (
          <>
            {/* Metric Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard
                title={currentDomain ? `${currentDomain.name} Students` : 'Total Students'}
                value={metrics.total_students || 0}
                icon={Users}
                subtitle={
                  currentDomain
                    ? `${metrics.active_students || 0} active in this workspace`
                    : `${metrics.active_students || 0} active, ${metrics.pending_invitations || 0} pending`
                }
                color="gold"
              />
              <StatCard
                title={currentDomain ? `${currentDomain.name} Teams` : 'Active Teams'}
                value={metrics.active_teams || 0}
                icon={Layers}
                subtitle={currentDomain ? 'Builder groups in this domain' : 'Specialized builder groups'}
                color="blue"
              />
              <StatCard
                title="Pending Reviews"
                value={metrics.pending_reviews || 0}
                icon={FileCheck}
                subtitle={currentDomain ? `Awaiting review in ${currentDomain.name}` : 'Submissions awaiting feedback'}
                color="green"
              />
              <StatCard
                title={currentDomain ? `${currentDomain.name} Open Tasks` : 'Open Tasks'}
                value={metrics.open_tasks || 0}
                icon={CheckSquare}
                subtitle={`${metrics.overdue_tasks || 0} overdue tasks`}
                color="red"
              />
            </div>

            {/* Quick Launch & Recent Submissions Row */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Recent Submissions Feed */}
              <div className="lg:col-span-2">
                <Card>
                  <CardHeader
                    title={
                      currentDomain
                        ? `Submissions Awaiting Review — ${currentDomain.name}`
                        : 'Submissions Awaiting Review'
                    }
                    subtitle={
                      currentDomain
                        ? `Deliverables uploaded specifically for the ${currentDomain.name} domain`
                        : 'Recent student work requiring evaluation or revision across all domains'
                    }
                    action={
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => navigate('/submissions')}
                        className="text-xs text-[#f4c453]"
                      >
                        View All <ArrowRight className="w-3.5 h-3.5 ml-1" />
                      </Button>
                    }
                  />

                  {recent_submissions && recent_submissions.length > 0 ? (
                    <div className="divide-y divide-[#E5EBE7]">
                      {recent_submissions.map((sub) => (
                        <div
                          key={sub.id}
                          onClick={() => navigate(`/submissions?selected=${sub.id}`)}
                          className="py-3.5 flex items-center justify-between hover:bg-[#F7FAF8] px-2 rounded-xl cursor-pointer transition-colors"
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
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-bold text-[#172B24] truncate">
                                  {sub.task_title || 'Untitled Task'}
                                </p>
                                {sub.domain_name && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#E2F2E8] border border-[#E5EBE7] text-[#2F8052] font-semibold">
                                    {sub.domain_name}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 text-xs text-[#475569] mt-0.5">
                                <span>By {sub.submitter_name}</span>
                                <span>•</span>
                                <span>Version {sub.version}</span>
                                <span>•</span>
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {new Date(sub.submitted_at).toLocaleDateString()}
                                </span>
                              </div>
                            </div>
                          </div>
                          <StatusBadge status={sub.task_status || 'submitted'} />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-12 text-center text-xs text-[#475569]">
                      {currentDomain
                        ? `No pending submissions for ${currentDomain.name}. All caught up!`
                        : 'No pending submissions right now. All caught up!'}
                    </div>
                  )}
                </Card>
              </div>

              {/* Quick Actions Panel */}
              <div>
                <Card>
                  <CardHeader
                    title={currentDomain ? `${currentDomain.name} Actions` : 'Community Actions'}
                    subtitle="Fast administrative workflows"
                  />
                  <div className="space-y-2.5">
                    <button
                      onClick={() => navigate('/tasks?openCreate=true')}
                      className="w-full flex items-center justify-between p-3 rounded-xl bg-[#F7FAF8] hover:bg-[#E2F2E8] border border-[#E5EBE7] text-left transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-[#E2F2E8] border border-[#E5EBE7] flex items-center justify-center text-[#2F8052]">
                          <PlusCircle className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold text-[#172B24]">
                            {currentDomain ? `New ${currentDomain.name} Task` : 'Create New Task'}
                          </div>
                          <div className="text-[11px] text-[#475569]">Upload requirement doc</div>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#2F8052]" />
                    </button>

                    <button
                      onClick={() => navigate('/students')}
                      className="w-full flex items-center justify-between p-3 rounded-xl bg-[#F7FAF8] hover:bg-[#E2F2E8] border border-[#E5EBE7] text-left transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-sky-50 border border-sky-200 flex items-center justify-center text-sky-700">
                          <Users className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold text-[#172B24]">
                            {currentDomain ? `Manage ${currentDomain.name} Students` : 'Students Directory'}
                          </div>
                          <div className="text-[11px] text-[#475569]">Enroll or view builders</div>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#2F8052]" />
                    </button>

                    <button
                      onClick={() => navigate('/submissions')}
                      className="w-full flex items-center justify-between p-3 rounded-xl bg-[#F7FAF8] hover:bg-[#E2F2E8] border border-[#E5EBE7] text-left transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-[#E2F2E8] border border-[#E5EBE7] flex items-center justify-center text-[#2F8052]">
                          <FileCheck className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-xs font-bold text-[#172B24]">Review Desk</div>
                          <div className="text-[11px] text-[#475569]">Evaluate submissions</div>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#2F8052]" />
                    </button>
                  </div>
                </Card>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default AdminDashboard;

