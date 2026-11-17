import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { curriculumAPI, submissionsAPI, sessionResourcesAPI } from '../../services/api';
import { LoadingSpinner } from '../common/StatCard';
import { Button } from '../common/Button';
import {
  Sparkles,
  CheckCircle2,
  Lock,
  Unlock,
  Calendar,
  Clock,
  Video,
  BookOpen,
  CheckSquare,
  Award,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Download,
  AlertTriangle,
  Github,
  Globe,
  FileText,
  Send,
  ShieldCheck,
  RotateCcw,
  Eye,
  X,
  ZoomIn,
  ZoomOut,
  Target,
  User,
  Link2,
  File,
  ListChecks,
} from 'lucide-react';
import toast from 'react-hot-toast';

// ---------------------------------------------------------------------------
// Helper Utilities
// ---------------------------------------------------------------------------

// Strips duplicate prefixes such as "Phase 1: Phase 1: ..." or "Week 1: Week 1: ..."
const cleanTitle = (rawTitle, prefix) => {
  if (!rawTitle) return '';
  const regex = new RegExp(`^${prefix}\\s*\\d*\\s*[:\\-]?\\s*`, 'i');
  const cleaned = rawTitle.replace(regex, '').trim();
  return cleaned || rawTitle;
};

// Formats file sizes safely
const formatBytes = (bytes) => {
  if (!bytes && bytes !== 0) return '';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

// Returns file extension
const getFileExtension = (filename, mime) => {
  if (filename && filename.includes('.')) {
    return filename.split('.').pop().toLowerCase();
  }
  if (mime) {
    if (mime.includes('pdf')) return 'pdf';
    if (mime.includes('word') || mime.includes('docx')) return 'docx';
    if (mime.includes('presentation') || mime.includes('pptx')) return 'pptx';
    if (mime.includes('text') || mime.includes('plain')) return 'txt';
  }
  return 'file';
};

// File type styling helper
const getFileTypeBadge = (ext) => {
  const normalized = (ext || '').toLowerCase();
  if (normalized === 'pdf') {
    return {
      label: 'PDF',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      iconClass: 'text-rose-600',
    };
  }
  if (['docx', 'doc'].includes(normalized)) {
    return {
      label: 'DOCX',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
      iconClass: 'text-blue-600',
    };
  }
  if (['pptx', 'ppt'].includes(normalized)) {
    return {
      label: 'PPTX',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
      iconClass: 'text-amber-600',
    };
  }
  if (['txt', 'md'].includes(normalized)) {
    return {
      label: 'TEXT',
      badgeClass: 'bg-slate-50 text-slate-700 border-slate-200',
      iconClass: 'text-slate-600',
    };
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'svg'].includes(normalized)) {
    return {
      label: 'IMAGE',
      badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      iconClass: 'text-indigo-600',
    };
  }
  if (normalized === 'link') {
    return {
      label: 'LINK',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      iconClass: 'text-emerald-600',
    };
  }
  return {
    label: normalized.toUpperCase() || 'FILE',
    badgeClass: 'bg-gray-50 text-gray-700 border-gray-200',
    iconClass: 'text-gray-600',
  };
};

