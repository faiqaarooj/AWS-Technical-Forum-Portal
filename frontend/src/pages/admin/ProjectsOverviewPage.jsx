import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { curriculumAPI, badgesAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import { LoadingSpinner } from '../../components/common/StatCard';
import {
  AdminPageHeading,
  AdminMetricCard,
  AdminStatusPill,
  AdminEmptyState,
} from '../../components/admin/AdminUI';
import {
  FolderKanban,
  Plus,
  Calendar,
  Award,
  Users,
  Flag,
  Lock,
  Search,
  Edit3,
  Archive,
  RotateCcw,
  Trash2,
  CheckCircle2,
  Clock,
  ExternalLink,
  GitBranch,
  Globe,
  ClipboardCheck,
  AlertCircle,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronRight,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';

const DELIVERABLE_FORMATS = [
  { value: 'repo_and_live_url', label: 'Repository & Live URL' },
  { value: 'repository_only', label: 'Source Repository Only' },
  { value: 'document_and_demo', label: 'Architecture Doc & Demo' },
  { value: 'architecture_diagram', label: 'AWS Architecture & IaC' },
  { value: 'custom', label: 'Custom Deliverable' },
];

const DIFFICULTY_OPTIONS = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'advanced', label: 'Advanced' },
];

const toDateTimeLocal = (isoStr) => {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const parseRubricToRows = (rubric) => {
  if (!rubric || typeof rubric !== 'object') return [];
  if (Array.isArray(rubric.criteria)) {
    return rubric.criteria.map((item) => ({
      name: String(item.name || ''),
      weight: item.weight !== undefined && item.weight !== null ? String(item.weight) : '',
    }));
  }
  return Object.entries(rubric)
    .filter(([k]) => k !== 'notes')
    .map(([k, v]) => ({
      name: String(k),
      weight: v !== undefined && v !== null ? String(v) : '',
    }));
};

const buildRubricObject = (rows) => {
  const cleaned = rows
    .map((r) => ({ name: (r.name || '').trim(), weight: (r.weight || '').trim() }))
    .filter((r) => r.name);
  if (cleaned.length === 0) return {};
  return {
    criteria: cleaned.map((r) => ({
      name: r.name,
      weight: r.weight !== '' && !Number.isNaN(Number(r.weight)) ? Number(r.weight) : r.weight || 0,
    })),
  };
};

const formatDeliverableLabel = (value) =>
  DELIVERABLE_FORMATS.find((f) => f.value === value)?.label || value || 'Repository & Live URL';

const formatSubmissionStatus = (status) => {
  switch (status) {
    case 'approved':
      return { label: 'Approved', tone: 'success' };
    case 'revision_required':
      return { label: 'Revision Required', tone: 'warning' };
    case 'rejected':
      return { label: 'Rejected', tone: 'danger' };
    case 'under_review':
      return { label: 'Under Review', tone: 'warning' };
    case 'submitted':
      return { label: 'Submitted', tone: 'warning' };
    default:
      return { label: status || 'Pending', tone: 'neutral' };
  }
};

export const ProjectsOverviewPage = () => {
  const { isDomainAdmin, isGlobalAdmin } = useAuth();
  const { currentDomain, domains, allDomains } = useDomain();

  const [activeProjects, setActiveProjects] = useState([]);
  const [archivedProjects, setArchivedProjects] = useState([]);
  const [loading, setLoading] = useState(true);

  // Left-panel filters
  const [viewMode, setViewMode] = useState('active'); // 'active' | 'archived'
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'published' | 'draft'
  const [difficultyFilter, setDifficultyFilter] = useState('all');

  // Right-panel workspace state (stays on the exact same page!)
  const [panelMode, setPanelMode] = useState('view'); // 'view' | 'create' | 'edit'
  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'milestones' | 'submissions'

  // Submissions for currently selected project
  const [submissions, setSubmissions] = useState([]);
  const [submissionsLoading, setSubmissionsLoading] = useState(false);

  // Inline Create / Edit Project form
  const [savingProject, setSavingProject] = useState(false);
  const [showCurriculumLink, setShowCurriculumLink] = useState(false);
  const [domainPhases, setDomainPhases] = useState([]);
  const [domainBadges, setDomainBadges] = useState([]);
  const [projectForm, setProjectForm] = useState({
    domain_id: '',
    phase_number: '',
    week_number: '',
    title: '',
    problem_statement: '',
    learning_objectives: '',
    difficulty: 'intermediate',
    is_team_based: false,
    required_technologies_text: '',
    instructions: '',
    deliverable_format: 'repo_and_live_url',
    repo_url_required: true,
    deploy_url_required: true,
    deadline: '',
    associated_badge_id: '',
    is_published: false,
    rubric_rows: [],
  });

  // Inline Milestone editor inside Milestones tab
  const [showMilestoneForm, setShowMilestoneForm] = useState(false);
  const [editingMilestone, setEditingMilestone] = useState(null);
  const [savingMilestone, setSavingMilestone] = useState(false);
  const [milestoneForm, setMilestoneForm] = useState({
    milestone_number: 1,
    title: '',
    instructions: '',
    deliverables: '',
    due_date: '',
    is_mandatory: true,
  });

  // Inline Submission Evaluation inside Submissions tab
  const [evaluatingSubId, setEvaluatingSubId] = useState(null);
  const [reviewForm, setReviewForm] = useState({
    status: 'approved',
    score: '',
    feedback: '',
  });
  const [submittingReview, setSubmittingReview] = useState(false);

  // Lightweight confirmation dialog for destructive actions (Archive / Permanent Delete / Delete Milestone)
  const [confirmAction, setConfirmAction] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);

  const authorizedDomains = useMemo(
    () => (isGlobalAdmin && allDomains.length > 0 ? allDomains : domains),
    [isGlobalAdmin, allDomains, domains]
  );
  const hasNoAssignedDomains = isDomainAdmin && authorizedDomains.length === 0;

  const loadProjects = useCallback(async () => {
    if (hasNoAssignedDomains) {
      setActiveProjects([]);
      setArchivedProjects([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const baseParams = currentDomain ? { domain_id: currentDomain.id } : {};
      const [activeRes, archivedRes] = await Promise.all([
        curriculumAPI.listProjects({ ...baseParams, archived_only: false }),
        curriculumAPI.listProjects({ ...baseParams, archived_only: true }),
      ]);
      setActiveProjects(activeRes.data || []);
      setArchivedProjects(archivedRes.data || []);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load capstone projects');
    } finally {
      setLoading(false);
    }
  }, [currentDomain, hasNoAssignedDomains]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const displayedProjects = useMemo(() => {
    const source = viewMode === 'archived' ? archivedProjects : activeProjects;
    const q = searchQuery.trim().toLowerCase();
    return source.filter((proj) => {
      if (viewMode === 'active') {
        if (statusFilter === 'published' && !proj.is_published) return false;
        if (statusFilter === 'draft' && proj.is_published) return false;
      }
      if (difficultyFilter !== 'all' && (proj.difficulty || 'intermediate') !== difficultyFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        proj.title,
        proj.problem_statement,
        proj.domain_name,
        ...(proj.required_technologies || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [viewMode, activeProjects, archivedProjects, searchQuery, statusFilter, difficultyFilter]);

  const allLoadedProjects = useMemo(
    () => [...activeProjects, ...archivedProjects],
    [activeProjects, archivedProjects]
  );

  const selectedProject = useMemo(
    () => allLoadedProjects.find((p) => p.id === selectedProjectId) || null,
    [allLoadedProjects, selectedProjectId]
  );

  // Keep a valid project selected automatically when switching tabs or loading
  useEffect(() => {
    if (panelMode === 'create') return;
    if (displayedProjects.length === 0) {
      if (panelMode === 'view') {
        setSelectedProjectId(null);
      }
      return;
    }
    const stillVisible = displayedProjects.some((p) => p.id === selectedProjectId);
    if (!stillVisible) {
      setSelectedProjectId(displayedProjects[0].id);
      setActiveTab('overview');
      setShowMilestoneForm(false);
      setEvaluatingSubId(null);
    }
  }, [displayedProjects, selectedProjectId, panelMode]);

  const loadProjectSubmissions = useCallback(async (projectId) => {
    if (!projectId) {
      setSubmissions([]);
      return;
    }
    try {
      setSubmissionsLoading(true);
      const res = await curriculumAPI.listProjectSubmissions(projectId);
      setSubmissions(res.data?.items || []);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load project submissions');
      setSubmissions([]);
    } finally {
      setSubmissionsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedProjectId && panelMode === 'view') {
      loadProjectSubmissions(selectedProjectId);
    }
  }, [selectedProjectId, panelMode, loadProjectSubmissions]);

  // Load optional phases & published badges for the selected domain in Create/Edit form
  const loadFormDomainOptions = useCallback(async (domainId) => {
    if (!domainId) {
      setDomainPhases([]);
      setDomainBadges([]);
      return;
    }
    try {
      const [phasesRes, badgesRes] = await Promise.all([
        curriculumAPI.listPhases({ domain_id: Number(domainId), include_unpublished: true }).catch(() => ({ data: [] })),
        badgesAPI.list({ domain_id: Number(domainId), status: 'published' }).catch(() => ({ data: [] })),
      ]);
      setDomainPhases(Array.isArray(phasesRes.data) ? phasesRes.data : phasesRes.data?.items || []);
      const badgeItems = Array.isArray(badgesRes.data) ? badgesRes.data : badgesRes.data?.items || [];
      setDomainBadges(badgeItems);
    } catch {
      setDomainPhases([]);
      setDomainBadges([]);
    }
  }, []);

  const handleSelectProject = (proj) => {
    setSelectedProjectId(proj.id);
    setPanelMode('view');
    setShowMilestoneForm(false);
    setEvaluatingSubId(null);
  };

  const openInlineCreateForm = () => {
    const defaultDomainId = currentDomain?.id || authorizedDomains[0]?.id || '';
    setProjectForm({
      domain_id: defaultDomainId ? String(defaultDomainId) : '',
      phase_number: '1',
      week_number: '1',
      title: '',
      problem_statement: '',
      learning_objectives: '',
      difficulty: 'intermediate',
      is_team_based: false,
      required_technologies_text: '',
      instructions: '',
      deliverable_format: 'repo_and_live_url',
      repo_url_required: true,
      deploy_url_required: true,
      deadline: '',
      associated_badge_id: '',
      is_published: false,
      rubric_rows: [],
    });
    setPanelMode('create');
    if (defaultDomainId) {
      loadFormDomainOptions(defaultDomainId);
    }
  };

  const openInlineEditForm = (proj) => {
    setSelectedProjectId(proj.id);
    setProjectForm({
      domain_id: String(proj.domain_id),
      phase_number: proj.phase_number ? String(proj.phase_number) : '1',
      week_number: proj.week_number ? String(proj.week_number) : '1',
      title: proj.title || '',
      problem_statement: proj.problem_statement || '',
      learning_objectives: proj.learning_objectives || '',
      difficulty: proj.difficulty || 'intermediate',
      is_team_based: Boolean(proj.is_team_based),
      required_technologies_text: (proj.required_technologies || []).join(', '),
      instructions: proj.instructions || '',
      deliverable_format: proj.deliverable_format || 'repo_and_live_url',
      repo_url_required: proj.repo_url_required !== false,
      deploy_url_required: proj.deploy_url_required !== false,
      deadline: toDateTimeLocal(proj.deadline),
      associated_badge_id: proj.associated_badge_id ? String(proj.associated_badge_id) : '',
      is_published: Boolean(proj.is_published),
      rubric_rows: parseRubricToRows(proj.evaluation_rubric),
    });
    setPanelMode('edit');
    loadFormDomainOptions(proj.domain_id);
  };

  const handleSaveProject = async (e) => {
    e.preventDefault();
    if (!projectForm.title.trim()) {
      toast.error('Project title is required.');
      return;
    }
    if (!projectForm.domain_id) {
      toast.error('Please select a technical domain.');
      return;
    }
    if (!projectForm.phase_number || Number(projectForm.phase_number) < 1) {
      toast.error('Curriculum Phase is required for capstone projects.');
      return;
    }
    if (!projectForm.week_number || Number(projectForm.week_number) < 1) {
      toast.error('Curriculum Week is required for capstone projects.');
      return;
    }

    const requiredTechnologies = projectForm.required_technologies_text
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const payload = {
      phase_number: Number(projectForm.phase_number),
      week_number: Number(projectForm.week_number),
      title: projectForm.title.trim(),
      problem_statement: projectForm.problem_statement.trim() || null,
      learning_objectives: projectForm.learning_objectives.trim() || null,
      difficulty: projectForm.difficulty || 'intermediate',
      is_team_based: Boolean(projectForm.is_team_based),
      required_technologies: requiredTechnologies,
      instructions: projectForm.instructions.trim() || null,
      deliverable_format: projectForm.deliverable_format || 'repo_and_live_url',
      repo_url_required: Boolean(projectForm.repo_url_required),
      deploy_url_required: Boolean(projectForm.deploy_url_required),
      evaluation_rubric: buildRubricObject(projectForm.rubric_rows),
      deadline: projectForm.deadline ? new Date(projectForm.deadline).toISOString() : null,
      associated_badge_id: projectForm.associated_badge_id ? Number(projectForm.associated_badge_id) : null,
      is_published: Boolean(projectForm.is_published),
    };

    try {
      setSavingProject(true);
      if (panelMode === 'edit' && selectedProject) {
        await curriculumAPI.updateProject(selectedProject.id, payload);
        toast.success('Project updated.');
        setPanelMode('view');
        await loadProjects();
      } else {
        const res = await curriculumAPI.createProject({
          ...payload,
          domain_id: Number(projectForm.domain_id),
        });
        toast.success('Capstone project created.');
        setViewMode('active');
        setPanelMode('view');
        setActiveTab('overview');
        await loadProjects();
        if (res.data?.project_id) {
          setSelectedProjectId(res.data.project_id);
        }
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save project.');
    } finally {
      setSavingProject(false);
    }
  };

  const handleTogglePublish = async (proj) => {
    try {
      const nextPublished = !proj.is_published;
      await curriculumAPI.updateProject(proj.id, { is_published: nextPublished });
      toast.success(nextPublished ? 'Project published to students.' : 'Project moved to Draft.');
      await loadProjects();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update publish status.');
    }
  };

  const handleArchiveProject = async (proj) => {
    try {
      setActionBusy(true);
      await curriculumAPI.deleteProject(proj.id, false);
      toast.success('Project archived safely. Submissions and milestones were preserved.');
      setConfirmAction(null);
      await loadProjects();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to archive project.');
    } finally {
      setActionBusy(false);
    }
  };

  const handlePermanentDeleteProject = async (proj) => {
    try {
      setActionBusy(true);
      await curriculumAPI.deleteProject(proj.id, true);
      toast.success('Project permanently deleted.');
      setConfirmAction(null);
      setSelectedProjectId(null);
      setPanelMode('view');
      await loadProjects();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to delete project.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRestoreProject = async (proj) => {
    try {
      setActionBusy(true);
      await curriculumAPI.restoreProject(proj.id);
      toast.success('Project restored as Draft.');
      setViewMode('active');
      await loadProjects();
      setSelectedProjectId(proj.id);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to restore project.');
    } finally {
      setActionBusy(false);
    }
  };

  // Inline Milestone handlers
  const openInlineAddMilestone = () => {
    const existing = selectedProject?.milestones || [];
    const nextNumber =
      existing.length > 0 ? Math.max(...existing.map((m) => Number(m.milestone_number) || 0)) + 1 : 1;
    setEditingMilestone(null);
    setMilestoneForm({
      milestone_number: nextNumber,
      title: '',
      instructions: '',
      deliverables: '',
      due_date: '',
      is_mandatory: true,
    });
    setShowMilestoneForm(true);
  };

  const openInlineEditMilestone = (milestone) => {
    setEditingMilestone(milestone);
    setMilestoneForm({
      milestone_number: milestone.milestone_number || 1,
      title: milestone.title || '',
      instructions: milestone.instructions || '',
      deliverables: milestone.deliverables || '',
      due_date: toDateTimeLocal(milestone.due_date),
      is_mandatory: milestone.is_mandatory !== false,
    });
    setShowMilestoneForm(true);
  };

  const handleSaveMilestone = async (e) => {
    e.preventDefault();
    if (!selectedProject) return;
    if (!milestoneForm.title.trim()) {
      toast.error('Milestone title is required.');
      return;
    }
    const payload = {
      milestone_number: Number(milestoneForm.milestone_number) || 1,
      title: milestoneForm.title.trim(),
      instructions: milestoneForm.instructions.trim() || null,
      deliverables: milestoneForm.deliverables.trim() || null,
      due_date: milestoneForm.due_date ? new Date(milestoneForm.due_date).toISOString() : null,
      is_mandatory: Boolean(milestoneForm.is_mandatory),
    };

    try {
      setSavingMilestone(true);
      if (editingMilestone) {
        await curriculumAPI.updateProjectMilestone(editingMilestone.id, payload);
        toast.success('Milestone updated.');
      } else {
        await curriculumAPI.addProjectMilestone(selectedProject.id, payload);
        toast.success('Milestone added.');
      }
      setShowMilestoneForm(false);
      setEditingMilestone(null);
      await loadProjects();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save milestone.');
    } finally {
      setSavingMilestone(false);
    }
  };

  const handleDeleteMilestone = async (milestone) => {
    try {
      setActionBusy(true);
      await curriculumAPI.deleteProjectMilestone(milestone.id);
      toast.success('Milestone deleted.');
      setConfirmAction(null);
      await loadProjects();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to delete milestone.');
    } finally {
      setActionBusy(false);
    }
  };

  // Inline Submission evaluation
  const openInlineEvaluate = (sub) => {
    if (evaluatingSubId === sub.id) {
      setEvaluatingSubId(null);
      return;
    }
    setEvaluatingSubId(sub.id);
    setReviewForm({
      status: ['approved', 'revision_required', 'rejected'].includes(sub.status) ? sub.status : 'approved',
      score: sub.score !== null && sub.score !== undefined ? String(sub.score) : '',
      feedback: sub.feedback || '',
    });
  };

  const handleSubmitReview = async (e, subId) => {
    e.preventDefault();
    if (!selectedProject) return;
    let numericScore = null;
    if (reviewForm.score !== '') {
      const parsed = Number(reviewForm.score);
      if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) {
        toast.error('Score must be between 0 and 100.');
        return;
      }
      numericScore = Math.round(parsed);
    }

    try {
      setSubmittingReview(true);
      await curriculumAPI.reviewProjectSubmission(subId, {
        status: reviewForm.status,
        score: numericScore,
        feedback: reviewForm.feedback.trim() || null,
      });
      toast.success('Evaluation saved.');
      setEvaluatingSubId(null);
      await Promise.all([loadProjectSubmissions(selectedProject.id), loadProjects()]);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save evaluation.');
    } finally {
      setSubmittingReview(false);
    }
  };

  // KPI totals from active projects
  const publishedCount = activeProjects.filter((p) => p.is_published).length;
  const draftCount = activeProjects.length - publishedCount;
  const totalMilestones = activeProjects.reduce((acc, p) => acc + (p.milestones?.length || 0), 0);
  const totalSubmissions = activeProjects.reduce((acc, p) => acc + (p.submissions_count || 0), 0);
  const totalPendingReviews = activeProjects.reduce((acc, p) => acc + (p.pending_reviews_count || 0), 0);

  const rubricEntries = useMemo(
    () => parseRubricToRows(selectedProject?.evaluation_rubric),
    [selectedProject]
  );

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title="Projects"
        subtitle={
          currentDomain
            ? `Capstone projects, milestones, and evaluations for ${currentDomain.name}`
            : 'Create, organize, and evaluate capstone projects in one workspace'
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full space-y-5">
        <AdminPageHeading
          eyebrow={currentDomain ? `${currentDomain.name} Projects` : 'Capstone Workspace'}
          title="Projects & Capstones"
          description="Create, organize, and evaluate capstone projects, milestones, and student deliverables in one workspace."
          actions={
            !hasNoAssignedDomains && (
              <Button variant="primary" size="sm" icon={Plus} onClick={openInlineCreateForm}>
                New Project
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
          <LoadingSpinner text="Loading capstone projects..." />
        ) : (
          <>
            {/* Compact 4-Card KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <AdminMetricCard
                label="Total Projects"
                value={activeProjects.length}
                note={archivedProjects.length > 0 ? `${archivedProjects.length} archived` : 'Active capstones'}
                icon={FolderKanban}
              />
              <AdminMetricCard
                label="Published"
                value={publishedCount}
                note={`${draftCount} draft`}
                icon={CheckCircle2}
              />
              <AdminMetricCard
                label="Milestones"
                value={totalMilestones}
                note="Delivery checkpoints"
                icon={Flag}
                accent="sky"
              />
              <AdminMetricCard
                label="Submissions"
                value={totalSubmissions}
                note={totalPendingReviews > 0 ? `${totalPendingReviews} pending review` : 'Learner deliverables'}
                icon={Users}
                accent="amber"
              />
            </div>

            {/* SAME-PAGE MASTER-DETAIL SPLIT WORKSPACE */}
            <div className="grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] gap-5 items-start">
              {/* LEFT COLUMN: Compact Project List */}
              <div className="rounded-xl border border-[#E5EBE7] bg-white p-4 shadow-[0_5px_18px_rgba(32,70,49,0.03)] space-y-3">
                {/* Active / Archived Pill Toggle */}
                <div className="grid grid-cols-2 rounded-lg border border-[#D7E2DB] bg-[#F7FAF8] p-0.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setViewMode('active')}
                    className={`rounded-md py-1.5 transition-colors ${
                      viewMode === 'active'
                        ? 'bg-white text-[#172B24] shadow-xs'
                        : 'text-[#64756B] hover:text-[#172B24]'
                    }`}
                  >
                    Active ({activeProjects.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('archived')}
                    className={`rounded-md py-1.5 transition-colors ${
                      viewMode === 'archived'
                        ? 'bg-white text-[#172B24] shadow-xs'
                        : 'text-[#64756B] hover:text-[#172B24]'
                    }`}
                  >
                    Archived ({archivedProjects.length})
                  </button>
                </div>

                {/* Search + Status/Difficulty Filters */}
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A8B82]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search projects..."
                      className="w-full rounded-lg border border-[#D7E2DB] bg-white pl-8 pr-2.5 py-1.5 text-xs text-[#172B24] placeholder:text-[#8A9A91] focus:border-[#2F8052] focus:outline-none"
                    />
                  </div>
                  {viewMode === 'active' ? (
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="rounded-lg border border-[#D7E2DB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                    >
                      <option value="all">Status</option>
                      <option value="published">Published</option>
                      <option value="draft">Draft</option>
                    </select>
                  ) : (
                    <select
                      value={difficultyFilter}
                      onChange={(e) => setDifficultyFilter(e.target.value)}
                      className="rounded-lg border border-[#D7E2DB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                    >
                      <option value="all">Level</option>
                      {DIFFICULTY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Vertical Stack of Minimal Project Cards */}
                {displayedProjects.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#D7E2DB] bg-[#F7FAF8] px-4 py-8 text-center space-y-2">
                    <FolderKanban className="w-6 h-6 text-[#2F8052]/60 mx-auto" />
                    <p className="text-xs font-bold text-[#172B24]">
                      {viewMode === 'archived'
                        ? 'No archived projects'
                        : activeProjects.length === 0
                          ? 'No projects yet'
                          : 'No matching projects'}
                    </p>
                    <p className="text-[11px] text-[#64756B]">
                      {viewMode === 'archived'
                        ? 'Archived projects stay safely accessible here.'
                        : activeProjects.length === 0
                          ? 'Click + New Project to create your first capstone.'
                          : 'Try adjusting your search or filter.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[68vh] overflow-y-auto pr-0.5">
                    {displayedProjects.map((proj) => {
                      const isSelected = panelMode !== 'create' && selectedProjectId === proj.id;
                      return (
                        <button
                          key={proj.id}
                          type="button"
                          onClick={() => handleSelectProject(proj)}
                          className={`w-full text-left rounded-xl border p-3.5 transition-all space-y-2 ${
                            isSelected
                              ? 'border-[#2F8052] bg-[#E2F2E8]/45 shadow-xs'
                              : 'border-[#E5EBE7] bg-white hover:border-[#BFD9C8] hover:bg-[#F7FAF8]/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center rounded-md bg-[#F1F5F2] px-2 py-0.5 text-[10px] font-bold text-[#3F5247] truncate">
                              {proj.domain_name || 'Domain'} · Phase {proj.phase_number || 1} · Week {proj.week_number || 1}
                            </span>
                            <AdminStatusPill>
                              {proj.is_archived ? 'Archived' : proj.is_published ? 'Published' : 'Draft'}
                            </AdminStatusPill>
                          </div>

                          <div className="text-sm font-extrabold text-[#172B24] leading-snug line-clamp-2">
                            {proj.title}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#52635A]">
                            <span>{proj.milestones?.length || 0} milestones</span>
                            <span className="text-[#CBD5CE]">·</span>
                            <span>{proj.submissions_count || 0} submissions</span>
                            {proj.pending_reviews_count > 0 && (
                              <>
                                <span className="text-[#CBD5CE]">·</span>
                                <span className="font-bold text-amber-700">
                                  {proj.pending_reviews_count} pending
                                </span>
                              </>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* RIGHT COLUMN: Inline Workspace Panel (Create/Edit OR Project Inspector) */}
              <div className="rounded-xl border border-[#E5EBE7] bg-white shadow-[0_5px_18px_rgba(32,70,49,0.03)] min-h-[460px]">
                {/* MODE 1: Inline Create / Edit Project Form */}
                {panelMode === 'create' || panelMode === 'edit' ? (
                  <form onSubmit={handleSaveProject} className="p-5 sm:p-6 space-y-5">
                    <div className="flex items-center justify-between gap-3 border-b border-[#E5EBE7] pb-4">
                      <div>
                        <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#2F8052]">
                          {panelMode === 'edit' ? 'Editing Capstone' : 'New Capstone Project'}
                        </span>
                        <h2 className="mt-0.5 font-['Manrope'] text-lg font-extrabold text-[#172B24]">
                          {panelMode === 'edit' ? projectForm.title || 'Edit Project' : 'Create Capstone Project'}
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPanelMode('view')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D7E2DB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#52635A] hover:bg-[#F7FAF8] hover:text-[#172B24]"
                      >
                        <X className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                    </div>

                    {/* Core Project Fields */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-[#172B24] mb-1">Technical Domain *</label>
                        <select
                          value={projectForm.domain_id}
                          disabled={panelMode === 'edit'}
                          onChange={(e) => {
                            const val = e.target.value;
                            setProjectForm((prev) => ({ ...prev, domain_id: val, associated_badge_id: '', phase_number: '', week_number: '' }));
                            loadFormDomainOptions(val);
                          }}
                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-3 py-2 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none disabled:bg-[#F3F7F4] disabled:text-[#64756B]"
                          required
                        >
                          <option value="">Select domain...</option>
                          {authorizedDomains.map((dom) => (
                            <option key={dom.id} value={dom.id}>
                              {dom.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-[#172B24] mb-1">Project Title *</label>
                        <input
                          type="text"
                          value={projectForm.title}
                          onChange={(e) => setProjectForm((prev) => ({ ...prev, title: e.target.value }))}
                          placeholder="e.g., Serverless Order Platform on AWS"
                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-3 py-2 text-xs text-[#172B24] placeholder:text-[#8A9A91] focus:border-[#2F8052] focus:outline-none"
                          required
                        />
                      </div>
                    </div>

                    {/* Mandatory Phase & Week Selection */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-[#172B24] mb-1">
                          Curriculum Phase *
                        </label>
                        <select
                          required
                          value={projectForm.phase_number}
                          onChange={(e) =>
                            setProjectForm((prev) => ({
                              ...prev,
                              phase_number: e.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-3 py-2 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                        >
                          <option value="">Select Phase...</option>
                          {(domainPhases.length > 0
                            ? domainPhases.map((p) => ({
                                number: p.phase_number,
                                label: `Phase ${p.phase_number}: ${p.title}`,
                              }))
                            : [1, 2, 3, 4].map((n) => ({ number: n, label: `Phase ${n}` }))
                          ).map((opt) => (
                            <option key={opt.number} value={opt.number}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-[#172B24] mb-1">
                          Curriculum Week *
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="52"
                          required
                          value={projectForm.week_number}
                          onChange={(e) =>
                            setProjectForm((prev) => ({ ...prev, week_number: e.target.value }))
                          }
                          placeholder="e.g. 1"
                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-3 py-2 text-xs text-[#172B24] placeholder:text-[#8A9A91] focus:border-[#2F8052] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-[#172B24] mb-1">Difficulty</label>
                        <select
                          value={projectForm.difficulty}
                          onChange={(e) => setProjectForm((prev) => ({ ...prev, difficulty: e.target.value }))}
                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-3 py-2 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                        >
                          {DIFFICULTY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#172B24] mb-1">Submission Deadline</label>
                        <input
                          type="datetime-local"
                          value={projectForm.deadline}
                          onChange={(e) => setProjectForm((prev) => ({ ...prev, deadline: e.target.value }))}
                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-3 py-2 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#172B24] mb-1">Deliverable Format</label>
                        <select
                          value={projectForm.deliverable_format}
                          onChange={(e) => setProjectForm((prev) => ({ ...prev, deliverable_format: e.target.value }))}
                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-3 py-2 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                        >
                          {DELIVERABLE_FORMATS.map((fmt) => (
                            <option key={fmt.value} value={fmt.value}>
                              {fmt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-[#172B24] mb-1">
                          Tech Stack <span className="font-normal text-[#64756B]">(comma-separated)</span>
                        </label>
                        <input
                          type="text"
                          value={projectForm.required_technologies_text}
                          onChange={(e) =>
                            setProjectForm((prev) => ({ ...prev, required_technologies_text: e.target.value }))
                          }
                          placeholder="AWS Lambda, React, DynamoDB, Docker"
                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-3 py-2 text-xs text-[#172B24] placeholder:text-[#8A9A91] focus:border-[#2F8052] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#172B24] mb-1">Completion Badge</label>
                        <select
                          value={projectForm.associated_badge_id}
                          onChange={(e) => setProjectForm((prev) => ({ ...prev, associated_badge_id: e.target.value }))}
                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-3 py-2 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                        >
                          <option value="">None (no auto-award)</option>
                          {domainBadges.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Submission & Visibility Switches */}
                    <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] px-4 py-3 text-xs text-[#2E3F35]">
                      <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={projectForm.repo_url_required}
                          onChange={(e) => setProjectForm((prev) => ({ ...prev, repo_url_required: e.target.checked }))}
                          className="rounded border-[#BFD9C8] text-[#2F8052] focus:ring-[#2F8052]"
                        />
                        Require Repo URL
                      </label>
                      <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={projectForm.deploy_url_required}
                          onChange={(e) => setProjectForm((prev) => ({ ...prev, deploy_url_required: e.target.checked }))}
                          className="rounded border-[#BFD9C8] text-[#2F8052] focus:ring-[#2F8052]"
                        />
                        Require Live URL
                      </label>
                      <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={projectForm.is_team_based}
                          onChange={(e) => setProjectForm((prev) => ({ ...prev, is_team_based: e.target.checked }))}
                          className="rounded border-[#BFD9C8] text-[#2F8052] focus:ring-[#2F8052]"
                        />
                        Team Capstone
                      </label>
                      <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={projectForm.is_published}
                          onChange={(e) => setProjectForm((prev) => ({ ...prev, is_published: e.target.checked }))}
                          className="rounded border-[#BFD9C8] text-[#2F8052] focus:ring-[#2F8052]"
                        />
                        Publish to students
                      </label>
                    </div>

                    {/* Specification Text Areas */}
                    <div className="space-y-3.5">
                      <div>
                        <label className="block text-xs font-bold text-[#172B24] mb-1">Problem Statement</label>
                        <textarea
                          rows={3}
                          value={projectForm.problem_statement}
                          onChange={(e) => setProjectForm((prev) => ({ ...prev, problem_statement: e.target.value }))}
                          placeholder="Describe the engineering challenge students will solve..."
                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-3 py-2 text-xs text-[#172B24] placeholder:text-[#8A9A91] focus:border-[#2F8052] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#172B24] mb-1">Deliverables & Instructions</label>
                        <textarea
                          rows={3}
                          value={projectForm.instructions}
                          onChange={(e) => setProjectForm((prev) => ({ ...prev, instructions: e.target.value }))}
                          placeholder="List expected deliverables, architecture requirements, and deployment steps..."
                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-3 py-2 text-xs text-[#172B24] placeholder:text-[#8A9A91] focus:border-[#2F8052] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#172B24] mb-1">Learning Objectives</label>
                        <textarea
                          rows={2}
                          value={projectForm.learning_objectives}
                          onChange={(e) => setProjectForm((prev) => ({ ...prev, learning_objectives: e.target.value }))}
                          placeholder="Key practical outcomes demonstrated upon completion..."
                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-3 py-2 text-xs text-[#172B24] placeholder:text-[#8A9A91] focus:border-[#2F8052] focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Evaluation Rubric Builder */}
                    <div className="rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-extrabold text-[#172B24]">Evaluation Rubric</h4>
                        <button
                          type="button"
                          onClick={() =>
                            setProjectForm((prev) => ({
                              ...prev,
                              rubric_rows: [...prev.rubric_rows, { name: '', weight: '' }],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#D7E2DB] bg-white px-2.5 py-1 text-[11px] font-bold text-[#2F8052] hover:bg-[#E2F2E8]"
                        >
                          <Plus className="w-3 h-3" />
                          Add Criterion
                        </button>
                      </div>
                      {projectForm.rubric_rows.length === 0 ? (
                        <p className="text-[11px] text-[#64756B]">
                          Optional scoring criteria (e.g., Architecture 40 pts, Security 35 pts, Deployment 25 pts).
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {projectForm.rubric_rows.map((row, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                              <input
                                type="text"
                                value={row.name}
                                onChange={(e) => {
                                  const next = [...projectForm.rubric_rows];
                                  next[idx] = { ...next[idx], name: e.target.value };
                                  setProjectForm((prev) => ({ ...prev, rubric_rows: next }));
                                }}
                                placeholder="Criterion name"
                                className="flex-1 rounded-lg border border-[#D7E2DB] bg-white px-3 py-1.5 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                              />
                              <input
                                type="text"
                                value={row.weight}
                                onChange={(e) => {
                                  const next = [...projectForm.rubric_rows];
                                  next[idx] = { ...next[idx], weight: e.target.value };
                                  setProjectForm((prev) => ({ ...prev, rubric_rows: next }));
                                }}
                                placeholder="Points"
                                className="w-24 rounded-lg border border-[#D7E2DB] bg-white px-3 py-1.5 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setProjectForm((prev) => ({
                                    ...prev,
                                    rubric_rows: prev.rubric_rows.filter((_, i) => i !== idx),
                                  }))
                                }
                                className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                                title="Remove"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 border-t border-[#E5EBE7] pt-4">
                      <Button type="button" variant="secondary" size="sm" onClick={() => setPanelMode('view')}>
                        Cancel
                      </Button>
                      <Button type="submit" variant="primary" size="sm" isLoading={savingProject}>
                        {panelMode === 'edit' ? 'Save Changes' : 'Create Project'}
                      </Button>
                    </div>
                  </form>
                ) : !selectedProject ? (
                  /* Empty Right Panel */
                  <div className="flex flex-col items-center justify-center p-10 text-center min-h-[460px]">
                    <div className="mb-3 grid h-12 w-12 place-items-center rounded-xl bg-[#E2F2E8] text-[#2F8052]">
                      <FolderKanban className="h-6 w-6" />
                    </div>
                    <h3 className="text-base font-extrabold text-[#172B24]">
                      {activeProjects.length === 0 ? 'No capstone projects yet' : 'Select a project to inspect'}
                    </h3>
                    <p className="mt-1 max-w-sm text-xs leading-5 text-[#64756B]">
                      {activeProjects.length === 0
                        ? 'Create your first capstone project right here with deliverables, milestones, rubrics, and grading.'
                        : 'Click any project on the left to inspect its details, milestones, and student submissions.'}
                    </p>
                    <div className="mt-4">
                      <Button variant="primary" size="sm" icon={Plus} onClick={openInlineCreateForm}>
                        Create Capstone Project
                      </Button>
                    </div>
                  </div>
                ) : (
                  /* MODE 2: Inline Project Workspace Inspector */
                  <div className="p-5 sm:p-6 space-y-5">
                    {/* Workspace Header */}
                    <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-4">
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center rounded-md bg-[#E2F2E8] px-2.5 py-0.5 text-[11px] font-extrabold text-[#276B45]">
                            {selectedProject.domain_name || 'Domain'} · Phase {selectedProject.phase_number || 1} · Week {selectedProject.week_number || 1}
                          </span>
                          <AdminStatusPill>
                            {selectedProject.is_archived
                              ? 'Archived'
                              : selectedProject.is_published
                                ? 'Published'
                                : 'Draft'}
                          </AdminStatusPill>
                          <span className="inline-flex items-center rounded-full bg-[#F1F5F2] px-2.5 py-0.5 text-[10px] font-bold capitalize text-[#3F5247]">
                            {selectedProject.difficulty || 'intermediate'}
                          </span>
                          <span className="inline-flex items-center rounded-full bg-[#F1F5F2] px-2.5 py-0.5 text-[10px] font-bold text-[#3F5247]">
                            {selectedProject.is_team_based ? 'Team' : 'Individual'}
                          </span>
                        </div>

                        <h2 className="font-['Manrope'] text-xl sm:text-2xl font-extrabold tracking-tight text-[#172B24]">
                          {selectedProject.title}
                        </h2>
                      </div>

                      {/* Direct Actions: Edit · Publish/Draft · Archive/Restore · Delete */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openInlineEditForm(selectedProject)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7E2DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#172B24] hover:border-[#2F8052] hover:text-[#2F8052] transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>

                        {!selectedProject.is_archived ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleTogglePublish(selectedProject)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7E2DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#172B24] hover:border-[#2F8052] hover:text-[#2F8052] transition-colors"
                            >
                              {selectedProject.is_published ? (
                                <>
                                  <EyeOff className="w-3.5 h-3.5" />
                                  Move to Draft
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3.5 h-3.5 text-[#2F8052]" />
                                  Publish
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction({ type: 'archive_project', item: selectedProject })}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7E2DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#52635A] hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 transition-colors"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              Archive
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleRestoreProject(selectedProject)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F8052] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#256943] transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Restore
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={!selectedProject.can_delete}
                          onClick={() => setConfirmAction({ type: 'delete_project', item: selectedProject })}
                          title={
                            selectedProject.can_delete
                              ? 'Permanently delete this project'
                              : 'Has student submissions — archive instead to preserve student history'
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            selectedProject.can_delete
                              ? 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50 hover:border-rose-300'
                              : 'border-[#E5EBE7] bg-[#F7FAF8] text-[#9AA8A0] cursor-not-allowed'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </div>
                    </div>

                    {/* Clean Underline Tabs */}
                    <div className="flex items-center gap-5 border-b border-[#E5EBE7]">
                      {[
                        { id: 'overview', label: 'Overview' },
                        { id: 'milestones', label: `Milestones (${selectedProject.milestones?.length || 0})` },
                        {
                          id: 'submissions',
                          label: `Submissions (${selectedProject.submissions_count || 0})`,
                          hasDot: (selectedProject.pending_reviews_count || 0) > 0,
                        },
                      ].map((tab) => {
                        const isActive = activeTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveTab(tab.id)}
                            className={`relative pb-2.5 text-xs font-bold transition-colors inline-flex items-center gap-1.5 ${
                              isActive
                                ? 'text-[#2F8052]'
                                : 'text-[#64756B] hover:text-[#172B24]'
                            }`}
                          >
                            {tab.label}
                            {tab.hasDot && (
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" title="Pending evaluations" />
                            )}
                            {isActive && (
                              <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full bg-[#2F8052]" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* TAB 1: Overview (2-column internal layout matching visual mockup) */}
                    {activeTab === 'overview' && (
                      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_240px] gap-6 items-start">
                        <div className="space-y-5 min-w-0">
                          <div>
                            <h3 className="text-xs font-extrabold text-[#172B24] mb-1.5">Problem Statement</h3>
                            <p className="text-xs leading-6 text-[#3F5247] whitespace-pre-wrap">
                              {selectedProject.problem_statement || 'No problem statement added yet.'}
                            </p>
                          </div>

                          <div>
                            <h3 className="text-xs font-extrabold text-[#172B24] mb-1.5">Deliverables & Instructions</h3>
                            <p className="text-xs leading-6 text-[#3F5247] whitespace-pre-wrap">
                              {selectedProject.instructions || 'No deliverable instructions added yet.'}
                            </p>
                          </div>

                          {selectedProject.learning_objectives && (
                            <div>
                              <h3 className="text-xs font-extrabold text-[#172B24] mb-1.5">Learning Objectives</h3>
                              <p className="text-xs leading-6 text-[#3F5247] whitespace-pre-wrap">
                                {selectedProject.learning_objectives}
                              </p>
                            </div>
                          )}

                          <div>
                            <h3 className="text-xs font-extrabold text-[#172B24] mb-2">Evaluation Rubric</h3>
                            {rubricEntries.length === 0 ? (
                              <p className="text-xs text-[#64756B]">
                                No rubric criteria configured. Click <strong>Edit</strong> to add scoring criteria.
                              </p>
                            ) : (
                              <div className="rounded-xl border border-[#E5EBE7] overflow-hidden">
                                <table className="w-full text-left text-xs">
                                  <tbody className="divide-y divide-[#EDF2EE]">
                                    {rubricEntries.map((row, idx) => (
                                      <tr key={idx} className="bg-white">
                                        <td className="px-3.5 py-2.5 font-semibold text-[#172B24]">{row.name}</td>
                                        <td className="px-3.5 py-2.5 text-right font-bold text-[#2F8052] whitespace-nowrap">
                                          {row.weight !== '' ? `${row.weight} pts` : '—'}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Soft Inset Metadata Card */}
                        <div className="rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] p-4 space-y-4 text-xs">
                          <div>
                            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#64756B]">
                              Deadline
                            </span>
                            <span className="mt-0.5 block font-bold text-[#172B24]">
                              {selectedProject.deadline
                                ? new Date(selectedProject.deadline).toLocaleString([], {
                                    dateStyle: 'medium',
                                    timeStyle: 'short',
                                  })
                                : 'No deadline set'}
                            </span>
                          </div>

                          <div>
                            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#64756B]">
                              Required Links
                            </span>
                            <span className="mt-0.5 block font-semibold text-[#172B24]">
                              {[
                                selectedProject.repo_url_required ? 'GitHub Repo' : null,
                                selectedProject.deploy_url_required ? 'Live URL' : null,
                              ]
                                .filter(Boolean)
                                .join(' · ') || 'Optional links'}
                            </span>
                            <span className="mt-0.5 block text-[11px] text-[#64756B]">
                              {formatDeliverableLabel(selectedProject.deliverable_format)}
                            </span>
                          </div>

                          <div>
                            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#64756B] mb-1.5">
                              Tech Stack
                            </span>
                            {selectedProject.required_technologies?.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {selectedProject.required_technologies.map((tech, idx) => (
                                  <span
                                    key={idx}
                                    className="rounded-md border border-[#D7E2DB] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#2E3F35]"
                                  >
                                    {tech}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[11px] text-[#64756B]">Not specified</span>
                            )}
                          </div>

                          <div>
                            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#64756B] mb-1">
                              Completion Badge
                            </span>
                            {selectedProject.badge_name ? (
                              <div className="rounded-lg bg-[#E2F2E8] px-2.5 py-2 text-[11px] font-bold text-[#276B45] flex items-start gap-1.5">
                                <Award className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{selectedProject.badge_name} (auto-awarded)</span>
                              </div>
                            ) : (
                              <span className="text-[11px] text-[#64756B]">None linked</span>
                            )}
                          </div>

                          <div className="border-t border-[#E5EBE7] pt-3">
                            <span className="block text-[10px] font-bold uppercase tracking-wider text-[#7A8B82]">
                              Curriculum Placement
                            </span>
                            <span className="mt-0.5 block text-[11px] font-extrabold text-[#172B24]">
                              Phase {selectedProject.phase_number || 1} · Week {selectedProject.week_number || 1}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* TAB 2: Milestones (Inline CRUD) */}
                    {activeTab === 'milestones' && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-xs text-[#64756B]">
                            Structured checkpoints students deliver across this capstone.
                          </p>
                          {!showMilestoneForm && (
                            <Button variant="primary" size="sm" icon={Plus} onClick={openInlineAddMilestone}>
                              Add Milestone
                            </Button>
                          )}
                        </div>

                        {showMilestoneForm && (
                          <form
                            onSubmit={handleSaveMilestone}
                            className="rounded-xl border border-[#BFD9C8] bg-[#F7FAF8] p-4 space-y-3"
                          >
                            <div className="flex items-center justify-between">
                              <h4 className="text-xs font-extrabold text-[#172B24]">
                                {editingMilestone ? 'Edit Milestone' : 'New Milestone'}
                              </h4>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowMilestoneForm(false);
                                  setEditingMilestone(null);
                                }}
                                className="text-[#64756B] hover:text-[#172B24]"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                              <div>
                                <label className="block text-[11px] font-bold text-[#172B24] mb-1"># *</label>
                                <input
                                  type="number"
                                  min="1"
                                  value={milestoneForm.milestone_number}
                                  onChange={(e) =>
                                    setMilestoneForm((prev) => ({ ...prev, milestone_number: e.target.value }))
                                  }
                                  className="w-full rounded-lg border border-[#D7E2DB] bg-white px-2.5 py-1.5 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                                  required
                                />
                              </div>
                              <div className="sm:col-span-3">
                                <label className="block text-[11px] font-bold text-[#172B24] mb-1">Title *</label>
                                <input
                                  type="text"
                                  value={milestoneForm.title}
                                  onChange={(e) => setMilestoneForm((prev) => ({ ...prev, title: e.target.value }))}
                                  placeholder="e.g., Architecture & API Spec"
                                  className="w-full rounded-lg border border-[#D7E2DB] bg-white px-2.5 py-1.5 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                                  required
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-[11px] font-bold text-[#172B24] mb-1">Deliverables</label>
                                <input
                                  type="text"
                                  value={milestoneForm.deliverables}
                                  onChange={(e) =>
                                    setMilestoneForm((prev) => ({ ...prev, deliverables: e.target.value }))
                                  }
                                  placeholder="e.g., Diagram + OpenAPI file"
                                  className="w-full rounded-lg border border-[#D7E2DB] bg-white px-2.5 py-1.5 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-bold text-[#172B24] mb-1">Due Date</label>
                                <input
                                  type="datetime-local"
                                  value={milestoneForm.due_date}
                                  onChange={(e) => setMilestoneForm((prev) => ({ ...prev, due_date: e.target.value }))}
                                  className="w-full rounded-lg border border-[#D7E2DB] bg-white px-2.5 py-1.5 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-[#172B24] mb-1">Instructions</label>
                              <textarea
                                rows={2}
                                value={milestoneForm.instructions}
                                onChange={(e) =>
                                  setMilestoneForm((prev) => ({ ...prev, instructions: e.target.value }))
                                }
                                placeholder="Checkpoint expectations..."
                                className="w-full rounded-lg border border-[#D7E2DB] bg-white px-2.5 py-1.5 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#172B24] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={milestoneForm.is_mandatory}
                                  onChange={(e) =>
                                    setMilestoneForm((prev) => ({ ...prev, is_mandatory: e.target.checked }))
                                  }
                                  className="rounded border-[#BFD9C8] text-[#2F8052] focus:ring-[#2F8052]"
                                />
                                Mandatory checkpoint
                              </label>
                              <div className="flex items-center gap-2">
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => {
                                    setShowMilestoneForm(false);
                                    setEditingMilestone(null);
                                  }}
                                >
                                  Cancel
                                </Button>
                                <Button type="submit" variant="primary" size="sm" isLoading={savingMilestone}>
                                  {editingMilestone ? 'Update' : 'Add Milestone'}
                                </Button>
                              </div>
                            </div>
                          </form>
                        )}

                        {!selectedProject.milestones || selectedProject.milestones.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-[#D7E2DB] bg-[#F7FAF8] px-4 py-8 text-center">
                            <p className="text-xs font-bold text-[#172B24]">No milestones yet</p>
                            <p className="mt-1 text-[11px] text-[#64756B]">
                              Add intermediate checkpoints so students deliver work step-by-step.
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {selectedProject.milestones.map((m) => (
                              <div
                                key={m.id}
                                className="rounded-xl border border-[#E5EBE7] bg-white p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                              >
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="rounded bg-[#E2F2E8] px-2 py-0.5 text-[10px] font-extrabold text-[#276B45]">
                                      #{m.milestone_number}
                                    </span>
                                    <span className="text-xs font-extrabold text-[#172B24]">{m.title}</span>
                                    <AdminStatusPill tone={m.is_mandatory ? 'success' : 'neutral'}>
                                      {m.is_mandatory ? 'Mandatory' : 'Optional'}
                                    </AdminStatusPill>
                                  </div>
                                  {m.deliverables && (
                                    <p className="text-xs text-[#3F5247]">
                                      <span className="font-bold text-[#52635A]">Deliverables:</span> {m.deliverables}
                                    </p>
                                  )}
                                  {m.instructions && (
                                    <p className="text-xs text-[#52635A] whitespace-pre-wrap">{m.instructions}</p>
                                  )}
                                  {m.due_date && (
                                    <p className="inline-flex items-center gap-1 text-[11px] text-[#64756B]">
                                      <Calendar className="w-3 h-3" />
                                      Due {new Date(m.due_date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                                    </p>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => openInlineEditMilestone(m)}
                                    className="rounded-lg border border-[#E5EBE7] px-2.5 py-1 text-[11px] font-semibold text-[#3F5247] hover:border-[#2F8052] hover:text-[#2F8052]"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmAction({ type: 'delete_milestone', item: m })}
                                    className="rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                                  >
                                    Delete
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* TAB 3: Submissions & Inline Evaluation */}
                    {activeTab === 'submissions' && (
                      <div className="space-y-3">
                        {submissionsLoading ? (
                          <LoadingSpinner text="Loading student submissions..." />
                        ) : submissions.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-[#D7E2DB] bg-[#F7FAF8] px-4 py-8 text-center">
                            <ClipboardCheck className="w-6 h-6 text-[#2F8052]/60 mx-auto mb-1.5" />
                            <p className="text-xs font-bold text-[#172B24]">No student submissions yet</p>
                            <p className="mt-1 text-[11px] text-[#64756B]">
                              {selectedProject.is_published
                                ? 'Student deliverables will appear here once submitted.'
                                : 'Publish this project when ready for students to submit.'}
                            </p>
                          </div>
                        ) : (
                          submissions.map((sub) => {
                            const badgeInfo = formatSubmissionStatus(sub.status);
                            const isEvaluating = evaluatingSubId === sub.id;
                            return (
                              <div
                                key={sub.id}
                                className="rounded-xl border border-[#E5EBE7] bg-white p-4 space-y-3"
                              >
                                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                                  <div className="min-w-0 space-y-1.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-xs font-extrabold text-[#172B24]">{sub.student_name}</span>
                                      {sub.student_reg_id && (
                                        <span className="rounded bg-[#F1F5F2] px-1.5 py-0.5 text-[10px] font-bold text-[#52635A]">
                                          {sub.student_reg_id}
                                        </span>
                                      )}
                                      <span className="rounded-full bg-[#EDF3EF] px-2 py-0.5 text-[10px] font-bold text-[#3F5247]">
                                        v{sub.version || 1}
                                      </span>
                                      <AdminStatusPill tone={badgeInfo.tone}>{badgeInfo.label}</AdminStatusPill>
                                      {sub.score !== null && sub.score !== undefined && (
                                        <span className="rounded-full bg-[#E2F2E8] px-2 py-0.5 text-[10px] font-extrabold text-[#276B45]">
                                          {sub.score}/100
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-3 text-xs">
                                      {sub.repo_url && (
                                        <a
                                          href={sub.repo_url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 font-semibold text-[#2F8052] hover:underline"
                                        >
                                          <GitBranch className="w-3.5 h-3.5" />
                                          Repository
                                          <ExternalLink className="w-3 h-3" />
                                        </a>
                                      )}
                                      {sub.live_url && (
                                        <a
                                          href={sub.live_url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 font-semibold text-[#2F8052] hover:underline"
                                        >
                                          <Globe className="w-3.5 h-3.5" />
                                          Live URL
                                          <ExternalLink className="w-3 h-3" />
                                        </a>
                                      )}
                                      {sub.submitted_at && (
                                        <span className="text-[11px] text-[#64756B]">
                                          {new Date(sub.submitted_at).toLocaleString([], {
                                            dateStyle: 'medium',
                                            timeStyle: 'short',
                                          })}
                                        </span>
                                      )}
                                    </div>

                                    {sub.deliverable_text && (
                                      <p className="rounded-lg bg-[#F7FAF8] border border-[#E5EBE7] px-3 py-2 text-xs text-[#2E3F35] whitespace-pre-wrap">
                                        {sub.deliverable_text}
                                      </p>
                                    )}

                                    {sub.feedback && !isEvaluating && (
                                      <p className="rounded-lg bg-amber-50/60 border border-amber-200/70 px-3 py-2 text-xs text-[#3F4A43]">
                                        <span className="font-bold text-[#172B24]">
                                          Feedback{sub.reviewer_name ? ` (${sub.reviewer_name})` : ''}:
                                        </span>{' '}
                                        {sub.feedback}
                                      </p>
                                    )}
                                  </div>

                                  <Button
                                    variant={isEvaluating ? 'secondary' : 'primary'}
                                    size="sm"
                                    onClick={() => openInlineEvaluate(sub)}
                                  >
                                    {isEvaluating ? 'Close' : sub.reviewed_at ? 'Update Review' : 'Evaluate'}
                                  </Button>
                                </div>

                                {/* Inline Evaluation Form */}
                                {isEvaluating && (
                                  <form
                                    onSubmit={(e) => handleSubmitReview(e, sub.id)}
                                    className="rounded-xl border border-[#BFD9C8] bg-[#F7FAF8] p-3.5 space-y-3"
                                  >
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                      <div>
                                        <label className="block text-[11px] font-bold text-[#172B24] mb-1">
                                          Decision *
                                        </label>
                                        <div className="grid grid-cols-3 gap-1.5">
                                          {[
                                            { value: 'approved', label: 'Approve', cls: 'border-[#2F8052] bg-[#E2F2E8] text-[#276B45]' },
                                            { value: 'revision_required', label: 'Revise', cls: 'border-amber-400 bg-amber-50 text-amber-800' },
                                            { value: 'rejected', label: 'Reject', cls: 'border-rose-400 bg-rose-50 text-rose-700' },
                                          ].map((opt) => (
                                            <button
                                              key={opt.value}
                                              type="button"
                                              onClick={() => setReviewForm((prev) => ({ ...prev, status: opt.value }))}
                                              className={`rounded-lg border py-1.5 text-[11px] font-bold transition-colors ${
                                                reviewForm.status === opt.value
                                                  ? opt.cls
                                                  : 'border-[#D7E2DB] bg-white text-[#52635A]'
                                              }`}
                                            >
                                              {opt.label}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                      <div>
                                        <label className="block text-[11px] font-bold text-[#172B24] mb-1">
                                          Score (0–100)
                                        </label>
                                        <input
                                          type="number"
                                          min="0"
                                          max="100"
                                          value={reviewForm.score}
                                          onChange={(e) => setReviewForm((prev) => ({ ...prev, score: e.target.value }))}
                                          placeholder="e.g., 92"
                                          className="w-full rounded-lg border border-[#D7E2DB] bg-white px-2.5 py-1.5 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                                        />
                                      </div>
                                    </div>

                                    <div>
                                      <label className="block text-[11px] font-bold text-[#172B24] mb-1">
                                        Reviewer Feedback
                                      </label>
                                      <textarea
                                        rows={2}
                                        value={reviewForm.feedback}
                                        onChange={(e) =>
                                          setReviewForm((prev) => ({ ...prev, feedback: e.target.value }))
                                        }
                                        placeholder="Constructive evaluation notes..."
                                        className="w-full rounded-lg border border-[#D7E2DB] bg-white px-2.5 py-1.5 text-xs text-[#172B24] focus:border-[#2F8052] focus:outline-none"
                                      />
                                    </div>

                                    {reviewForm.status === 'approved' && selectedProject.badge_name && (
                                      <p className="text-[11px] font-semibold text-[#276B45] inline-flex items-center gap-1.5">
                                        <Award className="w-3.5 h-3.5" />
                                        Approving will auto-award the {selectedProject.badge_name} badge.
                                      </p>
                                    )}

                                    <div className="flex justify-end gap-2">
                                      <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => setEvaluatingSubId(null)}
                                      >
                                        Cancel
                                      </Button>
                                      <Button type="submit" variant="primary" size="sm" isLoading={submittingReview}>
                                        Save Evaluation
                                      </Button>
                                    </div>
                                  </form>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Confirmation Dialog for Archive / Permanent Delete / Milestone Delete */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-white/30 backdrop-blur-md animate-in fade-in duration-150"
          onClick={() => setConfirmAction(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/80 bg-white/90 backdrop-blur-xl p-6 shadow-[0_24px_64px_rgba(15,23,42,0.16)] ring-1 ring-slate-900/5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div
                className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
                  confirmAction.type === 'archive_project'
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-rose-50 text-rose-700'
                }`}
              >
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-[#172B24]">
                  {confirmAction.type === 'archive_project'
                    ? 'Archive Capstone Project?'
                    : confirmAction.type === 'delete_project'
                      ? 'Permanently Delete Project?'
                      : 'Delete Milestone?'}
                </h3>
                <p className="mt-1 text-xs leading-5 text-[#52635A]">
                  {confirmAction.type === 'archive_project'
                    ? `"${confirmAction.item.title}" will be unpublished and moved to Archived. All milestones and student submissions are preserved and can be restored anytime.`
                    : confirmAction.type === 'delete_project'
                      ? `Permanently delete "${confirmAction.item.title}" and its milestones? This project has 0 student submissions and this action cannot be undone.`
                      : `Remove Milestone #${confirmAction.item.milestone_number} ("${confirmAction.item.title}")?`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => setConfirmAction(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant={confirmAction.type === 'archive_project' ? 'primary' : 'danger'}
                size="sm"
                isLoading={actionBusy}
                onClick={() => {
                  if (confirmAction.type === 'archive_project') {
                    handleArchiveProject(confirmAction.item);
                  } else if (confirmAction.type === 'delete_project') {
                    handlePermanentDeleteProject(confirmAction.item);
                  } else {
                    handleDeleteMilestone(confirmAction.item);
                  }
                }}
              >
                {confirmAction.type === 'archive_project'
                  ? 'Archive Project'
                  : confirmAction.type === 'delete_project'
                    ? 'Delete Permanently'
                    : 'Delete Milestone'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProjectsOverviewPage;
