import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { curriculumAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import { LoadingSpinner } from '../../components/common/StatCard';
import {
  AdminPageHeading,
  AdminMetricCard,
  AdminStatusPill,
  AdminSectionCard,
  AdminEmptyState,
} from '../../components/admin/AdminUI';
import {
  FolderKanban,
  Sparkles,
  Calendar,
  Award,
  Users,
  Flag,
  Lock,
  ArrowRight,
} from 'lucide-react';
import toast from 'react-hot-toast';

export const ProjectsOverviewPage = () => {
  const { isDomainAdmin, isGlobalAdmin } = useAuth();
  const { currentDomain, domains, allDomains } = useDomain();
  const navigate = useNavigate();

  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);

  const authorizedDomains = isGlobalAdmin && allDomains.length > 0 ? allDomains : domains;
  const hasNoAssignedDomains = isDomainAdmin && authorizedDomains.length === 0;

  useEffect(() => {
    const loadProjects = async () => {
      if (hasNoAssignedDomains) {
        setProjects([]);
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const targetDomains = currentDomain ? [currentDomain] : authorizedDomains;
        if (targetDomains.length === 0) {
          setProjects([]);
          return;
        }

        const results = await Promise.all(
          targetDomains.map((dom) =>
            curriculumAPI
              .listProjects({ domain_id: dom.id })
              .then((res) =>
                (res.data || []).map((proj) => ({
                  ...proj,
                  domain_name: dom.name,
                }))
              )
              .catch(() => [])
          )
        );
        setProjects(results.flat());
      } catch (err) {
        toast.error(err.response?.data?.detail || 'Failed to load curriculum projects');
      } finally {
        setLoading(false);
      }
    };

    loadProjects();
  }, [currentDomain, authorizedDomains.length, hasNoAssignedDomains]);

  const publishedCount = projects.filter((p) => p.is_published).length;
  const totalMilestones = projects.reduce((acc, p) => acc + (p.milestones?.length || 0), 0);
  const totalSubmissions = projects.reduce((acc, p) => acc + (p.submissions_count || 0), 0);

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title="Projects"
        subtitle={
          currentDomain
            ? `Capstone projects and milestones for ${currentDomain.name}`
            : 'Capstone projects across all authorized technical domains'
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full space-y-6">
        <AdminPageHeading
          eyebrow={currentDomain ? `${currentDomain.name} Projects` : 'Curriculum Projects'}
          title="Projects & Milestones"
          description="Track domain capstone projects, milestones, required technologies, and live student submission counts."
          actions={
            !hasNoAssignedDomains && (
              <Button variant="primary" size="sm" icon={Sparkles} onClick={() => navigate('/learning-journey')}>
                Manage in Learning Journey
              </Button>
            )
          }
        />

        {hasNoAssignedDomains ? (
          <AdminEmptyState
            icon={Lock}
            title="No Domain Workspace Assigned"
            description="Your Domain Admin account has no assigned technical domains yet. Ask a Super Admin to assign a domain before managing projects."
          />
        ) : loading ? (
          <LoadingSpinner text="Loading curriculum projects..." />
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <AdminMetricCard
                label="Total Projects"
                value={projects.length}
                note={currentDomain ? `In ${currentDomain.name}` : 'Across authorized domains'}
                icon={FolderKanban}
              />
              <AdminMetricCard
                label="Published Projects"
                value={publishedCount}
                note={`${projects.length - publishedCount} draft`}
                icon={Sparkles}
              />
              <AdminMetricCard
                label="Defined Milestones"
                value={totalMilestones}
                note="Structured delivery checkpoints"
                icon={Flag}
                accent="sky"
              />
              <AdminMetricCard
                label="Project Submissions"
                value={totalSubmissions}
                note="Submitted by learners"
                icon={Users}
                accent="amber"
              />
            </div>

            <AdminSectionCard
              eyebrow="Project Directory"
              title={`Active Projects (${projects.length})`}
              subtitle="Create or edit project definitions, milestones, and rubrics inside Learning Journey."
            >
              {projects.length === 0 ? (
                <AdminEmptyState
                  icon={FolderKanban}
                  title="No projects defined yet"
                  description="Create capstone projects with milestones and grading rubrics inside Learning Journey."
                  action={
                    <Button variant="primary" size="sm" onClick={() => navigate('/learning-journey')}>
                      Open Learning Journey
                    </Button>
                  }
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {projects.map((proj) => (
                    <div
                      key={proj.id}
                      className="rounded-xl border border-[#E5EBE7] bg-[#F7FAF8]/60 p-4 flex flex-col justify-between gap-3 hover:border-[#BFD9C8] transition-colors"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#2F8052]">
                              {proj.domain_name} · Phase {proj.phase_number}
                              {proj.week_number ? ` · Week ${proj.week_number}` : ''}
                            </span>
                            <h3 className="mt-1 text-sm font-extrabold text-[#172B24]">{proj.title}</h3>
                          </div>
                          <AdminStatusPill>{proj.is_published ? 'Published' : 'Draft'}</AdminStatusPill>
                        </div>

                        {proj.problem_statement && (
                          <p className="mt-2 text-xs leading-5 text-[#64756B] line-clamp-2">
                            {proj.problem_statement}
                          </p>
                        )}

                        {proj.required_technologies?.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {proj.required_technologies.slice(0, 5).map((tech, idx) => (
                              <span
                                key={idx}
                                className="rounded-md border border-[#E5EBE7] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#52635A]"
                              >
                                {tech}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="pt-3 border-t border-[#E5EBE7] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64756B]">
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="inline-flex items-center gap-1 font-semibold text-[#172B24]">
                            <Flag className="w-3.5 h-3.5 text-[#2F8052]" />
                            {proj.milestones?.length || 0} milestones
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3.5 h-3.5 text-[#64756B]" />
                            {proj.submissions_count || 0} submissions
                          </span>
                          {proj.deadline && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5 text-[#64756B]" />
                              {new Date(proj.deadline).toLocaleDateString()}
                            </span>
                          )}
                          {proj.badge_name && (
                            <span className="inline-flex items-center gap-1 text-[#276B45] font-semibold">
                              <Award className="w-3.5 h-3.5" />
                              {proj.badge_name}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate('/learning-journey')}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2F8052] hover:underline"
                        >
                          Manage <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </AdminSectionCard>
          </>
        )}
      </div>
    </div>
  );
};

export default ProjectsOverviewPage;

