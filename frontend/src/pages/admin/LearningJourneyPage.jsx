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
  studentsAPI,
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
  Star,
  Archive,
  RotateCcw,
} from 'lucide-react';
import ResourcePreviewModal from '../../components/admin/ResourcePreviewModal';
import {
  PhaseModal,
  WeekModal,
  ResourceModal,
  CapstoneProjectModal,
  StarAwardModal,
} from '../../components/admin/learning-journey/modals';
import {
  SessionsColumn,
  ResourcesColumn,
  TasksColumn,
  CapstoneProjectsSection,
} from '../../components/admin/learning-journey/sections';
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

  // Archive / Active View and Resource Preview States
  const [phaseViewFilter, setPhaseViewFilter] = useState('active'); // 'active' | 'archived'
  const [phaseActiveCount, setPhaseActiveCount] = useState(0);
  const [phaseArchivedCount, setPhaseArchivedCount] = useState(0);
  const [restoringPhaseId, setRestoringPhaseId] = useState(null);
  const [archivingPhaseId, setArchivingPhaseId] = useState(null);
  const [previewResource, setPreviewResource] = useState(null);

  // Modals Visibility & Context States
  const [phaseModalOpen, setPhaseModalOpen] = useState(false);
  const [editingPhase, setEditingPhase] = useState(null);

  const [weekModalOpen, setWeekModalOpen] = useState(false);
  const [editingWeek, setEditingWeek] = useState(null);

  const [starModalOpen, setStarModalOpen] = useState(false);
  const [starTarget, setStarTarget] = useState(null);
  const [domainStudents, setDomainStudents] = useState([]);
  const [starHistory, setStarHistory] = useState([]);
  const [starHistoryLoading, setStarHistoryLoading] = useState(false);
  const [savingStarAward, setSavingStarAward] = useState(false);

  const [resourceModalOpen, setResourceModalOpen] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);

  // Fetch curriculum hierarchy
  const fetchCurriculum = async (viewOverride) => {
    if (!activeDomain) return;
    try {
      setLoading(true);
      const currentView = viewOverride || phaseViewFilter;
      const [phasesRes, badgesRes] = await Promise.all([
        curriculumAPI.listPhases({
          domain_id: activeDomain.id,
          view: currentView,
          include_unpublished: true,
        }),
        badgesAPI.list({ domain_id: activeDomain.id }).catch(() => ({ data: [] })),
      ]);

      const resData = phasesRes.data;
      let phaseData = [];
      if (resData && Array.isArray(resData.items)) {
        phaseData = resData.items;
        setPhaseActiveCount(resData.active_count ?? 0);
        setPhaseArchivedCount(resData.archived_count ?? 0);
      } else if (Array.isArray(resData)) {
        phaseData = resData;
        setPhaseActiveCount(phaseData.filter((p) => !p.is_archived).length);
        setPhaseArchivedCount(phaseData.filter((p) => p.is_archived).length);
      }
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
  }, [activeDomain?.id, phaseViewFilter]);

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
        curriculumAPI.listWeeks({
          domain_id: activeDomain.id,
          phase_number: phase.phase_number,
          view: 'all',
        }),
        curriculumAPI.listResources({ domain_id: activeDomain.id, phase_number: phase.phase_number }),
        curriculumAPI.listProjects({ domain_id: activeDomain.id, phase_number: phase.phase_number }),
        sessionsAPI.list({ domain_id: activeDomain.id }).catch(() => ({ data: [] })),
        tasksAPI.list({ domain_id: activeDomain.id }).catch(() => ({ data: [] })),
      ]);

      const wList = Array.isArray(wRes.data) ? wRes.data : (wRes.data?.items || []);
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
    setPhaseModalOpen(true);
  };

  const handleOpenEditPhase = (p) => {
    setEditingPhase(p);
    setPhaseModalOpen(true);
  };

  const handleSavePhase = async (payload) => {
    try {
      const fullPayload = {
        domain_id: activeDomain.id,
        ...payload,
      };

      if (editingPhase) {
        await curriculumAPI.updatePhase(editingPhase.id, fullPayload);
        toast.success(`Phase ${editingPhase.phase_number} updated successfully.`);
      } else {
        await curriculumAPI.createPhase(fullPayload);
        toast.success('New learning phase created.');
      }
      setPhaseModalOpen(false);
      fetchCurriculum();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save phase.');
      throw err;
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
    if (
      !window.confirm(
        `Archive Phase ${phase.phase_number}: "${phase.title}"?\n\n` +
          `This will hide the phase from students and move it to the Archived view. ` +
          `All child weeks, tasks, sessions, and submissions are safely preserved and can be restored at any time.`
      )
    )
      return;
    try {
      setArchivingPhaseId(phase.id);
      await curriculumAPI.deletePhase(phase.id);
      toast.success(`Phase ${phase.phase_number} archived safely.`);
      fetchCurriculum();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to archive phase.');
    } finally {
      setArchivingPhaseId(null);
    }
  };

  const handleRestorePhase = async (phase, publish = false) => {
    if (publish && (!phase.title?.trim() || !phase.duration_weeks)) {
      toast.error('Phase title and duration are required before publishing.');
      return;
    }
    try {
      setRestoringPhaseId(phase.id);
      await curriculumAPI.restorePhase(phase.id, { publish });
      toast.success(`Phase ${phase.phase_number} restored as ${publish ? 'Published' : 'Draft'}.`);
      fetchCurriculum();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to restore phase.');
    } finally {
      setRestoringPhaseId(null);
    }
  };

  // Week Actions
  const handleOpenCreateWeek = () => {
    setEditingWeek(null);
    setWeekModalOpen(true);
  };

  const handleOpenEditWeek = (w) => {
    setEditingWeek(w);
    setWeekModalOpen(true);
  };

  const handleSaveWeek = async (payload) => {
    try {
      const fullPayload = {
        domain_id: activeDomain.id,
        phase_number: selectedPhase.phase_number,
        ...payload,
      };

      if (editingWeek) {
        await curriculumAPI.updateWeek(editingWeek.id, fullPayload);
        toast.success(`Week ${editingWeek.week_number} updated.`);
      } else {
        await curriculumAPI.createWeek(fullPayload);
        toast.success('New week added to phase.');
      }
      setWeekModalOpen(false);
      fetchPhaseDetails(selectedPhase);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save week.');
      throw err;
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

  const handleArchiveWeek = async (week) => {
    if (
      !window.confirm(
        `Archive Week ${week.week_number}: "${week.title}"?\n\n` +
          `Child tasks, sessions, and resources remain safely preserved.`
      )
    )
      return;
    try {
      await curriculumAPI.deleteWeek(week.id);
      toast.success(`Week ${week.week_number} archived.`);
      if (selectedPhase) fetchPhaseDetails(selectedPhase);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to archive week.');
    }
  };

  const handleRestoreWeek = async (week, publish = false) => {
    try {
      await curriculumAPI.restoreWeek(week.id, { publish });
      toast.success(`Week ${week.week_number} restored as ${publish ? 'Published' : 'Draft'}.`);
      if (selectedPhase) fetchPhaseDetails(selectedPhase);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to restore week.');
    }
  };

  const handlePreviewResource = (rawRes) => {
    setPreviewResource({
      id: rawRes.id,
      source: 'curriculum',
      title: rawRes.title,
      description: rawRes.description || '',
      resourceType: rawRes.resource_type || (rawRes.has_file ? 'document' : 'link'),
      hasFile: Boolean(rawRes.has_file),
      fileName: rawRes.file_name || null,
      fileType: rawRes.file_type || null,
      fileSizeBytes: rawRes.file_size_bytes || null,
      externalUrl: rawRes.external_url || null,
      domainId: rawRes.domain_id || activeDomain?.id,
    });
  };

  // Star Award Workflow Actions (Admin-controlled, manual confirmation)
  const openStarAwardModal = async (targetObj) => {
    if (!activeDomain) return;
    setStarTarget(targetObj);
    setStarModalOpen(true);
    try {
      setStarHistoryLoading(true);
      const [stuRes, histRes] = await Promise.all([
        studentsAPI.list({ domain_id: activeDomain.id, per_page: 200 }).catch(() => ({ data: { items: [] } })),
        curriculumAPI.listStarAwards({
          domain_id: activeDomain.id,
          target_type: targetObj.type,
          phase_number: targetObj.phase_number,
          ...(targetObj.type === 'week' ? { week_number: targetObj.week_number } : {}),
        }).catch(() => ({ data: { items: [] } })),
      ]);
      const stuItems = Array.isArray(stuRes.data) ? stuRes.data : stuRes.data?.items || stuRes.data?.students || [];
      setDomainStudents(stuItems);
      setStarHistory(histRes.data?.items || []);
    } finally {
      setStarHistoryLoading(false);
    }
  };

  const handleConfirmStarAward = async ({ student_id, stars, reason, editingStarAwardId }) => {
    if (!starTarget || !activeDomain) return;
    try {
      setSavingStarAward(true);
      if (editingStarAwardId) {
        await curriculumAPI.updateStarAward(editingStarAwardId, {
          stars: Number(stars),
          reason: reason?.trim() || null,
        });
        toast.success('Star award updated and logged in audit trail.');
      } else {
        await curriculumAPI.awardStars({
          student_id: Number(student_id),
          domain_id: activeDomain.id,
          target_type: starTarget.type,
          phase_id: starTarget.type === 'phase' ? starTarget.id : undefined,
          week_id: starTarget.type === 'week' ? starTarget.id : undefined,
          phase_number: starTarget.phase_number,
          week_number: starTarget.type === 'week' ? starTarget.week_number : undefined,
          stars: Number(stars),
          reason: reason?.trim() || null,
        });
        toast.success(`Awarded ${stars} star(s) to student.`);
      }
      const histRes = await curriculumAPI.listStarAwards({
        domain_id: activeDomain.id,
        target_type: starTarget.type,
        phase_number: starTarget.phase_number,
        ...(starTarget.type === 'week' ? { week_number: starTarget.week_number } : {}),
      });
      setStarHistory(histRes.data?.items || []);
      setStarModalOpen(false);
      fetchCurriculum();
      if (selectedPhase) fetchPhaseDetails(selectedPhase);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save star award.');
    } finally {
      setSavingStarAward(false);
    }
  };

  // Resource Actions
  const handleOpenCreateResource = () => {
    setResourceModalOpen(true);
  };

  const handleSaveResource = async ({ tab, title, external_url, resource_type, session_id, uploadFile }) => {
    try {
      if (tab === 'link') {
        await curriculumAPI.createLinkResource({
          domain_id: activeDomain.id,
          phase_number: selectedPhase.phase_number,
          week_number: activeWeekTab,
          session_id: session_id ? parseInt(session_id, 10) : null,
          title: title.trim(),
          description: '',
          external_url: external_url.trim(),
          is_mandatory: true,
          is_published: true,
        });
        toast.success('Resource link added.');
      } else {
        const formData = new FormData();
        formData.append('domain_id', activeDomain.id);
        formData.append('phase_number', selectedPhase.phase_number);
        if (activeWeekTab) formData.append('week_number', activeWeekTab);
        if (session_id) formData.append('session_id', session_id);
        formData.append('title', title.trim());
        formData.append('resource_type', resource_type);
        formData.append('is_mandatory', 'true');
        formData.append('is_published', 'true');
        formData.append('file', uploadFile);

        await curriculumAPI.uploadResource(formData);
        toast.success('Document uploaded successfully.');
      }

      setResourceModalOpen(false);
      fetchPhaseDetails(selectedPhase);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to add resource.');
      throw err;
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
    setProjectModalOpen(true);
  };

  const handleSaveProject = async (payload) => {
    try {
      const completePayload = {
        domain_id: activeDomain.id,
        phase_number: selectedPhase.phase_number,
        week_number: activeWeekTab,
        ...payload,
        is_published: true,
        repo_url_required: true,
        deploy_url_required: true,
      };

      await curriculumAPI.createProject(completePayload);
      toast.success('Project added to learning journey.');
      setProjectModalOpen(false);
      fetchPhaseDetails(selectedPhase);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to create project.');
      throw err;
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
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 max-w-full">
            {/* View Filter Toggle (Active vs Archived) */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-white border border-[#E5EBE7] shadow-2xs shrink-0">
              <button
                type="button"
                onClick={() => setPhaseViewFilter('active')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  phaseViewFilter === 'active'
                    ? 'bg-[#2F8052] text-white shadow-xs'
                    : 'text-[#64756B] hover:text-[#172B24] hover:bg-[#F7FAF8]'
                }`}
              >
                <span>Active</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                    phaseViewFilter === 'active' ? 'bg-white/20 text-white' : 'bg-[#E2F2E8] text-[#2F8052]'
                  }`}
                >
                  {phaseActiveCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setPhaseViewFilter('archived')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  phaseViewFilter === 'archived'
                    ? 'bg-[#172B24] text-white shadow-xs'
                    : 'text-[#64756B] hover:text-[#172B24] hover:bg-[#F7FAF8]'
                }`}
              >
                <Archive className="w-3 h-3" />
                <span>Archived</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                    phaseViewFilter === 'archived' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {phaseArchivedCount}
                </span>
              </button>
            </div>

            {/* Phase Pills */}
            {phases.length === 0 ? (
              <span className="text-xs text-[#64756B] italic px-2">
                {phaseViewFilter === 'archived' ? 'No archived phases for this domain.' : 'No active phases found.'}
              </span>
            ) : (
              phases.map((p) => {
                const isSelected = selectedPhase?.id === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => setSelectedPhase(p)}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all shrink-0 ${
                      isSelected
                        ? p.is_archived
                          ? 'bg-[#172B24] text-white border-[#172B24] shadow-xs'
                          : 'bg-[#2F8052] text-white border-[#2F8052] shadow-xs'
                        : 'bg-white text-[#172B24] border-[#E5EBE7] hover:bg-[#E2F2E8]'
                    }`}
                  >
                    <Sparkles className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-[#2F8052]'}`} />
                    <span>
                      Phase {p.phase_number}: {p.title}
                    </span>
                    {p.is_archived ? (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] uppercase font-bold ${
                          isSelected ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-700'
                        }`}
                      >
                        Archived
                      </span>
                    ) : (
                      !p.is_published && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] uppercase font-bold ${
                            isSelected ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          Draft
                        </span>
                      )
                    )}
                  </button>
                );
              })
            )}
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
            {/* Archived Banner when viewing an archived phase */}
            {selectedPhase.is_archived && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-amber-100 border border-amber-200 text-amber-800 shrink-0">
                    <Archive className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold text-amber-900 uppercase tracking-wider">
                        Archived Phase (Hidden from Students)
                      </span>
                    </div>
                    <p className="text-xs text-amber-800 mt-0.5">
                      All weeks, tasks, sessions, student submissions, and progress are preserved. You can restore this phase at any time.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={RotateCcw}
                    disabled={restoringPhaseId === selectedPhase.id}
                    onClick={() => handleRestorePhase(selectedPhase, false)}
                  >
                    Restore as Draft
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    icon={RotateCcw}
                    disabled={restoringPhaseId === selectedPhase.id}
                    onClick={() => handleRestorePhase(selectedPhase, true)}
                  >
                    Restore & Publish
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-4 border-b border-[#E5EBE7]">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="text-lg font-bold text-[#172B24]">
                    Phase {selectedPhase.phase_number}: {selectedPhase.title}
                  </h3>
                  {selectedPhase.is_archived ? (
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold border bg-stone-100 text-stone-800 border-stone-300">
                      Archived
                    </span>
                  ) : (
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${
                        selectedPhase.is_published
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {selectedPhase.is_published ? 'Published to Students' : 'Draft (Unpublished)'}
                    </span>
                  )}
                  {selectedPhase.badge_name && (
                    <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-800 border border-purple-200">
                      <Award className="w-3 h-3 text-purple-600" />
                      Badge: {selectedPhase.badge_name}
                    </span>
                  )}
                  {selectedPhase.star_award_enabled && (
                    <span
                      className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200"
                      title={selectedPhase.star_award_criteria || 'Configured potential star award (admin-evaluated only)'}
                    >
                      <Star className="w-3 h-3 text-amber-500" />
                      Potential: up to {selectedPhase.star_award_scale || 5}★
                    </span>
                  )}
                  {(selectedPhase.awarded_stars_count || 0) > 0 && (
                    <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-[#E2F2E8] text-[#276B45] border border-[#BFD9C8]">
                      <Star className="w-3 h-3 fill-[#2F8052] text-[#2F8052]" />
                      {selectedPhase.awarded_stars_count} Awarded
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
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {selectedPhase.is_archived ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={Edit2}
                    onClick={() => handleOpenEditPhase(selectedPhase)}
                  >
                    Edit Phase
                  </Button>
                ) : (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={Star}
                      onClick={() =>
                        openStarAwardModal({
                          type: 'phase',
                          id: selectedPhase.id,
                          phase_number: selectedPhase.phase_number,
                          week_number: null,
                          title: `Phase ${selectedPhase.phase_number}: ${selectedPhase.title}`,
                          maxScale: selectedPhase.star_award_scale || 5,
                          criteria: selectedPhase.star_award_criteria || '',
                          enabled: Boolean(selectedPhase.star_award_enabled),
                        })
                      }
                    >
                      Award Stars
                    </Button>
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
                      icon={Archive}
                      disabled={archivingPhaseId === selectedPhase.id}
                      onClick={() => handleArchivePhase(selectedPhase)}
                      className="text-amber-800 hover:bg-amber-50 border-amber-200"
                      title="Safely archive phase"
                    >
                      Archive
                    </Button>
                  </>
                )}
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
                      {w.is_archived ? (
                        <span className="px-1 py-0.2 rounded text-[9px] uppercase font-bold bg-stone-200 text-stone-700">
                          Archived
                        </span>
                      ) : !w.is_published ? (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" title="Draft week" />
                      ) : null}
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
                    <div className="p-3.5 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-[#2F8052] uppercase tracking-wider">
                            Week {currentWeekObj.week_number}
                          </span>
                          <span className="text-xs font-bold text-[#172B24]">· {currentWeekObj.title}</span>
                          {currentWeekObj.is_archived ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-stone-200 text-stone-800">
                              Archived Week
                            </span>
                          ) : !currentWeekObj.is_published ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                              Draft
                            </span>
                          ) : null}
                          {currentWeekObj.star_award_enabled && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200"
                              title={currentWeekObj.star_award_criteria || 'Potential week star award (admin-evaluated)'}
                            >
                              <Star className="w-2.5 h-2.5 text-amber-500" />
                              Potential: up to {currentWeekObj.star_award_scale || 5}★
                            </span>
                          )}
                          {(currentWeekObj.awarded_stars_count || 0) > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E2F2E8] text-[#276B45] border border-[#BFD9C8]">
                              <Star className="w-2.5 h-2.5 fill-[#2F8052] text-[#2F8052]" />
                              {currentWeekObj.awarded_stars_count} Awarded
                            </span>
                          )}
                        </div>
                        {currentWeekObj.learning_objectives && (
                          <p className="text-xs text-[#475569] mt-0.5">
                            {currentWeekObj.learning_objectives}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {currentWeekObj.is_archived ? (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={RotateCcw}
                              onClick={() => handleRestoreWeek(currentWeekObj, false)}
                              className="text-xs py-1"
                            >
                              Restore as Draft
                            </Button>
                            <Button
                              variant="primary"
                              size="sm"
                              icon={RotateCcw}
                              onClick={() => handleRestoreWeek(currentWeekObj, true)}
                              className="text-xs py-1"
                            >
                              Restore & Publish
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={Star}
                              onClick={() =>
                                openStarAwardModal({
                                  type: 'week',
                                  id: currentWeekObj.id,
                                  phase_number: selectedPhase.phase_number,
                                  week_number: currentWeekObj.week_number,
                                  title: `Phase ${selectedPhase.phase_number} · Week ${currentWeekObj.week_number}: ${currentWeekObj.title}`,
                                  maxScale: currentWeekObj.star_award_scale || 5,
                                  criteria: currentWeekObj.star_award_criteria || '',
                                  enabled: Boolean(currentWeekObj.star_award_enabled),
                                })
                              }
                              className="text-xs py-1"
                            >
                              Award Stars
                            </Button>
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
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={Archive}
                              onClick={() => handleArchiveWeek(currentWeekObj)}
                              className="text-xs py-1 text-amber-800 hover:bg-amber-50"
                              title="Archive Week"
                            >
                              Archive
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* 3 Columns: Sessions, Resources, Tasks */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  <SessionsColumn
                    sessions={currentWeekSessions}
                    activeWeekTab={activeWeekTab}
                  />

                  <ResourcesColumn
                    resources={currentWeekResources}
                    activeWeekTab={activeWeekTab}
                    onNavigateResources={() => navigate('/resources')}
                    onOpenCreateResource={handleOpenCreateResource}
                    onPreviewResource={handlePreviewResource}
                    onDeleteResource={handleDeleteResource}
                    getResourceDownloadUrl={curriculumAPI.getResourceDownloadUrl}
                  />

                  <TasksColumn
                    tasks={currentWeekTasks}
                    activeWeekTab={activeWeekTab}
                  />
                </div>

                {/* Capstone Projects Section */}
                <CapstoneProjectsSection
                  projects={currentPhaseProjects}
                  selectedPhase={selectedPhase}
                  selectedCapstone={selectedCapstone}
                  onSelectCapstone={setSelectedCapstone}
                  onDeleteProject={handleDeleteProject}
                  onNavigateProjects={() => navigate('/projects')}
                />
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
      <PhaseModal
        isOpen={phaseModalOpen}
        onClose={() => setPhaseModalOpen(false)}
        editingPhase={editingPhase}
        badges={badges}
        onSave={handleSavePhase}
      />

      <WeekModal
        isOpen={weekModalOpen}
        onClose={() => setWeekModalOpen(false)}
        editingWeek={editingWeek}
        onSave={handleSaveWeek}
      />

      <ResourceModal
        isOpen={resourceModalOpen}
        onClose={() => setResourceModalOpen(false)}
        activeWeekTab={activeWeekTab}
        currentWeekSessions={currentWeekSessions}
        onSave={handleSaveResource}
      />

      <CapstoneProjectModal
        isOpen={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        badges={badges}
        onSave={handleSaveProject}
      />

      <StarAwardModal
        isOpen={starModalOpen}
        onClose={() => setStarModalOpen(false)}
        starTarget={starTarget}
        domainStudents={domainStudents}
        starHistory={starHistory}
        starHistoryLoading={starHistoryLoading}
        savingStarAward={savingStarAward}
        onConfirmStarAward={handleConfirmStarAward}
      />

      {/* Resource Preview Modal */}
      {previewResource && (
        <ResourcePreviewModal
          resource={previewResource}
          onClose={() => setPreviewResource(null)}
        />
      )}
    </div>
  );
};

export default LearningJourneyPage;