export const StudentJourneyView = ({ currentDomain, enrolledDomains, onSelectDomain }) => {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [journeyData, setJourneyData] = useState(null);
  const [selectedPhaseNumber, setSelectedPhaseNumber] = useState(1);
  const [expandedWeeks, setExpandedWeeks] = useState({ 1: true });

  // In-App Document Preview Modal
  const [previewDoc, setPreviewDoc] = useState(null);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [pageNumber, setPageNumber] = useState(1);

  // Project submission modal
  const [projectToSubmit, setProjectToSubmit] = useState(null);
  const [repoUrl, setRepoUrl] = useState('');
  const [liveUrl, setLiveUrl] = useState('');
  const [deliverableText, setDeliverableText] = useState('');
  const [submittingProject, setSubmittingProject] = useState(false);

  // Task submission modal
  const [taskToSubmit, setTaskToSubmit] = useState(null);
  const [taskEvidenceUrl, setTaskEvidenceUrl] = useState('');
  const [taskNotes, setTaskNotes] = useState('');
  const [taskFile, setTaskFile] = useState(null);
  const [submittingTask, setSubmittingTask] = useState(false);

  const activeDomainId = currentDomain?.id || enrolledDomains[0]?.id || enrolledDomains[0]?.domain_id || 1;

  const fetchJourney = async () => {
    if (!activeDomainId) return;
    try {
      setLoading(true);
      const res = await curriculumAPI.getStudentJourney({ domain_id: activeDomainId });
      setJourneyData(res.data);
      if (res.data?.phases?.length > 0) {
        // Default to first unlocked phase or phase 1
        setSelectedPhaseNumber((prev) => {
          const exists = res.data.phases.some((p) => p.phase_number === prev);
          return exists ? prev : res.data.phases[0].phase_number;
        });
      }
    } catch (err) {
      toast.error('Failed to load learning journey.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJourney();
  }, [activeDomainId]);

  const toggleWeek = (weekNum) => {
    setExpandedWeeks((prev) => ({
      ...prev,
      [weekNum]: !prev[weekNum],
    }));
  };

  // Document Preview Handler
  const handleOpenDocument = (res) => {
    const token = localStorage.getItem('token') || localStorage.getItem('hub_token') || '';
    const ext = getFileExtension(res.file_name || res.filename || res.title, res.file_type || res.mime_type);
    
    let url = res.preview_url || res.download_url;
    if (res.session_id && res.id) {
      url = `/api/v1/sessions/${res.session_id}/resources/${res.id}/file`;
    } else if (res.download_url) {
      url = res.download_url;
    }

    if (url && !url.includes('token=')) {
      url += (url.includes('?') ? '&' : '?') + `token=${encodeURIComponent(token)}`;
    }

    setPreviewDoc({
      resource: res,
      ext,
      url,
      filename: res.file_name || res.filename || res.title || 'Document',
      title: res.title || res.file_name || 'Document',
    });
    setZoomLevel(100);
    setPageNumber(1);
  };

  const handleDownloadResource = (res) => {
    const token = localStorage.getItem('token') || localStorage.getItem('hub_token') || '';
    let dlUrl = res.download_url;
    if (res.session_id && res.id) {
      dlUrl = `/api/v1/sessions/${res.session_id}/resources/${res.id}/file?download=true`;
    } else if (!dlUrl && res.id) {
      dlUrl = `/api/v1/curriculum/resources/${res.id}/download`;
    }

    if (dlUrl) {
      if (!dlUrl.includes('token=')) {
        dlUrl += (dlUrl.includes('?') ? '&' : '?') + `token=${encodeURIComponent(token)}`;
      }
      const link = document.createElement('a');
      link.href = dlUrl;
      link.setAttribute('download', res.file_name || res.filename || 'document');
      document.body.appendChild(link);
      link.click();
      link.remove();
    } else if (res.external_url) {
      window.open(res.external_url, '_blank', 'noopener,noreferrer');
    }
  };

  // Handle Project Deliverable Submit
  const handleOpenProjectSubmit = (proj) => {
    setProjectToSubmit(proj);
    setRepoUrl(proj.my_submission?.repo_url || '');
    setLiveUrl(proj.my_submission?.live_url || '');
    setDeliverableText(proj.my_submission?.deliverable_text || '');
  };

  const handleSubmitProject = async (e) => {
    e.preventDefault();
    if (!projectToSubmit) return;

    if (!repoUrl.trim()) {
      toast.error('Repository URL is required for evaluation.');
      return;
    }

    try {
      setSubmittingProject(true);
      const payload = {
        repo_url: repoUrl.trim(),
        live_url: liveUrl.trim() || null,
        deliverable_text: deliverableText.trim() || null,
      };

      const res = await curriculumAPI.submitProject(projectToSubmit.id, payload);
      toast.success(res.data?.message || 'Project submitted for evaluation!');
      setProjectToSubmit(null);
      fetchJourney();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to submit project deliverable.');
    } finally {
      setSubmittingProject(false);
    }
  };

  // Handle Task Submit
  const handleOpenTaskSubmit = (task) => {
    setTaskToSubmit(task);
    setTaskEvidenceUrl('');
    setTaskNotes('');
    setTaskFile(null);
  };

  const handleSubmitTask = async (e) => {
    e.preventDefault();
    if (!taskToSubmit) return;

    if (!taskEvidenceUrl && !taskFile && !taskNotes) {
      toast.error('Please provide an evidence link, file, or implementation notes.');
      return;
    }

    try {
      setSubmittingTask(true);
      const formData = new FormData();
      formData.append('task_id', taskToSubmit.id);
      if (taskEvidenceUrl) formData.append('link', taskEvidenceUrl);
      if (taskNotes) formData.append('note', taskNotes);
      if (taskFile) formData.append('files', taskFile);

      await submissionsAPI.submitWork(formData);
      toast.success('Task evidence submitted successfully!');
      setTaskToSubmit(null);
      fetchJourney();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to submit task evidence.');
    } finally {
      setSubmittingTask(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <LoadingSpinner text="Loading your structured learning journey..." />
      </div>
    );
  }

  const { domain_name, phases = [] } = journeyData || {};
  const currentPhase = phases.find((p) => p.phase_number === selectedPhaseNumber) || phases[0];

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* ---------------- 1. ROADMAP HEADER & DOMAIN SELECTOR ---------------- */}
      <div className="p-6 rounded-2xl bg-white border border-[#E5EBE7] shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-[#E2F2E8] border border-[#E5EBE7] flex items-center justify-center text-[#2F8052] shrink-0">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/20">
                Learning Roadmap
              </span>
              <span className="text-[11px] font-semibold text-[#64756B]">
                {phases.length} Structured Phases
              </span>
            </div>
            <h1 className="text-xl font-bold text-[#172B24]">
              {domain_name} — Comprehensive Curriculum
            </h1>
            <p className="text-xs text-[#64756B] mt-0.5">
              Review weekly learning sessions, preview official guides and blueprints, and complete hands-on tasks.
            </p>
          </div>
        </div>

        {/* Multi-Domain Switcher for Students */}
        {enrolledDomains && enrolledDomains.length > 1 && (
          <div className="flex items-center gap-1.5 p-1.5 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] shrink-0 self-start md:self-center">
            <span className="text-[11px] font-bold text-[#64756B] px-2">Domain:</span>
            {enrolledDomains.map((d) => {
              const dId = d.id || d.domain_id;
              const isSelected = activeDomainId === dId;
              return (
                <button
                  key={dId}
                  onClick={() => onSelectDomain && onSelectDomain(d)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    isSelected
                      ? 'bg-[#2F8052] text-white shadow-xs font-bold'
                      : 'text-[#172B24] hover:bg-[#E2F2E8]'
                  }`}
                >
                  {d.name || d.domain_name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ---------------- 2. PHASE STEPPER RIBBON ---------------- */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {phases.map((p) => {
          const isSelected = selectedPhaseNumber === p.phase_number;
          const cleanPhaseTitle = cleanTitle(p.title, 'Phase');

          return (
            <button
              key={p.id}
              onClick={() => p.is_unlocked && setSelectedPhaseNumber(p.phase_number)}
              disabled={!p.is_unlocked}
              className={`p-4 rounded-2xl border text-left transition-all relative ${
                isSelected
                  ? 'bg-[#E2F2E8]/40 border-[#2F8052] ring-2 ring-[#2F8052]/20 shadow-xs'
                  : p.is_unlocked
                  ? 'bg-white border-[#E5EBE7] hover:border-[#2F8052]/40 hover:bg-[#F7FAF8]'
                  : 'bg-[#F7FAF8] border-[#E5EBE7] opacity-60 cursor-not-allowed'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/20">
                  Phase {p.phase_number}
                </span>

                {p.is_completed ? (
                  <span className="flex items-center gap-1 text-[11px] font-bold text-[#2F8052] bg-[#E2F2E8] px-2 py-0.5 rounded-full">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Completed
                  </span>
                ) : p.is_unlocked ? (
                  <span className="flex items-center gap-1 text-[11px] font-bold text-[#172B24] bg-slate-100 px-2 py-0.5 rounded-full">
                    <Unlock className="w-3 h-3 text-[#2F8052]" /> In Progress
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-[11px] font-bold text-[#64756B] bg-slate-100 px-2 py-0.5 rounded-full">
                    <Lock className="w-3 h-3" /> Locked
                  </span>
                )}
              </div>

              <h3 className="text-sm font-bold text-[#172B24] line-clamp-1 mb-1">
                {cleanPhaseTitle}
              </h3>

              {p.badge_name && (
                <div className="flex items-center gap-1 text-[11px] text-purple-700 font-semibold mb-2">
                  <Award className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                  <span className="truncate">{p.badge_name}</span>
                </div>
              )}

              {/* Progress Bar */}
              {p.is_unlocked && (
                <div className="mt-2.5 pt-2 border-t border-[#E5EBE7]/60">
                  <div className="flex justify-between text-[10px] text-[#64756B] mb-1 font-semibold">
                    <span>Deliverables Progress</span>
                    <span className="font-bold text-[#172B24]">{p.progress_percent}%</span>
                  </div>
                  <div className="h-1.5 w-full bg-[#E5EBE7] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#2F8052] rounded-full transition-all duration-500"
                      style={{ width: `${p.progress_percent}%` }}
                    />
                  </div>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* ---------------- 3. SELECTED PHASE DETAIL VIEW ---------------- */}
      {currentPhase && (
        <div className="space-y-6">
          {/* Phase Banner */}
          <div className="p-5 sm:p-6 rounded-2xl bg-white border border-[#E5EBE7] shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E5EBE7]">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-[#2F8052] text-white">
                  Phase {currentPhase.phase_number}
                </span>
                <h2 className="text-lg font-bold text-[#172B24]">
                  {cleanTitle(currentPhase.title, 'Phase')}
                </h2>
              </div>
              <span className="text-xs font-semibold px-3 py-1 rounded-full bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/20 w-fit shrink-0">
                Duration: {currentPhase.duration_weeks} {currentPhase.duration_weeks === 1 ? 'Week' : 'Weeks'}
              </span>
            </div>

            {currentPhase.description && (
              <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                {currentPhase.description}
              </p>
            )}

            {currentPhase.learning_objectives && (
              <div className="p-3 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] flex items-start gap-2.5">
                <Target className="w-4 h-4 text-[#2F8052] shrink-0 mt-0.5" />
                <div className="text-xs text-[#172B24]">
                  <strong className="text-[#2F8052] font-bold">Learning Objectives: </strong>
                  <span className="text-[#475569]">{currentPhase.learning_objectives}</span>
                </div>
              </div>
            )}
          </div>

          {/* ---------------- WEEK-BY-WEEK CURRICULUM BREAKDOWN ---------------- */}
          <div className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-sm font-bold text-[#172B24] uppercase tracking-wider flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#2F8052]" />
                Weekly Curriculum Breakdown
              </h3>
              <span className="text-xs text-[#64756B]">
                {currentPhase.weeks?.length || 0} Scheduled {currentPhase.weeks?.length === 1 ? 'Week' : 'Weeks'}
              </span>
            </div>

            {currentPhase.weeks?.length === 0 ? (
              <div className="p-10 text-center bg-white rounded-2xl border border-[#E5EBE7] space-y-2">
                <Calendar className="w-10 h-10 text-[#2F8052] mx-auto opacity-60" />
                <h4 className="text-sm font-bold text-[#172B24]">No curriculum weeks scheduled yet</h4>
                <p className="text-xs text-[#64756B] max-w-md mx-auto">
                  The instructional team is currently preparing the weekly learning breakdown for this phase.
                </p>
              </div>
            ) : (
              currentPhase.weeks.map((week) => {
                const isExpanded = !!expandedWeeks[week.week_number];
                const cleanWeekTitle = cleanTitle(week.title, 'Week');

                return (
                  <div
                    key={week.id}
                    className="bg-white border border-[#E5EBE7] rounded-2xl overflow-hidden shadow-xs transition-all"
                  >
                    {/* Accordion Header */}
                    <button
                      type="button"
                      onClick={() => toggleWeek(week.week_number)}
                      className="w-full p-4 sm:p-5 flex items-center justify-between gap-4 text-left hover:bg-[#F7FAF8] transition-colors border-b border-[#E5EBE7]"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[#E2F2E8] border border-[#2F8052]/20 flex items-center justify-center font-extrabold text-xs text-[#2F8052] shrink-0">
                          W{week.week_number}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-bold text-[#2F8052] uppercase">
                              Week {week.week_number}
                            </span>
                            <span className="text-slate-300">·</span>
                            <h4 className="text-sm font-bold text-[#172B24] truncate">
                              {cleanWeekTitle}
                            </h4>
                          </div>
                          {week.learning_objectives && (
                            <p className="text-xs text-[#64756B] mt-0.5 truncate">
                              {week.learning_objectives}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="flex items-center gap-1.5 text-xs text-[#64756B] hidden sm:flex">
                          <span className="font-semibold text-[#172B24]">{week.sessions.length}</span> Sessions ·{' '}
                          <span className="font-semibold text-[#172B24]">{week.resources.length}</span> Resources ·{' '}
                          <span className="font-semibold text-[#172B24]">{week.tasks.length}</span> Tasks
                        </div>
                        <div className={`p-1.5 rounded-lg bg-[#F7FAF8] border border-[#E5EBE7] text-[#475569] transition-transform ${isExpanded ? 'rotate-180' : ''}`}>
                          <ChevronDown className="w-4 h-4" />
                        </div>
                      </div>
                    </button>

                    {/* Accordion Content */}
                    {isExpanded && (
                      <div className="p-4 sm:p-6 space-y-7">
                        {/* ---------------- 3A. LIVE LEARNING SESSIONS ---------------- */}
                        <div>
                          <div className="flex items-center justify-between mb-3.5">
                            <h5 className="text-xs font-bold text-[#172B24] uppercase tracking-wider flex items-center gap-2">
                              <Video className="w-3.5 h-3.5 text-[#2F8052]" />
                              Live Learning Sessions ({week.sessions.length})
                            </h5>
                          </div>

                          {week.sessions.length === 0 ? (
                            <div className="p-4 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] text-xs text-[#64756B] italic">
                              No live sessions scheduled for this week.
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                              {week.sessions.map((sess) => {
                                const cleanSessionTitle = cleanTitle(sess.title, 'Session');

                                return (
                                  <div
                                    key={sess.id}
                                    className="p-4 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] hover:border-[#2F8052]/30 transition-all flex flex-col justify-between space-y-3"
                                  >
                                    <div className="space-y-2">
                                      {/* Top Row: Session Tag & Scheduled Date separated cleanly */}
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-white text-[#2F8052] border border-[#E5EBE7]">
                                          Session {sess.session_number}
                                        </span>
                                        {sess.date && (
                                          <span className="text-[11px] font-semibold text-[#64756B] flex items-center gap-1">
                                            <Calendar className="w-3 h-3 text-[#2F8052]" />
                                            {new Date(sess.date).toLocaleDateString(undefined, {
                                              month: 'short',
                                              day: 'numeric',
                                              year: 'numeric',
                                            })}
                                          </span>
                                        )}
                                      </div>

                                      {/* Clean Session Title without text collision */}
                                      <h6 className="text-sm font-bold text-[#172B24] leading-snug">
                                        {cleanSessionTitle}
                                      </h6>

                                      {/* Time & Instructor */}
                                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#475569] pt-0.5">
                                        <span className="flex items-center gap-1 font-medium">
                                          <Clock className="w-3.5 h-3.5 text-[#2F8052]" />
                                          {sess.start_time || '10:00 AM'} - {sess.end_time || 'TBD'}
                                        </span>
                                        <span className="flex items-center gap-1 font-medium">
                                          <User className="w-3.5 h-3.5 text-[#64756B]" />
                                          {sess.instructor_name || 'Domain Instructor'}
                                        </span>
                                      </div>

                                      {/* Agenda if available */}
                                      {sess.agenda && (
                                        <p className="text-xs text-[#64756B] line-clamp-2 pt-1 border-t border-[#E5EBE7]/60">
                                          {sess.agenda}
                                        </p>
                                      )}
                                    </div>

                                    {/* Action links */}
                                    <div className="flex items-center justify-between pt-2 border-t border-[#E5EBE7] gap-2">
                                      {sess.resources && sess.resources.length > 0 ? (
                                        <span className="text-[11px] text-[#64756B] font-medium flex items-center gap-1">
                                          <BookOpen className="w-3 h-3 text-[#2F8052]" />
                                          {sess.resources.length} {sess.resources.length === 1 ? 'doc' : 'docs'} attached
                                        </span>
                                      ) : (
                                        <span />
                                      )}

                                      <div className="flex items-center gap-2">
                                        {sess.meeting_link && (
                                          <a
                                            href={sess.meeting_link}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg bg-[#2F8052] text-white hover:bg-[#276B45] transition-colors"
                                          >
                                            <span>Join Session</span>
                                            <ExternalLink className="w-3 h-3" />
                                          </a>
                                        )}
                                        {sess.recording_url && (
                                          <a
                                            href={sess.recording_url}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100 transition-colors"
                                          >
                                            <span>Recording</span>
                                            <ExternalLink className="w-3 h-3" />
                                          </a>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* ---------------- 3B. GUIDES, SLIDES & REFERENCE MATERIAL ---------------- */}
                        <div>
                          <div className="flex items-center justify-between mb-3.5">
                            <h5 className="text-xs font-bold text-[#172B24] uppercase tracking-wider flex items-center gap-2">
                              <BookOpen className="w-3.5 h-3.5 text-[#2F8052]" />
                              Guides, Slides & Reference Material ({week.resources.length})
                            </h5>
                          </div>

                          {week.resources.length === 0 ? (
                            <div className="p-4 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] text-xs text-[#64756B] italic">
                              No documentation or slides uploaded for this week yet.
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                              {week.resources.map((res) => {
                                const ext = getFileExtension(
                                  res.file_name || res.filename || res.title,
                                  res.file_type || res.mime_type
                                );
                                const badgeInfo = getFileTypeBadge(res.resource_type === 'link' ? 'link' : ext);
                                const isDocument = res.resource_type !== 'link' && !res.external_url;

                                return (
                                  <div
                                    key={res.id}
                                    className="p-3.5 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] hover:border-[#2F8052]/30 transition-all flex flex-col justify-between space-y-2.5"
                                  >
                                    <div className="flex items-start gap-2.5">
                                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-[10px] uppercase border shrink-0 ${badgeInfo.badgeClass}`}>
                                        {badgeInfo.label}
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <h6 className="text-xs font-bold text-[#172B24] truncate" title={res.title}>
                                          {res.title}
                                        </h6>
                                        <div className="flex items-center gap-1.5 text-[10px] text-[#64756B] mt-0.5">
                                          {res.file_size_bytes ? (
                                            <span>{formatBytes(res.file_size_bytes)}</span>
                                          ) : null}
                                          {res.is_mandatory && (
                                            <span className="font-bold text-amber-700">· Required</span>
                                          )}
                                        </div>
                                      </div>
                                    </div>

                                    {/* Actions: In-App Preview & Direct Download */}
                                    <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-[#E5EBE7]">
                                      {isDocument && (
                                        <button
                                          type="button"
                                          onClick={() => handleOpenDocument(res)}
                                          className="px-2.5 py-1 rounded-lg bg-white border border-[#E5EBE7] hover:bg-[#E2F2E8] hover:border-[#2F8052]/40 text-[#2F8052] text-xs font-bold flex items-center gap-1 transition-colors"
                                          title="Preview Document in App"
                                        >
                                          <Eye className="w-3.5 h-3.5" />
                                          <span>Preview</span>
                                        </button>
                                      )}

                                      {isDocument && (
                                        <button
                                          type="button"
                                          onClick={() => handleDownloadResource(res)}
                                          className="p-1 rounded-lg bg-white border border-[#E5EBE7] text-[#475569] hover:text-[#2F8052] hover:bg-[#E2F2E8] transition-colors"
                                          title="Download Document"
                                        >
                                          <Download className="w-3.5 h-3.5" />
                                        </button>
                                      )}

                                      {res.external_url && (
                                        <a
                                          href={res.external_url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="px-2.5 py-1 rounded-lg bg-white border border-[#E5EBE7] hover:bg-[#E2F2E8] text-[#2F8052] text-xs font-bold flex items-center gap-1 transition-colors"
                                          title="Open External Resource"
                                        >
                                          <span>Open Link</span>
                                          <ExternalLink className="w-3.5 h-3.5" />
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* ---------------- 3C. PRACTICAL TASKS & ASSIGNMENTS ---------------- */}
                        <div>
                          <div className="flex items-center justify-between mb-3.5">
                            <h5 className="text-xs font-bold text-[#172B24] uppercase tracking-wider flex items-center gap-2">
                              <CheckSquare className="w-3.5 h-3.5 text-[#2F8052]" />
                              Practical Tasks & Assignments ({week.tasks.length})
                            </h5>
                          </div>

                          {week.tasks.length === 0 ? (
                            <div className="p-4 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] text-xs text-[#64756B] italic">
                              No tasks assigned for this week yet.
                            </div>
                          ) : (
                            <div className="space-y-3">
                              {week.tasks.map((task) => {
                                const sub = task.my_submission;
                                const isApproved = sub?.is_approved;
                                const isChangesReq =
                                  sub?.status === 'revision_required' ||
                                  sub?.status === 'changes_requested';

                                return (
                                  <div
                                    key={task.id}
                                    className="p-4 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] space-y-3"
                                  >
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 uppercase">
                                          {task.priority || 'NORMAL'}
                                        </span>
                                        {task.is_mandatory && (
                                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 uppercase">
                                            Mandatory
                                          </span>
                                        )}
                                        <h6 className="text-xs sm:text-sm font-bold text-[#172B24]">
                                          {task.title}
                                        </h6>
                                      </div>

                                      {/* Status Pill & Action */}
                                      <div className="flex items-center gap-2 shrink-0">
                                        {isApproved ? (
                                          <span className="flex items-center gap-1 text-xs font-bold px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                            Approved
                                          </span>
                                        ) : sub ? (
                                          <span
                                            className={`text-xs font-bold px-3 py-1 rounded-full border ${
                                              isChangesReq
                                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                                : 'bg-purple-50 text-purple-800 border-purple-200'
                                            }`}
                                          >
                                            {isChangesReq
                                              ? 'Changes Requested'
                                              : `Under Review (v${sub.version})`}
                                          </span>
                                        ) : (
                                          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                            Not Submitted
                                          </span>
                                        )}

                                        {!isApproved && (
                                          <Button
                                            variant="primary"
                                            size="sm"
                                            icon={isChangesReq ? RotateCcw : Send}
                                            onClick={() => handleOpenTaskSubmit(task)}
                                            className="text-xs py-1"
                                          >
                                            {sub ? 'Resubmit' : 'Submit Work'}
                                          </Button>
                                        )}
                                      </div>
                                    </div>

                                    {task.description && (
                                      <p className="text-xs text-[#475569] leading-relaxed">
                                        {task.description}
                                      </p>
                                    )}

                                    {/* Linked Reference Document if task has one */}
                                    {task.related_resource && (
                                      <div className="p-2.5 rounded-lg bg-white border border-[#E5EBE7] flex items-center justify-between gap-3">
                                        <div className="flex items-center gap-2 min-w-0">
                                          <div className="w-7 h-7 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
                                            <FileText className="w-3.5 h-3.5" />
                                          </div>
                                          <div className="min-w-0">
                                            <span className="text-[10px] font-bold text-indigo-700 uppercase block">
                                              Reference Document
                                            </span>
                                            <span className="text-xs font-bold text-[#172B24] truncate block">
                                              {task.related_resource.title}
                                            </span>
                                          </div>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => handleOpenDocument(task.related_resource)}
                                          className="px-2.5 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold flex items-center gap-1 shrink-0 transition-colors"
                                        >
                                          <Eye className="w-3 h-3" />
                                          <span>Preview Doc</span>
                                        </button>
                                      </div>
                                    )}

                                    {/* Checklist deliverables count */}
                                    {task.checklist && task.checklist.length > 0 && (
                                      <div className="flex items-center gap-1.5 text-xs text-[#64756B]">
                                        <ListChecks className="w-3.5 h-3.5 text-[#2F8052]" />
                                        <span>
                                          {task.checklist.length} Deliverable Milestones
                                        </span>
                                      </div>
                                    )}

                                    {/* Feedback if any */}
                                    {sub?.feedback && (
                                      <div className="p-3 rounded-lg bg-amber-50/60 border border-amber-200 text-xs text-[#172B24] space-y-1">
                                        <strong className="text-amber-800 font-bold block uppercase tracking-wider text-[10px]">
                                          Evaluator Feedback:
                                        </strong>
                                        <p className="text-[#475569]">{sub.feedback}</p>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* ---------------- 4. PHASE CAPSTONE PROJECTS SECTION ---------------- */}
          <div className="space-y-4 pt-4 border-t border-[#E5EBE7]">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-sm font-bold text-[#172B24] uppercase tracking-wider flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#2F8052]" />
                Phase Capstone Projects & Practical Evaluation ({currentPhase.projects?.length || 0})
              </h3>
            </div>

            {currentPhase.projects?.length === 0 ? (
              <div className="p-8 text-center bg-white rounded-2xl border border-[#E5EBE7] space-y-2">
                <Sparkles className="w-8 h-8 text-[#2F8052] mx-auto opacity-60" />
                <h4 className="text-sm font-bold text-[#172B24]">No capstone required for this phase yet</h4>
                <p className="text-xs text-[#64756B]">
                  Practical skills are evaluated through weekly assignments and session labs.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {currentPhase.projects.map((proj) => {
                  const sub = proj.my_submission;
                  const isApproved = sub?.is_approved;
                  const isChangesReq = sub?.status === 'revision_required';

                  return (
                    <div
                      key={proj.id}
                      className="p-5 rounded-2xl bg-white border border-[#E5EBE7] shadow-xs space-y-4 flex flex-col justify-between"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="text-base font-bold text-[#172B24]">{proj.title}</h4>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-800 uppercase">
                                {proj.difficulty}
                              </span>
                            </div>
                            {proj.deadline && (
                              <p className="text-[11px] text-[#64756B] mt-1">
                                Deadline: {new Date(proj.deadline).toLocaleDateString()}
                              </p>
                            )}
                          </div>

                          {/* Submission Status Badge */}
                          {isApproved ? (
                            <span className="flex items-center gap-1 text-xs font-bold px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 shrink-0">
                              <ShieldCheck className="w-4 h-4 text-emerald-600" />
                              Approved
                            </span>
                          ) : sub ? (
                            <span
                              className={`text-xs font-bold px-3 py-1 rounded-full border shrink-0 ${
                                isChangesReq
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-purple-50 text-purple-800 border-purple-200'
                              }`}
                            >
                              {isChangesReq ? 'Revisions Required' : `Submitted (v${sub.version})`}
                            </span>
                          ) : (
                            <span className="text-xs font-bold px-3 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                              Not Started
                            </span>
                          )}
                        </div>

                        {proj.problem_statement && (
                          <p className="text-xs text-[#475569] leading-relaxed">
                            {proj.problem_statement}
                          </p>
                        )}

                        {proj.required_technologies?.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {proj.required_technologies.map((t, idx) => (
                              <span
                                key={idx}
                                className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/20"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Reviewer Feedback / Score */}
                        {sub && (
                          <div className="p-3 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] space-y-1 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-[#172B24]">Evaluation Summary</span>
                              {sub.score !== null && sub.score !== undefined && (
                                <span className="font-bold text-[#2F8052]">{sub.score} / 100</span>
                              )}
                            </div>
                            {sub.feedback && <p className="text-[#475569]">{sub.feedback}</p>}
                          </div>
                        )}
                      </div>

                      {/* Deliverables Action */}
                      <div className="pt-3 border-t border-[#E5EBE7] flex items-center justify-between">
                        {proj.badge_name ? (
                          <span className="flex items-center gap-1 text-xs font-semibold text-purple-700">
                            <Award className="w-3.5 h-3.5 text-purple-600" />
                            Awards: {proj.badge_name}
                          </span>
                        ) : (
                          <span />
                        )}

                        {isApproved ? (
                          <span className="text-xs text-[#2F8052] font-bold">
                            Deliverable Approved & Locked
                          </span>
                        ) : (
                          <Button
                            variant="primary"
                            size="sm"
                            icon={Send}
                            onClick={() => handleOpenProjectSubmit(proj)}
                          >
                            {sub ? 'Resubmit Deliverable' : 'Submit Project'}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------------- 5. IN-APP DOCUMENT PREVIEW MODAL ---------------- */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-[#E5EBE7] max-w-4xl w-[94vw] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            {/* Modal Header & Controls */}
            <div className="p-4 border-b border-[#E5EBE7] flex flex-wrap items-center justify-between gap-3 bg-[#F7FAF8]">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/20">
                  {previewDoc.ext?.toUpperCase() || 'DOCUMENT'}
                </span>
                <h3 className="text-sm font-bold text-[#172B24] truncate" title={previewDoc.title}>
                  {previewDoc.title}
                </h3>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Zoom Controls */}
                <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-[#E5EBE7]">
                  <button
                    type="button"
                    onClick={() => setZoomLevel((z) => Math.max(50, z - 25))}
                    title="Zoom Out"
                    className="p-1 hover:bg-[#F7FAF8] rounded text-[#475569] hover:text-[#172B24]"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] font-mono px-1 text-[#172B24]">{zoomLevel}%</span>
                  <button
                    type="button"
                    onClick={() => setZoomLevel((z) => Math.min(250, z + 25))}
                    title="Zoom In"
                    className="p-1 hover:bg-[#F7FAF8] rounded text-[#475569] hover:text-[#172B24]"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomLevel(100)}
                    title="Reset Zoom"
                    className="text-[10px] px-1.5 py-0.5 hover:bg-[#F7FAF8] rounded text-[#64756B] hover:text-[#172B24]"
                  >
                    Reset
                  </button>
                </div>

                {/* PDF Page Navigation */}
                {previewDoc.ext === 'pdf' && (
                  <div className="flex items-center gap-1.5 bg-white px-2 py-1 rounded-lg border border-[#E5EBE7]">
                    <span className="text-[11px] text-[#64756B]">Page</span>
                    <input
                      type="number"
                      min="1"
                      value={pageNumber}
                      onChange={(e) => setPageNumber(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-10 bg-transparent text-center text-xs text-[#172B24] rounded border border-[#E5EBE7] px-1 py-0.5 outline-hidden"
                    />
                  </div>
                )}

                {/* External tab */}
                <a
                  href={previewDoc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 rounded-lg border border-[#E5EBE7] text-xs font-semibold bg-white hover:bg-[#F7FAF8] flex items-center gap-1 text-[#172B24] transition-colors"
                >
                  <span>New Tab</span>
                  <ExternalLink className="w-3 h-3" />
                </a>

                {/* Download Button */}
                <button
                  type="button"
                  onClick={() => handleDownloadResource(previewDoc.resource)}
                  className="px-3 py-1.5 rounded-lg bg-[#2F8052] hover:bg-[#276B45] text-white text-xs font-bold flex items-center gap-1 shadow-xs transition-colors"
                >
                  <Download className="w-3 h-3" />
                  <span>Download</span>
                </button>

                {/* Close Button */}
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-200 text-[#475569] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Viewer Body */}
            <div className="flex-1 bg-slate-900/5 min-h-[500px] flex items-center justify-center p-2 overflow-auto">
              {['pdf', 'txt', 'md'].includes(previewDoc.ext) ? (
                <iframe
                  src={previewDoc.ext === 'pdf' ? `${previewDoc.url}#page=${pageNumber}&zoom=${zoomLevel}` : previewDoc.url}
                  className="w-full h-[65vh] rounded-xl border-0 bg-white shadow-xs"
                  title={previewDoc.title}
                />
              ) : ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif'].includes(previewDoc.ext) ? (
                <div className="overflow-auto max-h-[68vh] w-full p-4 text-center">
                  <img
                    src={previewDoc.url}
                    alt={previewDoc.title}
                    style={{ transform: `scale(${zoomLevel / 100})`, transformOrigin: 'top center' }}
                    className="max-h-[60vh] mx-auto object-contain transition-transform rounded-lg shadow-xs"
                  />
                </div>
              ) : (
                <div className="text-center p-8 max-w-md space-y-4 bg-white rounded-2xl border border-[#E5EBE7] shadow-sm">
                  <div className="w-14 h-14 rounded-2xl bg-[#E2F2E8] text-[#2F8052] flex items-center justify-center mx-auto">
                    <FileText className="w-7 h-7" />
                  </div>
                  <div>
                    <h4 className="text-base font-bold text-[#172B24]">{previewDoc.title}</h4>
                    <p className="text-xs text-[#64756B] mt-1">
                      This document is in {previewDoc.ext?.toUpperCase() || 'Office'} format. Click below to download or view in your local reader.
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-3 pt-2">
                    <Button
                      variant="primary"
                      size="sm"
                      icon={Download}
                      onClick={() => handleDownloadResource(previewDoc.resource)}
                    >
                      Download Document
                    </Button>
                    <a
                      href={previewDoc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 rounded-lg border border-[#E5EBE7] text-xs font-bold hover:bg-[#F7FAF8] text-[#172B24] flex items-center gap-1.5"
                    >
                      <span>Open in Browser</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-3 border-t border-[#E5EBE7] bg-white flex justify-end">
              <Button variant="secondary" size="sm" onClick={() => setPreviewDoc(null)}>
                Close Preview
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- 6. PROJECT SUBMISSION MODAL ---------------- */}
      {projectToSubmit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-[#E5EBE7] max-w-lg w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-[#172B24]">
              Submit Deliverable: {projectToSubmit.title}
            </h3>

            <p className="text-xs text-[#64756B]">
              Provide links to your public code repository and live deployment. Resubmissions will automatically increment the version while preserving review history.
            </p>

            <form onSubmit={handleSubmitProject} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">
                  GitHub / Git Repository URL *
                </label>
                <div className="relative">
                  <Github className="w-4 h-4 text-[#64756B] absolute left-3 top-2.5" />
                  <input
                    type="url"
                    required
                    placeholder="https://github.com/username/project"
                    value={repoUrl}
                    onChange={(e) => setRepoUrl(e.target.value)}
                    className="w-full text-xs pl-9 pr-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">
                  Live Deployment / Demo URL (Optional)
                </label>
                <div className="relative">
                  <Globe className="w-4 h-4 text-[#64756B] absolute left-3 top-2.5" />
                  <input
                    type="url"
                    placeholder="https://your-demo-app.vercel.app"
                    value={liveUrl}
                    onChange={(e) => setLiveUrl(e.target.value)}
                    className="w-full text-xs pl-9 pr-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">
                  Architecture & Implementation Notes
                </label>
                <textarea
                  rows={3}
                  placeholder="Mention key architecture choices, challenges faced, or verification steps..."
                  value={deliverableText}
                  onChange={(e) => setDeliverableText(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5EBE7]">
                <Button variant="secondary" size="sm" onClick={() => setProjectToSubmit(null)}>
                  Cancel
                </Button>
                <Button variant="primary" size="sm" type="submit" disabled={submittingProject}>
                  {submittingProject ? 'Submitting...' : 'Submit Deliverable'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ---------------- 7. TASK SUBMISSION MODAL ---------------- */}
      {taskToSubmit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-[#E5EBE7] max-w-lg w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-[#172B24]">
              Submit Task: {taskToSubmit.title}
            </h3>

            <form onSubmit={handleSubmitTask} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">
                  GitHub PR / Proof URL
                </label>
                <input
                  type="url"
                  placeholder="https://github.com/..."
                  value={taskEvidenceUrl}
                  onChange={(e) => setTaskEvidenceUrl(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">
                  Attach Evidence File / Screenshot
                </label>
                <input
                  type="file"
                  onChange={(e) => setTaskFile(e.target.files[0])}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8]"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#172B24] block mb-1">
                  Student Implementation Notes
                </label>
                <textarea
                  rows={3}
                  placeholder="Summarize your solution..."
                  value={taskNotes}
                  onChange={(e) => setTaskNotes(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5EBE7]">
                <Button variant="secondary" size="sm" onClick={() => setTaskToSubmit(null)}>
                  Cancel
                </Button>
                <Button variant="primary" size="sm" type="submit" disabled={submittingTask}>
                  {submittingTask ? 'Submitting...' : 'Submit Evidence'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentJourneyView;
