import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import {
  curriculumAPI,
  domainsAPI,
  badgesAPI,
  tasksAPI,
  sessionsAPI,
} from '../../services/api';
import { TopBar } from '../../components/layout/TopBar';
import { Button } from '../../components/common/Button';
import { LoadingSpinner } from '../../components/common/StatCard';
import {
  Layers,
  Sparkles,
  Plus,
  PlusCircle,
  Edit2,
  Trash2,
  Eye,
  EyeOff,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  BookOpen,
  Video,
  CheckSquare,
  Award,
  Clock,
  Calendar,
  ExternalLink,
  Download,
  FileText,
  UploadCloud,
  AlertTriangle,
  Globe,
  Cloud,
  Terminal,
  ArrowRight,
  FolderPlus,
  Link as LinkIcon,
  Tag,
  Users,
  Lock,
  Unlock,
} from 'lucide-react';
import toast from 'react-hot-toast';

export const LearningJourneyPage = () => {
  const navigate = useNavigate();
  const { user, isAdmin, isSuperAdmin } = useAuth();
  const { currentDomain, selectDomain, domains, allDomains } = useDomain();
  const [selectedCapstone, setSelectedCapstone] = useState(null);

  const domainList = isAdmin ? (allDomains.length > 0 ? allDomains : domains) : domains;
  const activeDomain = currentDomain || domainList[0] || null;

  // State
  const [loading, setLoading] = useState(true);
  const [phases, setPhases] = useState([]);
  const [badges, setBadges] = useState([]);
  const [selectedPhase, setSelectedPhase] = useState(null);
  const [activeWeekTab, setActiveWeekTab] = useState(null);

  // Modals
  const [phaseModalOpen, setPhaseModalOpen] = useState(false);
  const [editingPhase, setEditingPhase] = useState(null);
  const [phaseForm, setPhaseForm] = useState({
    title: '',
    description: '',
    learning_objectives: '',
    duration_weeks: 1,
    prerequisites: '',
    associated_badge_id: '',
    is_published: true,
  });

  const [weekModalOpen, setWeekModalOpen] = useState(false);
  const [editingWeek, setEditingWeek] = useState(null);
  const [weekForm, setWeekForm] = useState({
    title: '',
    description: '',
    learning_objectives: '',
    expected_outcomes: '',
    completion_criteria: '',
    is_published: true,
  });

  const [resourceModalOpen, setResourceModalOpen] = useState(false);
  const [resourceTab, setResourceTab] = useState('link'); // 'link' | 'file'
  const [resourceForm, setResourceForm] = useState({
    title: '',
    description: '',
    resource_type: 'document',
    external_url: '',
    is_mandatory: true,
    is_published: true,
    session_id: '',
  });
  const [uploadFile, setUploadFile] = useState(null);

  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [projectForm, setProjectForm] = useState({
    title: '',
    problem_statement: '',
    learning_objectives: '',
    difficulty: 'intermediate',
    required_technologies: '',
    instructions: '',
    repo_url_required: true,
    deploy_url_required: true,
    associated_badge_id: '',
    deadline: '',
    is_published: true,
  });

  // Fetch curriculum hierarchy
  const fetchCurriculum = async () => {
    if (!activeDomain) return;
    try {
      setLoading(true);
      const [phasesRes, badgesRes] = await Promise.all([
        curriculumAPI.listPhases({ domain_id: activeDomain.id, include_unpublished: true }),
        badgesAPI.list({ domain_id: activeDomain.id }).catch(() => ({ data: [] })),
      ]);

      const phaseData = phasesRes.data || [];
      setPhases(phaseData);
      setBadges(badgesRes.data?.items || badgesRes.data || []);

      if (phaseData.length > 0) {
        // Keep selected phase if valid, else pick first
        setSelectedPhase((prev) => {
          const match = phaseData.find((p) => p.id === prev?.id);
          return match || phaseData[0];
        });
      } else {
        setSelectedPhase(null);
      }
    } catch (err) {
      toast.error('Failed to load learning journey curriculum.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCurriculum();
  }, [activeDomain?.id]);

  // Weeks for current phase
  const [weeksData, setWeeksData] = useState([]);
  const [resourcesData, setResourcesData] = useState([]);
  const [projectsData, setProjectsData] = useState([]);
  const [sessionsData, setSessionsData] = useState([]);
  const [tasksData, setTasksData] = useState([]);

  const fetchPhaseDetails = async (phase) => {
    if (!phase || !activeDomain) return;
    try {
      const [wRes, rRes, pRes, sRes, tRes] = await Promise.all([
        curriculumAPI.listWeeks({ domain_id: activeDomain.id, phase_number: phase.phase_number }),
        curriculumAPI.listResources({ domain_id: activeDomain.id, phase_number: phase.phase_number }),
        curriculumAPI.listProjects({ domain_id: activeDomain.id, phase_number: phase.phase_number }),
        sessionsAPI.list({ domain_id: activeDomain.id }).catch(() => ({ data: [] })),
        tasksAPI.list({ domain_id: activeDomain.id }).catch(() => ({ data: [] })),
      ]);

      const wList = wRes.data || [];
      setWeeksData(wList);
      setResourcesData(rRes.data || []);
      setProjectsData(pRes.data || []);

      // Filter sessions for this phase
      const allSessions = sRes.data?.items || sRes.data || [];
      setSessionsData(allSessions.filter((s) => s.phase_number === phase.phase_number));

      // Filter tasks for this phase
      const allTasks = tRes.data?.items || tRes.data || [];
      setTasksData(allTasks.filter((t) => t.phase_number === phase.phase_number));

      if (wList.length > 0) {
        setActiveWeekTab((prev) => (wList.some((w) => w.week_number === prev) ? prev : wList[0].week_number));
      } else {
        setActiveWeekTab(null);
      }
    } catch {
      toast.error('Failed to load details for this phase.');
    }
  };

  useEffect(() => {
    if (selectedPhase) {
      fetchPhaseDetails(selectedPhase);
    }
  }, [selectedPhase?.id, activeDomain?.id]);

  // Phase Actions
  const handleOpenCreatePhase = () => {
    setEditingPhase(null);
    setPhaseForm({
      title: '',
      description: '',
      learning_objectives: '',
      duration_weeks: 1,
      prerequisites: '',
      associated_badge_id: '',
      is_published: true,
    });
    setPhaseModalOpen(true);
  };

  const handleOpenEditPhase = (p) => {
    setEditingPhase(p);
    setPhaseForm({
      title: p.title,
      description: p.description || '',
      learning_objectives: p.learning_objectives || '',
      duration_weeks: p.duration_weeks || 1,
      prerequisites: p.prerequisites || '',
      associated_badge_id: p.associated_badge_id ? String(p.associated_badge_id) : '',
      is_published: p.is_published,
    });
    setPhaseModalOpen(true);
  };

  const handleSavePhase = async (e) => {
    e.preventDefault();
    if (!phaseForm.title.trim()) {
      toast.error('Phase title is required.');
      return;
    }
    try {
      const payload = {
        domain_id: activeDomain.id,
        title: phaseForm.title.trim(),
        description: phaseForm.description,
        learning_objectives: phaseForm.learning_objectives,
        duration_weeks: parseInt(phaseForm.duration_weeks) || 1,
        prerequisites: phaseForm.prerequisites,
        associated_badge_id: phaseForm.associated_badge_id ? parseInt(phaseForm.associated_badge_id) : null,
        is_published: phaseForm.is_published,
      };

      if (editingPhase) {
        await curriculumAPI.updatePhase(editingPhase.id, payload);
        toast.success(`Phase ${editingPhase.phase_number} updated successfully.`);
      } else {
        await curriculumAPI.createPhase(payload);
        toast.success('New learning phase created.');
      }
      setPhaseModalOpen(false);
      fetchCurriculum();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save phase.');
    }
  };

  const handleTogglePublishPhase = async (phase) => {
    try {
      await curriculumAPI.updatePhase(phase.id, { is_published: !phase.is_published });
      toast.success(`Phase ${phase.phase_number} marked as ${!phase.is_published ? 'Published' : 'Draft'}.`);
      fetchCurriculum();
    } catch {
      toast.error('Failed to change phase publication status.');
    }
  };

  const handleArchivePhase = async (phase) => {
    if (!window.confirm(`Are you sure you want to archive Phase ${phase.phase_number}: "${phase.title}"?`)) return;
    try {
      await curriculumAPI.deletePhase(phase.id);
      toast.success(`Phase ${phase.phase_number} archived.`);
      fetchCurriculum();
    } catch {
      toast.error('Failed to archive phase.');
    }
  };

  // Week Actions
  const handleOpenCreateWeek = () => {
    setEditingWeek(null);
    setWeekForm({
      title: '',
      description: '',
      learning_objectives: '',
      expected_outcomes: '',
      completion_criteria: '',
      is_published: true,
    });
    setWeekModalOpen(true);
  };

  const handleOpenEditWeek = (w) => {
    setEditingWeek(w);
    setWeekForm({
      title: w.title,
      description: w.description || '',
      learning_objectives: w.learning_objectives || '',
      expected_outcomes: w.expected_outcomes || '',
      completion_criteria: Array.isArray(w.completion_criteria) ? w.completion_criteria.join('\n') : '',
      is_published: w.is_published,
    });
    setWeekModalOpen(true);
  };

  const handleSaveWeek = async (e) => {
    e.preventDefault();
    if (!weekForm.title.trim()) {
      toast.error('Week title is required.');
      return;
    }
    try {
      const criteriaList = weekForm.completion_criteria
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        domain_id: activeDomain.id,
        phase_number: selectedPhase.phase_number,
        title: weekForm.title.trim(),
        description: weekForm.description,
        learning_objectives: weekForm.learning_objectives,
        expected_outcomes: weekForm.expected_outcomes,
        completion_criteria: criteriaList,
        is_published: weekForm.is_published,
      };

      if (editingWeek) {
        await curriculumAPI.updateWeek(editingWeek.id, payload);
        toast.success(`Week ${editingWeek.week_number} updated.`);
      } else {
        await curriculumAPI.createWeek(payload);
        toast.success('New week added to phase.');
      }
      setWeekModalOpen(false);
      fetchPhaseDetails(selectedPhase);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save week.');
    }
  };

  const handleTogglePublishWeek = async (week) => {
    try {
      await curriculumAPI.updateWeek(week.id, { is_published: !week.is_published });
      toast.success(`Week ${week.week_number} marked as ${!week.is_published ? 'Published' : 'Draft'}.`);
      fetchPhaseDetails(selectedPhase);
    } catch {
      toast.error('Failed to change week status.');
    }
  };

  // Resource Actions
  const handleOpenCreateResource = () => {
    setResourceTab('link');
    setResourceForm({
      title: '',
      description: '',
      resource_type: 'document',
      external_url: '',
      is_mandatory: true,
      is_published: true,
      session_id: '',
    });
    setUploadFile(null);
    setResourceModalOpen(true);
  };

  const handleSaveResource = async (e) => {
    e.preventDefault();
    if (!resourceForm.title.trim()) {
      toast.error('Resource title is required.');
      return;
    }

    try {
      if (resourceTab === 'link') {
        if (!resourceForm.external_url.trim()) {
          toast.error('External URL is required for link resources.');
          return;
        }
        await curriculumAPI.createLinkResource({
          domain_id: activeDomain.id,
          phase_number: selectedPhase.phase_number,
          week_number: activeWeekTab,
          session_id: resourceForm.session_id ? parseInt(resourceForm.session_id) : null,
          title: resourceForm.title.trim(),
          description: resourceForm.description,
          external_url: resourceForm.external_url.trim(),
          is_mandatory: resourceForm.is_mandatory,
          is_published: resourceForm.is_published,
        });
        toast.success('Resource link added.');
      } else {
        if (!uploadFile) {
          toast.error('Please select a file to upload.');
          return;
        }
        const formData = new FormData();
        formData.append('domain_id', activeDomain.id);
        formData.append('phase_number', selectedPhase.phase_number);
        if (activeWeekTab) formData.append('week_number', activeWeekTab);
        if (resourceForm.session_id) formData.append('session_id', resourceForm.session_id);
        formData.append('title', resourceForm.title.trim());
        if (resourceForm.description) formData.append('description', resourceForm.description);
        formData.append('resource_type', resourceForm.resource_type);
        formData.append('is_mandatory', resourceForm.is_mandatory);
        formData.append('is_published', resourceForm.is_published);
        formData.append('file', uploadFile);

        await curriculumAPI.uploadResource(formData);
        toast.success('Document uploaded successfully.');
      }

      setResourceModalOpen(false);
      fetchPhaseDetails(selectedPhase);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to add resource.');
    }
  };

  const handleDeleteResource = async (resId) => {
    if (!window.confirm('Are you sure you want to remove this resource?')) return;
    try {
      await curriculumAPI.deleteResource(resId);
      toast.success('Resource removed.');
      fetchPhaseDetails(selectedPhase);
    } catch {
      toast.error('Failed to remove resource.');
    }
  };

  // Project Actions
  const handleOpenCreateProject = () => {
    setProjectForm({
      title: '',
      problem_statement: '',
      learning_objectives: '',
      difficulty: 'intermediate',
      required_technologies: '',
      instructions: '',
      repo_url_required: true,
      deploy_url_required: true,
      associated_badge_id: '',
      deadline: '',
      is_published: true,
    });
    setProjectModalOpen(true);
  };

  const handleSaveProject = async (e) => {
    e.preventDefault();
    if (!projectForm.title.trim()) {
      toast.error('Project title is required.');
      return;
    }

    try {
      const techList = projectForm.required_technologies
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const payload = {
        domain_id: activeDomain.id,
        phase_number: selectedPhase.phase_number,
        week_number: activeWeekTab,
        title: projectForm.title.trim(),
        problem_statement: projectForm.problem_statement,
        learning_objectives: projectForm.learning_objectives,
        difficulty: projectForm.difficulty,
        required_technologies: techList,
        instructions: projectForm.instructions,
        repo_url_required: projectForm.repo_url_required,
        deploy_url_required: projectForm.deploy_url_required,
        associated_badge_id: projectForm.associated_badge_id ? parseInt(projectForm.associated_badge_id) : null,
        deadline: projectForm.deadline ? new Date(projectForm.deadline).toISOString() : null,
        is_published: projectForm.is_published,
      };

      await curriculumAPI.createProject(payload);
      toast.success('Project added to learning journey.');
      setProjectModalOpen(false);
      fetchPhaseDetails(selectedPhase);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to create project.');
    }
  };

  const handleDeleteProject = async (projId) => {
    if (!window.confirm('Are you sure you want to archive this project?')) return;
    try {
      await curriculumAPI.deleteProject(projId);
      toast.success('Project archived.');
      fetchPhaseDetails(selectedPhase);
    } catch {
      toast.error('Failed to delete project.');
    }
  };

  // Icon helper
  const getDomainIcon = (code) => {
    switch (code) {
      case 'web':
        return <Globe className="w-4 h-4 text-blue-600" />;
      case 'cloud':
        return <Cloud className="w-4 h-4 text-amber-600" />;
      case 'devops':
        return <Terminal className="w-4 h-4 text-emerald-600" />;
      default:
        return <Layers className="w-4 h-4 text-[#2F8052]" />;
    }
  };

  // Filtered lists for the active week
  const currentWeekSessions = sessionsData.filter((s) => s.week_number === activeWeekTab);
  const currentWeekTasks = tasksData.filter((t) => t.week_number === activeWeekTab);
  const currentWeekResources = resourcesData.filter((r) => r.week_number === activeWeekTab || !r.week_number);
  const currentPhaseProjects = projectsData.filter((p) => p.phase_number === selectedPhase?.phase_number);

  return (
    <div className="flex-1 flex flex-col bg-[#F7FAF8] min-h-screen">
      <TopBar
        title="Dynamic Learning Journey & Curriculum"
        subtitle="Design domain-specific roadmaps, phases, weeks, sessions, practical tasks, and capstones"
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl">
        {/* Domain Workspace Selector Bar */}
        <div className="p-4 rounded-2xl border border-[#E5EBE7] bg-white shadow-xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-[#E2F2E8] border border-[#E5EBE7] shrink-0">
                {activeDomain ? getDomainIcon(activeDomain.code) : <Layers className="w-5 h-5 text-[#2F8052]" />}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-[#172B24]">
                    {activeDomain?.name || 'Domain Learning Journey'}
                  </h2>
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/30">
                    Admin Controlled
                  </span>
                </div>
                <p className="text-xs text-[#475569] mt-0.5">
                  Full control over phases, weeks, sessions, tasks, resources, and milestones. No hardcoded limits.
                </p>
              </div>
            </div>

            {/* Switch Domain */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#475569]">Workspace:</span>
              <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7]">
                {domainList.map((d) => {
                  const isSelected = activeDomain?.id === d.id;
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
                      {getDomainIcon(d.code)}
                      <span>{d.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Phase Navigation Ribbon */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {phases.map((p) => {
              const isSelected = selectedPhase?.id === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => setSelectedPhase(p)}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition-all shrink-0 ${
                    isSelected
                      ? 'bg-[#2F8052] text-white border-[#2F8052] shadow-xs'
                      : 'bg-white text-[#172B24] border-[#E5EBE7] hover:bg-[#E2F2E8]'
                  }`}
                >
                  <Sparkles className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-[#2F8052]'}`} />
                  <span>
                    Phase {p.phase_number}: {p.title}
                  </span>
                  {!p.is_published && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] uppercase font-bold ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      Draft
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <Button
            variant="primary"
            size="sm"
            icon={PlusCircle}
            onClick={handleOpenCreatePhase}
            className="shrink-0"
          >
            Add New Phase
          </Button>
        </div>

        {/* Selected Phase Overview Card */}
        {selectedPhase ? (
          <div className="bg-white border border-[#E5EBE7] rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-4 border-b border-[#E5EBE7]">
              <div>
                <div className="flex items-center gap-2.5">
                  <h3 className="text-lg font-bold text-[#172B24]">
                    Phase {selectedPhase.phase_number}: {selectedPhase.title}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${
                      selectedPhase.is_published
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {selectedPhase.is_published ? 'Published to Students' : 'Draft (Unpublished)'}
                  </span>
                  {selectedPhase.badge_name && (
                    <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-800 border border-purple-200">
                      <Award className="w-3 h-3 text-purple-600" />
                      Awards: {selectedPhase.badge_name}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#475569] mt-1 max-w-3xl">
                  {selectedPhase.description || 'No phase description provided.'}
                </p>
                {selectedPhase.learning_objectives && (
                  <div className="mt-2.5 text-xs text-[#172B24]">
                    <strong className="text-[#2F8052]">Learning Objectives:</strong>{' '}
                    <span className="text-[#475569]">{selectedPhase.learning_objectives}</span>
                  </div>
                )}
              </div>

              {/* Phase Action Toolbar */}
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={selectedPhase.is_published ? EyeOff : Eye}
                  onClick={() => handleTogglePublishPhase(selectedPhase)}
                >
                  {selectedPhase.is_published ? 'Unpublish' : 'Publish'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={Edit2}
                  onClick={() => handleOpenEditPhase(selectedPhase)}
                >
                  Edit Phase
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={Trash2}
                  onClick={() => handleArchivePhase(selectedPhase)}
                  className="text-rose-600 hover:bg-rose-50"
                >
                  Archive
                </Button>
              </div>
            </div>

            {/* Weeks Navigation Tabs within Phase */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <span className="text-xs font-bold text-[#475569] pr-1">Weeks:</span>
                {weeksData.map((w) => {
                  const isWeekActive = activeWeekTab === w.week_number;
                  return (
                    <button
                      key={w.id}
                      onClick={() => setActiveWeekTab(w.week_number)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all border ${
                        isWeekActive
                          ? 'bg-[#E2F2E8] text-[#172B24] border-[#2F8052] font-bold shadow-xs'
                          : 'bg-[#F7FAF8] text-[#64756B] border-[#E5EBE7] hover:bg-white hover:text-[#172B24]'
                      }`}
                    >
                      <Calendar className="w-3 h-3 text-[#2F8052]" />
                      <span>Week {w.week_number}</span>
                      {!w.is_published && (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" title="Draft week" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={FolderPlus}
                  onClick={handleOpenCreateWeek}
                >
                  + Add Week
                </Button>
              </div>
            </div>

            {/* Current Week Content Grid */}
            {activeWeekTab !== null ? (
              <div className="space-y-6 pt-3">
                {/* Week Header Banner */}
                {(() => {
                  const currentWeekObj = weeksData.find((w) => w.week_number === activeWeekTab);
                  if (!currentWeekObj) return null;
                  return (
                    <div className="p-3.5 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] flex items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#2F8052] uppercase tracking-wider">
                            Week {currentWeekObj.week_number}
                          </span>
                          <span className="text-xs font-bold text-[#172B24]">· {currentWeekObj.title}</span>
                          {!currentWeekObj.is_published && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                              Draft
                            </span>
                          )}
                        </div>
                        {currentWeekObj.learning_objectives && (
                          <p className="text-xs text-[#475569] mt-0.5">
                            {currentWeekObj.learning_objectives}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleTogglePublishWeek(currentWeekObj)}
                          className="text-xs py-1"
                        >
                          {currentWeekObj.is_published ? 'Unpublish' : 'Publish'}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={Edit2}
                          onClick={() => handleOpenEditWeek(currentWeekObj)}
                          className="text-xs py-1"
                        >
                          Edit
                        </Button>
                      </div>
                    </div>
                  );
                })()}

                {/* 3 Columns: Sessions, Resources, Tasks */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  {/* Column 1: Scheduled Learning Sessions */}
                  <div className="bg-[#F7FAF8] rounded-xl border border-[#E5EBE7] p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E5EBE7] pb-2">
                      <div className="flex items-center gap-2">
                        <Video className="w-4 h-4 text-[#2F8052]" />
                        <h4 className="text-xs font-bold text-[#172B24] uppercase tracking-wider">
                          Sessions ({currentWeekSessions.length})
                        </h4>
                      </div>
                      <a
                        href="/sessions"
                        className="text-[11px] font-bold text-[#2F8052] hover:underline"
                      >
                        Manage Sessions →
                      </a>
                    </div>

                    {currentWeekSessions.length === 0 ? (
                      <p className="text-xs text-[#64756B] italic py-3 text-center">
                        No sessions scheduled for Week {activeWeekTab} yet.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {currentWeekSessions.map((sess) => (
                          <div
                            key={sess.id}
                            className="p-3 rounded-lg bg-white border border-[#E5EBE7] shadow-2xs space-y-1.5"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-[#172B24]">
                                Session {sess.session_number}: {sess.title}
                              </span>
                              <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                {sess.status || 'Scheduled'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-[#64756B]">
                              <Clock className="w-3 h-3 text-[#2F8052]" />
                              <span>
                                {sess.start_time || 'TBD'} - {sess.end_time || 'TBD'}
                              </span>
                            </div>
                            {sess.instructor_name && (
                              <div className="text-[11px] text-[#475569]">
                                Instructor: <strong>{sess.instructor_name}</strong>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Column 2: Documents & Learning Resources */}
                  <div className="bg-[#F7FAF8] rounded-xl border border-[#E5EBE7] p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E5EBE7] pb-2">
                      <div className="flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-[#2F8052]" />
                        <h4 className="text-xs font-bold text-[#172B24] uppercase tracking-wider">
                          Resources ({currentWeekResources.length})
                        </h4>
                      </div>
                      <button
                        onClick={handleOpenCreateResource}
                        className="text-[11px] font-bold text-[#2F8052] hover:underline"
                      >
                        + Add Resource
                      </button>
                    </div>

                    {currentWeekResources.length === 0 ? (
                      <p className="text-xs text-[#64756B] italic py-3 text-center">
                        No resources attached to Week {activeWeekTab} yet.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {currentWeekResources.map((res) => (
                          <div
                            key={res.id}
                            className="p-3 rounded-lg bg-white border border-[#E5EBE7] shadow-2xs space-y-1.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <span className="text-xs font-bold text-[#172B24] truncate block">
                                  {res.title}
                                </span>
                                <span className="text-[10px] text-[#64756B]">
                                  {res.resource_type.toUpperCase()} · {res.file_name || 'External Link'}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {res.has_file && (
                                  <a
                                    href={curriculumAPI.getResourceDownloadUrl(res.id)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="p-1 text-[#2F8052] hover:bg-[#E2F2E8] rounded"
                                    title="Download File"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                {res.external_url && (
                                  <a
                                    href={res.external_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="p-1 text-[#2F8052] hover:bg-[#E2F2E8] rounded"
                                    title="Open Link"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                <button
                                  onClick={() => handleDeleteResource(res.id)}
                                  className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                                  title="Remove"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Column 3: Practical Tasks & Assignments */}
                  <div className="bg-[#F7FAF8] rounded-xl border border-[#E5EBE7] p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E5EBE7] pb-2">
                      <div className="flex items-center gap-2">
                        <CheckSquare className="w-4 h-4 text-[#2F8052]" />
                        <h4 className="text-xs font-bold text-[#172B24] uppercase tracking-wider">
                          Tasks ({currentWeekTasks.length})
                        </h4>
                      </div>
                      <a
                        href="/tasks?openCreate=true"
                        className="text-[11px] font-bold text-[#2F8052] hover:underline"
                      >
                        + Create Task
                      </a>
                    </div>

                    {currentWeekTasks.length === 0 ? (
                      <p className="text-xs text-[#64756B] italic py-3 text-center">
                        No tasks assigned for Week {activeWeekTab} yet.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {currentWeekTasks.map((t) => (
                          <div
                            key={t.id}
                            className="p-3 rounded-lg bg-white border border-[#E5EBE7] shadow-2xs space-y-1.5"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-[#172B24]">{t.title}</span>
                              <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 uppercase">
                                {t.priority}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-[#64756B]">
                              <span>Format: {t.submission_format || 'GitHub / Link'}</span>
                              {t.deadline && <span>Due: {new Date(t.deadline).toLocaleDateString()}</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Capstone Projects & Milestones Section — Side-by-Side Detail Panel + Direct Projects Workspace Link */}
                <div className="mt-6 pt-4 border-t border-[#E5EBE7] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-bold text-[#172B24] flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-[#2F8052]" />
                        Phase Capstone Projects ({currentPhaseProjects.length})
                      </h4>
                      <p className="text-xs text-[#64756B]">
                        Projects linked to Phase {selectedPhase.phase_number}. Click a project to inspect beside it, or manage in Projects.
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={ArrowRight}
                      onClick={() => navigate('/projects')}
                    >
                      Open Projects Workspace
                    </Button>
                  </div>

                  {currentPhaseProjects.length === 0 ? (
                    <div className="p-6 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] text-center space-y-2">
                      <p className="text-xs text-[#64756B]">
                        No capstone projects linked to Phase {selectedPhase.phase_number} yet.
                      </p>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => navigate('/projects')}
                      >
                        Go to Projects
                      </Button>
                    </div>
                  ) : (
                    <div
                      className={`grid grid-cols-1 gap-4 ${
                        selectedCapstone && currentPhaseProjects.some((p) => p.id === selectedCapstone.id)
                          ? 'lg:grid-cols-[1fr_1.1fr]'
                          : 'md:grid-cols-2'
                      }`}
                    >
                      <div className="space-y-3">
                        {currentPhaseProjects.map((proj) => {
                          const isActive = selectedCapstone?.id === proj.id;
                          return (
                            <div
                              key={proj.id}
                              onClick={() => setSelectedCapstone(isActive ? null : proj)}
                              className={`p-4 rounded-xl border transition-all cursor-pointer space-y-3 ${
                                isActive
                                  ? 'bg-[#E2F2E8]/40 border-[#2F8052] shadow-xs'
                                  : 'bg-white border-[#E5EBE7] hover:border-[#BFD9C8]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <h5 className="text-sm font-bold text-[#172B24]">{proj.title}</h5>
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 uppercase">
                                      {proj.difficulty}
                                    </span>
                                  </div>
                                  <p className="text-xs text-[#475569] mt-1 line-clamp-2">
                                    {proj.problem_statement || proj.learning_objectives || 'No details provided.'}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteProject(proj.id);
                                    if (isActive) setSelectedCapstone(null);
                                  }}
                                  className="text-rose-500 hover:text-rose-700 p-1 shrink-0"
                                  title="Archive Project"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>

                              {proj.required_technologies?.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {proj.required_technologies.map((t, idx) => (
                                    <span
                                      key={idx}
                                      className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#E2F2E8] text-[#2F8052]"
                                    >
                                      {t}
                                    </span>
                                  ))}
                                </div>
                              )}

                              <div className="flex items-center justify-between text-xs text-[#64756B] pt-2 border-t border-[#E5EBE7]">
                                <span>
                                  Submissions: <strong>{proj.submissions_count}</strong>
                                </span>
                                {proj.badge_name && (
                                  <span className="flex items-center gap-1 text-purple-700 font-semibold">
                                    <Award className="w-3.5 h-3.5" />
                                    {proj.badge_name}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Side-by-Side Detail Panel (opens right beside the project list, not in a popup) */}
                      {selectedCapstone &&
                        currentPhaseProjects.some((p) => p.id === selectedCapstone.id) && (
                          <div className="rounded-xl border border-[#C6E2D1] bg-white p-5 space-y-4 self-start">
                            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#EDF1EE]">
                              <div>
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#2F8052]">
                                  Selected Capstone Project
                                </span>
                                <h5 className="mt-0.5 text-base font-extrabold text-[#172B24]">
                                  {selectedCapstone.title}
                                </h5>
                              </div>
                              <button
                                type="button"
                                onClick={() => setSelectedCapstone(null)}
                                className="text-xs font-bold text-[#64756B] hover:text-[#172B24]"
                              >
                                Close
                              </button>
                            </div>

                            {selectedCapstone.problem_statement && (
                              <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64756B]">
                                  Problem Statement
                                </span>
                                <p className="mt-1 text-xs leading-5 text-[#172B24]">
                                  {selectedCapstone.problem_statement}
                                </p>
                              </div>
                            )}

                            {selectedCapstone.learning_objectives && (
                              <div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64756B]">
                                  Learning Objectives
                                </span>
                                <p className="mt-1 text-xs leading-5 text-[#475569] whitespace-pre-line">
                                  {selectedCapstone.learning_objectives}
                                </p>
                              </div>
                            )}

                            <div className="rounded-xl bg-[#F7FAF8] border border-[#EDF1EE] p-3 text-xs space-y-1.5">
                              <div className="flex justify-between">
                                <span className="text-[#64756B]">Difficulty</span>
                                <span className="font-bold text-[#172B24] capitalize">
                                  {selectedCapstone.difficulty}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-[#64756B]">Milestones</span>
                                <span className="font-bold text-[#172B24]">
                                  {selectedCapstone.milestones?.length || 0}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-[#64756B]">Submissions</span>
                                <span className="font-bold text-[#172B24]">
                                  {selectedCapstone.submissions_count || 0}
                                </span>
                              </div>
                            </div>

                            <div className="pt-2 flex justify-end">
                              <Button
                                variant="primary"
                                size="sm"
                                icon={ArrowRight}
                                onClick={() => navigate('/projects')}
                              >
                                Manage in Projects
                              </Button>
                            </div>
                          </div>
                        )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-8 text-center bg-[#F7FAF8] rounded-xl border border-[#E5EBE7]">
                <Calendar className="w-8 h-8 text-[#2F8052] mx-auto mb-2 opacity-60" />
                <h4 className="text-sm font-bold text-[#172B24]">No Weeks Defined for this Phase</h4>
                <p className="text-xs text-[#64756B] mt-1 mb-4">
                  Add Week 1 or subsequent weeks to organize sessions, resources, and tasks.
                </p>
                <Button variant="primary" size="sm" icon={FolderPlus} onClick={handleOpenCreateWeek}>
                  Add Week 1
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="p-12 text-center bg-white rounded-2xl border border-[#E5EBE7]">
            <Sparkles className="w-10 h-10 text-[#2F8052] mx-auto mb-3 opacity-60" />
            <h3 className="text-base font-bold text-[#172B24]">No Curriculum Phases Found</h3>
            <p className="text-xs text-[#64756B] mt-1 mb-4">
              Get started by creating Phase 1 for {activeDomain?.name || 'this domain'}.
            </p>
            <Button variant="primary" size="sm" icon={PlusCircle} onClick={handleOpenCreatePhase}>
              Create Phase 1
            </Button>
          </div>
        )}
      </div>

      {/* ----------------- MODALS ----------------- */}

      {/* 1. Phase Modal */}
      {phaseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-[#E5EBE7] max-w-lg w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-[#172B24]">
              {editingPhase ? `Edit Phase ${editingPhase.phase_number}` : 'Create New Learning Phase'}
            </h3>

            <form onSubmit={handleSavePhase} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">Phase Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Advanced Cloud Architecture & Security"
                  value={phaseForm.title}
                  onChange={(e) => setPhaseForm({ ...phaseForm, title: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">Description</label>
                <textarea
                  rows={2}
                  placeholder="Overview of this learning phase..."
                  value={phaseForm.description}
                  onChange={(e) => setPhaseForm({ ...phaseForm, description: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">Learning Objectives</label>
                <textarea
                  rows={2}
                  placeholder="Key concepts, architecture patterns, hands-on goals..."
                  value={phaseForm.learning_objectives}
                  onChange={(e) => setPhaseForm({ ...phaseForm, learning_objectives: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-[#172B24] block mb-1">Estimated Duration (Weeks)</label>
                  <input
                    type="number"
                    min={1}
                    max={52}
                    value={phaseForm.duration_weeks}
                    onChange={(e) => setPhaseForm({ ...phaseForm, duration_weeks: e.target.value })}
                    className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-[#172B24] block mb-1">Associated Badge</label>
                  <select
                    value={phaseForm.associated_badge_id}
                    onChange={(e) => setPhaseForm({ ...phaseForm, associated_badge_id: e.target.value })}
                    className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                  >
                    <option value="">None</option>
                    {badges.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">Prerequisites (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Completion of Phase 1 or basic Linux knowledge"
                  value={phaseForm.prerequisites}
                  onChange={(e) => setPhaseForm({ ...phaseForm, prerequisites: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="phasePublished"
                  checked={phaseForm.is_published}
                  onChange={(e) => setPhaseForm({ ...phaseForm, is_published: e.target.checked })}
                  className="rounded text-[#2F8052] focus:ring-[#2F8052]"
                />
                <label htmlFor="phasePublished" className="text-xs font-semibold text-[#172B24]">
                  Publish immediately (visible to students)
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5EBE7]">
                <Button variant="secondary" size="sm" onClick={() => setPhaseModalOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" size="sm" type="submit">
                  Save Phase
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Week Modal */}
      {weekModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-[#E5EBE7] max-w-lg w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-[#172B24]">
              {editingWeek ? `Edit Week ${editingWeek.week_number}` : 'Add Week to Phase'}
            </h3>

            <form onSubmit={handleSaveWeek} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">Week Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Container Orchestration with Docker & Kubernetes"
                  value={weekForm.title}
                  onChange={(e) => setWeekForm({ ...weekForm, title: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">Learning Objectives</label>
                <textarea
                  rows={2}
                  placeholder="Objectives for this specific week..."
                  value={weekForm.learning_objectives}
                  onChange={(e) => setWeekForm({ ...weekForm, learning_objectives: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">
                  Completion Criteria (One per line)
                </label>
                <textarea
                  rows={3}
                  placeholder="Pass Session 1 practical challenge&#10;Deploy container on AWS LocalStack&#10;Submit architecture diagram"
                  value={weekForm.completion_criteria}
                  onChange={(e) => setWeekForm({ ...weekForm, completion_criteria: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="weekPublished"
                  checked={weekForm.is_published}
                  onChange={(e) => setWeekForm({ ...weekForm, is_published: e.target.checked })}
                  className="rounded text-[#2F8052] focus:ring-[#2F8052]"
                />
                <label htmlFor="weekPublished" className="text-xs font-semibold text-[#172B24]">
                  Publish week to students
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5EBE7]">
                <Button variant="secondary" size="sm" onClick={() => setWeekModalOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" size="sm" type="submit">
                  Save Week
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. Resource Modal */}
      {resourceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-[#E5EBE7] max-w-lg w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-[#172B24]">Add Resource to Week {activeWeekTab}</h3>

            {/* Type selector */}
            <div className="flex items-center gap-2 p-1 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7]">
              <button
                type="button"
                onClick={() => setResourceTab('link')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  resourceTab === 'link' ? 'bg-[#2F8052] text-white' : 'text-[#64756B]'
                }`}
              >
                External Link / Repo
              </button>
              <button
                type="button"
                onClick={() => setResourceTab('file')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  resourceTab === 'file' ? 'bg-[#2F8052] text-white' : 'text-[#64756B]'
                }`}
              >
                Upload File (PDF/PPT/Code)
              </button>
            </div>

            <form onSubmit={handleSaveResource} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">Resource Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. AWS VPC Peering & Gateway Configuration Manual"
                  value={resourceForm.title}
                  onChange={(e) => setResourceForm({ ...resourceForm, title: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              {resourceTab === 'link' ? (
                <div>
                  <label className="text-xs font-bold text-[#172B24] block mb-1">External URL *</label>
                  <input
                    type="url"
                    required
                    placeholder="https://docs.aws.amazon.com/..."
                    value={resourceForm.external_url}
                    onChange={(e) => setResourceForm({ ...resourceForm, external_url: e.target.value })}
                    className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold text-[#172B24] block mb-1">Select File (Max 50MB) *</label>
                    <input
                      type="file"
                      required
                      onChange={(e) => setUploadFile(e.target.files[0])}
                      className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8]"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-[#172B24] block mb-1">Resource Classification</label>
                    <select
                      value={resourceForm.resource_type}
                      onChange={(e) => setResourceForm({ ...resourceForm, resource_type: e.target.value })}
                      className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                    >
                      <option value="document">Document / PDF</option>
                      <option value="slide">Presentation Slides</option>
                      <option value="code">Source Code / Archive</option>
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">Associate with Session (Optional)</label>
                <select
                  value={resourceForm.session_id}
                  onChange={(e) => setResourceForm({ ...resourceForm, session_id: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                >
                  <option value="">General Week Resource</option>
                  {currentWeekSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      Session {s.session_number}: {s.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5EBE7]">
                <Button variant="secondary" size="sm" onClick={() => setResourceModalOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" size="sm" type="submit">
                  Save Resource
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 4. Project Modal */}
      {projectModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-[#E5EBE7] max-w-lg w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-[#172B24]">Add Capstone Project to Phase</h3>

            <form onSubmit={handleSaveProject} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">Project Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Serverless Event-Driven E-Commerce Processing Engine"
                  value={projectForm.title}
                  onChange={(e) => setProjectForm({ ...projectForm, title: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">Problem Statement</label>
                <textarea
                  rows={2}
                  placeholder="Describe the real-world technical scenario and problem students must solve..."
                  value={projectForm.problem_statement}
                  onChange={(e) => setProjectForm({ ...projectForm, problem_statement: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-[#172B24] block mb-1">Difficulty</label>
                  <select
                    value={projectForm.difficulty}
                    onChange={(e) => setProjectForm({ ...projectForm, difficulty: e.target.value })}
                    className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                  >
                    <option value="beginner">Beginner</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="advanced">Advanced</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-[#172B24] block mb-1">Associated Badge</label>
                  <select
                    value={projectForm.associated_badge_id}
                    onChange={(e) => setProjectForm({ ...projectForm, associated_badge_id: e.target.value })}
                    className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                  >
                    <option value="">None</option>
                    {badges.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">
                  Required Technologies (Comma separated)
                </label>
                <input
                  type="text"
                  placeholder="e.g. AWS Lambda, DynamoDB, API Gateway, Terraform"
                  value={projectForm.required_technologies}
                  onChange={(e) => setProjectForm({ ...projectForm, required_technologies: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5EBE7]">
                <Button variant="secondary" size="sm" onClick={() => setProjectModalOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" size="sm" type="submit">
                  Save Project
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default LearningJourneyPage;

