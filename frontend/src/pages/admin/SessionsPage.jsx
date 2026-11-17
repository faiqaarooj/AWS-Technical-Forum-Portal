import React, { useState, useEffect } from 'react';
import { sessionsAPI, sessionResourcesAPI, domainsAPI, tasksAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import Input, { Textarea } from '../../components/common/Input';
import { Card, CardHeader } from '../../components/common/Card';
import { Modal, LoadingSpinner } from '../../components/common/StatCard';
import {
  Calendar,
  Clock,
  Video,
  BookOpen,
  CheckCircle2,
  Edit,
  Plus,
  Trash2,
  ExternalLink,
  Layers,
  Sparkles,
  FileText,
  File,
  Download,
  Upload,
  Eye,
  Link as LinkIcon,
  RefreshCw,
  AlertCircle,
  Check,
  ZoomIn,
  ZoomOut,
  CheckSquare,
  ArrowUp,
  ArrowDown,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';

const formatBytes = (bytes) => {
  if (!bytes || bytes === 0) return '0 B';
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

export const SessionsPage = () => {
  const { currentDomain, domains, selectDomain } = useDomain();
  const { isAdmin } = useAuth();

  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);

  // Edit / Create Modal
  const [editingSession, setEditingSession] = useState(null);
  const [sessionNumber, setSessionNumber] = useState(1);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [meetingLink, setMeetingLink] = useState('');
  const [objectives, setObjectives] = useState('');
  const [isPublished, setIsPublished] = useState(true);
  const [saveLoading, setSaveLoading] = useState(false);

  // Resource Management Modal
  const [resourceModal, setResourceModal] = useState({
    isOpen: false,
    session: null,
    resource: null,
    mode: 'add', // 'add' | 'edit' | 'replace'
  });
  const [resTab, setResTab] = useState('document'); // 'document' | 'link'
  const [resTitle, setResTitle] = useState('');
  const [resDescription, setResDescription] = useState('');
  const [resUrl, setResUrl] = useState('');
  const [resFile, setResFile] = useState(null);
  const [resIsMandatory, setResIsMandatory] = useState(false);
  const [resStatus, setResStatus] = useState('published');
  const [resTargetSessionId, setResTargetSessionId] = useState('');
  const [resSubmitting, setResSubmitting] = useState(false);

  // Document Preview Modal State (with Zoom, Scroll & Page Controls)
  const [previewDoc, setPreviewDoc] = useState(null);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [pageNumber, setPageNumber] = useState(1);

  // Session Tasks State
  const [tasks, setTasks] = useState([]);
  const [taskModal, setTaskModal] = useState({
    isOpen: false,
    session: null,
    task: null,
    mode: 'create', // 'create' | 'edit'
  });
  const [taskTitle, setTaskTitle] = useState('');
  const [taskInstructions, setTaskInstructions] = useState('');
  const [taskDeliverables, setTaskDeliverables] = useState([]);
  const [newDeliverableText, setNewDeliverableText] = useState('');
  const [taskSubmissionFormat, setTaskSubmissionFormat] = useState('github_or_link');
  const [taskDeadline, setTaskDeadline] = useState('');
  const [taskIsMandatory, setTaskIsMandatory] = useState(true);
  const [taskIsPublished, setTaskIsPublished] = useState(true);
  const [taskPriority, setTaskPriority] = useState('medium');
  const [taskRelatedResourceId, setTaskRelatedResourceId] = useState('');
  const [taskTargetSessionId, setTaskTargetSessionId] = useState('');
  const [taskSubmitting, setTaskSubmitting] = useState(false);

  const fetchSessions = async () => {
    if (!currentDomain) return;
    setLoading(true);
    try {
      const [sessRes, tasksRes] = await Promise.all([
        sessionsAPI.list({ domain_id: currentDomain.id }),
        tasksAPI.list({ domain_id: currentDomain.id }).catch(() => ({ data: { items: [] } })),
      ]);
      setSessions(sessRes.data.items || []);
      setTasks(tasksRes.data.items || []);
    } catch {
      toast.error('Failed to load learning sessions and tasks');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSessions();
  }, [currentDomain]);

  const handleOpenEdit = (session) => {
    setEditingSession(session);
    setSessionNumber(session.session_number);
    setTitle(session.title);
    setDescription(session.description || '');
    setScheduledAt(session.scheduled_at ? session.scheduled_at.slice(0, 16) : '');
    setMeetingLink(session.meeting_link || '');

    let objStr = '';
    if (session.objectives_text) {
      objStr = session.objectives_text;
    } else if (Array.isArray(session.objectives)) {
      objStr = session.objectives.join('\n');
    } else if (typeof session.objectives === 'string') {
      objStr = session.objectives;
    }
    setObjectives(objStr);

    let resStr = '';
    if (Array.isArray(session.resources)) {
      resStr = session.resources
        .filter((r) => r.type === 'link' || (!r.type && r.url))
        .map((r) => `${r.title || 'Resource'} | ${r.url || ''}`)
        .join('\n');
    }
    setResources(resStr);
    setIsPublished(session.is_published !== false);
  };

  const handleOpenNew = (suggestedNum) => {
    const existingNums = sessions.map((s) => s.session_number);
    let num = suggestedNum;
    if (!num || existingNums.includes(num)) {
      num = 1;
      while (existingNums.includes(num)) {
        num += 1;
      }
    }
    setEditingSession({ id: null });
    setSessionNumber(num);
    setTitle(`Week 1: Session ${num}`);
    setDescription('');
    setScheduledAt('');
    setMeetingLink('');
    setObjectives('');
    setResources('');
    setIsPublished(true);
  };

  const handleSaveSession = async (e) => {
    e.preventDefault();
    if (!currentDomain) {
      toast.error('Please select a domain track first.');
      return;
    }

    setSaveLoading(true);
    const parsedObjectives = objectives
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const parsedResources = resources
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split('|').map((p) => p.trim());
        return {
          title: parts[0] || 'Resource',
          url: parts[1] || parts[0],
        };
      });

    // Safeguard: Preserve existing document resources on session edit
    const existingDocResources = (editingSession?.resources || []).filter(
      (r) => r.type === 'document' || r.stored_path
    );
    const combinedResources = [...existingDocResources, ...parsedResources];

    const payload = {
      domain_id: currentDomain.id,
      phase_number: 1,
      week_number: 1,
      session_number: sessionNumber,
      title,
      description,
      scheduled_at: scheduledAt ? new Date(scheduledAt).toISOString() : new Date().toISOString(),
      meeting_link: meetingLink,
      objectives: parsedObjectives,
      resources: editingSession?.id ? combinedResources : parsedResources,
      is_published: isPublished,
    };

    try {
      if (editingSession.id) {
        await sessionsAPI.update(editingSession.id, payload);
        toast.success(`Session ${sessionNumber} updated!`);
      } else {
        await sessionsAPI.create(payload);
        toast.success(`Session ${sessionNumber} created!`);
      }
      setEditingSession(null);
      fetchSessions();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save session');
    } finally {
      setSaveLoading(false);
    }
  };

  const handleDelete = async (sessionId) => {
    if (!window.confirm('Are you sure you want to delete this session?')) return;
    try {
      await sessionsAPI.delete(sessionId);
      toast.success('Session deleted');
      fetchSessions();
    } catch (err) {
      toast.error('Failed to delete session');
    }
  };

  // =========================================================================
  // RESOURCE MANAGEMENT HANDLERS
  // =========================================================================

  const handleOpenAddResource = (session) => {
    setResourceModal({
      isOpen: true,
      session,
      resource: null,
      mode: 'add',
    });
    setResTab('document');
    setResTitle('');
    setResDescription('');
    setResUrl('');
    setResFile(null);
    setResIsMandatory(false);
    setResStatus('published');
    setResTargetSessionId(session ? String(session.id) : (sessions[0]?.id ? String(sessions[0].id) : ''));
  };

  const handleOpenEditResource = (session, resource) => {
    setResourceModal({
      isOpen: true,
      session,
      resource,
      mode: 'edit',
    });
    setResTab(resource.type === 'link' ? 'link' : 'document');
    setResTitle(resource.title || '');
    setResDescription(resource.description || '');
    setResUrl(resource.url || '');
    setResFile(null);
    setResIsMandatory(Boolean(resource.is_mandatory));
    setResStatus(resource.status || (resource.is_published ? 'published' : 'draft'));
    setResTargetSessionId(session ? String(session.id) : '');
  };

  const handleOpenReplaceFile = (session, resource) => {
    setResourceModal({
      isOpen: true,
      session,
      resource,
      mode: 'replace',
    });
    setResFile(null);
  };

  const handleSaveResource = async (e) => {
    e.preventDefault();
    const { session, resource, mode } = resourceModal;
    if (!session) return;

    const targetSessId = resTargetSessionId ? Number(resTargetSessionId) : session.id;

    setResSubmitting(true);
    try {
      if (mode === 'replace') {
        if (!resFile) {
          toast.error('Please choose a file to replace.');
          return;
        }
        const fd = new FormData();
        fd.append('file', resFile);
        await sessionResourcesAPI.replaceFile(session.id, resource.id, fd);
        toast.success('Document file replaced successfully!');
      } else if (mode === 'edit') {
        await sessionResourcesAPI.update(session.id, resource.id, {
          title: resTitle.trim(),
          description: resDescription.trim(),
          url: resTab === 'link' ? resUrl.trim() : undefined,
          is_mandatory: resIsMandatory,
          status: resStatus,
          target_session_id: targetSessId,
        });
        toast.success('Resource updated and assigned successfully!');
      } else {
        // Add new resource to target session
        if (resTab === 'document') {
          if (!resFile) {
            toast.error('Please select a file to upload.');
            return;
          }
          const fd = new FormData();
          fd.append('file', resFile);
          fd.append('title', resTitle.trim() || resFile.name);
          if (resDescription.trim()) fd.append('description', resDescription.trim());
          fd.append('is_mandatory', resIsMandatory ? 'true' : 'false');
          fd.append('status', resStatus);

          await sessionResourcesAPI.upload(targetSessId, fd);
          toast.success('Document uploaded and assigned to session!');
        } else {
          if (!resUrl.trim()) {
            toast.error('Please enter a valid URL.');
            return;
          }
          await sessionResourcesAPI.createLink(targetSessId, {
            title: resTitle.trim() || 'Resource Link',
            url: resUrl.trim(),
            description: resDescription.trim(),
            is_mandatory: resIsMandatory,
            status: resStatus,
          });
          toast.success('Resource link added to session!');
        }
      }

      setResourceModal({ isOpen: false, session: null, resource: null, mode: 'add' });
      fetchSessions();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save resource');
    } finally {
      setResSubmitting(false);
    }
  };

  const handleDeleteResource = async (session, resourceId) => {
    if (!window.confirm('Are you sure you want to remove this resource?')) return;
    try {
      await sessionResourcesAPI.delete(session.id, resourceId);
      toast.success('Resource removed');
      fetchSessions();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to remove resource');
    }
  };

  const handleToggleResourceStatus = async (session, resource) => {
    const nextStatus = resource.status === 'published' ? 'draft' : 'published';
    try {
      await sessionResourcesAPI.update(session.id, resource.id, { status: nextStatus });
      toast.success(`Resource marked as ${nextStatus}!`);
      fetchSessions();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update status');
    }
  };

  const handleDownloadResource = async (session, resource) => {
    try {
      toast.loading('Downloading document...', { id: 'download' });
      await sessionResourcesAPI.downloadFile(session.id, resource.id, resource.filename || resource.title);
      toast.success('Download complete!', { id: 'download' });
    } catch (err) {
      toast.error('Download failed. Ensure you have proper permissions.', { id: 'download' });
    }
  };

  const handlePreviewDocument = (session, resource) => {
    const fileUrl = sessionResourcesAPI.getFileUrl(session.id, resource.id, false);
    const filename = resource.filename || resource.original_name || resource.title || '';
    const ext = filename.split('.').pop()?.toLowerCase();
    setPreviewDoc({
      session,
      resource,
      url: fileUrl,
      ext,
      filename,
    });
    setZoomLevel(100);
    setPageNumber(1);
  };

  // =========================================================================
  // MANUAL TASK MANAGEMENT HANDLERS (ZERO AI / NO AUTO-GENERATION)
  // =========================================================================

  const handleOpenCreateTask = (session) => {
    setTaskModal({
      isOpen: true,
      session,
      task: null,
      mode: 'create',
    });
    setTaskTitle('');
    setTaskInstructions('');
    setTaskDeliverables([]);
    setNewDeliverableText('');
    setTaskSubmissionFormat('github_or_link');
    setTaskDeadline('');
    setTaskIsMandatory(true);
    setTaskIsPublished(true);
    setTaskPriority('medium');
    setTaskRelatedResourceId('');
    setTaskTargetSessionId(session ? String(session.id) : (sessions[0]?.id ? String(sessions[0].id) : ''));
  };

  const handleOpenEditTask = (session, task) => {
    setTaskModal({
      isOpen: true,
      session,
      task,
      mode: 'edit',
    });
    setTaskTitle(task.title || '');
    setTaskInstructions(task.description || '');
    setTaskDeliverables(task.checklist || []);
    setNewDeliverableText('');
    setTaskSubmissionFormat(task.submission_format || 'github_or_link');
    setTaskDeadline(task.deadline ? task.deadline.slice(0, 16) : '');
    setTaskIsMandatory(task.is_mandatory !== false);
    setTaskIsPublished(task.is_published !== false);
    setTaskPriority(task.priority || 'medium');
    setTaskRelatedResourceId(task.related_resource_id || '');
    setTaskTargetSessionId(task.session_id ? String(task.session_id) : (session ? String(session.id) : ''));
  };

  const handleAddDeliverable = () => {
    if (!newDeliverableText.trim()) return;
    const newItem = {
      id: Date.now(),
      text: newDeliverableText.trim(),
      completed: false,
    };
    setTaskDeliverables((prev) => [...prev, newItem]);
    setNewDeliverableText('');
  };

  const handleRemoveDeliverable = (id) => {
    setTaskDeliverables((prev) => prev.filter((d) => d.id !== id));
  };

  const handleSaveTask = async (e) => {
    e.preventDefault();
    if (!taskTitle.trim()) {
      toast.error('Task title is required.');
      return;
    }
    const targetSessId = taskTargetSessionId ? Number(taskTargetSessionId) : (taskModal.session?.id || null);
    const targetSess = sessions.find((s) => s.id === targetSessId);

    const payload = {
      title: taskTitle.trim(),
      description: taskInstructions.trim(),
      checklist: taskDeliverables,
      submission_format: taskSubmissionFormat,
      deadline: taskDeadline ? new Date(taskDeadline).toISOString() : null,
      is_mandatory: taskIsMandatory,
      is_published: taskIsPublished,
      priority: taskPriority,
      related_resource_id: taskRelatedResourceId || null,
      session_id: targetSessId,
      domain_id: currentDomain?.id,
      phase_number: targetSess?.phase_number || 1,
      week_number: targetSess?.week_number || 1,
      assignment_type: 'all',
    };

    setTaskSubmitting(true);
    try {
      if (taskModal.mode === 'edit' && taskModal.task) {
        await tasksAPI.update(taskModal.task.id, payload);
        toast.success('Task updated successfully!');
      } else {
        await tasksAPI.create(payload);
        toast.success('Manual task created and assigned to session!');
      }
      setTaskModal({ isOpen: false, session: null, task: null, mode: 'create' });
      fetchSessions();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save task');
    } finally {
      setTaskSubmitting(false);
    }
  };

  const handleToggleTaskPublish = async (task) => {
    try {
      const nextPublished = !task.is_published;
      await tasksAPI.update(task.id, { is_published: nextPublished });
      toast.success(nextPublished ? 'Task published to students' : 'Task moved to draft');
      fetchSessions();
    } catch {
      toast.error('Failed to update task publication status');
    }
  };

  const handleReorderTask = async (session, taskId, direction) => {
    const sessionTasks = (tasks || []).filter((t) => t.session_id === session.id);
    const idx = sessionTasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= sessionTasks.length) return;

    // Swap order_index
    const reordered = [...sessionTasks];
    const temp = reordered[idx];
    reordered[idx] = reordered[targetIdx];
    reordered[targetIdx] = temp;

    const payload = reordered.map((t, i) => ({ id: t.id, order_index: i }));
    try {
      await tasksAPI.reorder(payload);
      toast.success('Tasks reordered');
      fetchSessions();
    } catch {
      toast.error('Failed to reorder tasks');
    }
  };

  const handleDeleteTask = async (taskId) => {
    if (!window.confirm('Are you sure you want to delete this task?')) return;
    try {
      await tasksAPI.delete(taskId);
      toast.success('Task deleted successfully');
      fetchSessions();
    } catch {
      toast.error('Failed to delete task');
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F7FAF8] min-h-screen text-[#172B24]">
      <TopBar
        title="Week 1 Learning Sessions"
        subtitle="Schedule and publish Session 1 & Session 2 practical lectures, resources, and live meeting links."
        actions={
          <div className="flex items-center gap-2">
            <select
              value={currentDomain?.id || ''}
              onChange={(e) => {
                const dom = domains.find((d) => d.id === Number(e.target.value));
                if (dom) selectDomain(dom);
              }}
              className="bg-white border border-[#E5EBE7] text-xs font-semibold text-[#172B24] rounded-lg px-3 py-1.5 focus:outline-none focus:border-[#2F8052]"
            >
              {!currentDomain && <option value="">Select Track...</option>}
              {domains.map((dom) => (
                <option key={dom.id} value={dom.id}>
                  {dom.name} Track
                </option>
              ))}
            </select>

            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={() => handleOpenNew()}
            >
              Add Session
            </Button>
          </div>
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl">
        <div className="p-4 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-color)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#E2F2E8] border border-[#2F8052]/30 text-[#2F8052] flex items-center justify-center font-bold">
              W1
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Phase 1 — Week 1 Program Structure</h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Week 1 consists of 2 dedicated live technical sessions for {currentDomain?.name}.
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
            Phase 1 Active
          </span>
        </div>

        {loading ? (
          <div className="p-12 flex justify-center">
            <LoadingSpinner text="Loading sessions..." />
          </div>
        ) : sessions.length === 0 ? (
          <div className="p-12 text-center text-[var(--text-secondary)] bg-[var(--surface-card)] rounded-2xl border border-[var(--border-color)]">
            <Calendar className="w-10 h-10 text-[#64748b] mx-auto mb-2" />
            <p className="text-sm font-medium text-[var(--text-primary)]">No sessions found for Week 1</p>
            <p className="text-xs text-[var(--text-secondary)] mt-1 mb-4">
              Click Add Session to schedule Session 1 and Session 2.
            </p>
            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={() => handleOpenNew(1)}
            >
              Create Session 1
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {sessions.map((sess) => {
              const sessionTasks = (tasks || []).filter((t) => t.session_id === sess.id);
              return (
              <Card key={sess.id} className="p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#f4c453]/10 border border-[#f4c453]/30 text-[#f4c453]">
                      Session 0{sess.session_number}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {sess.is_published ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-semibold">
                          Published
                        </span>
                      ) : (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 font-semibold">
                          Draft
                        </span>
                      )}
                    </div>
                  </div>

                  <h3 className="text-base font-bold text-[var(--text-primary)] mb-2">{sess.title}</h3>
                  <p className="text-xs text-[var(--text-secondary)] mb-4 leading-relaxed">{sess.description}</p>

                  <div className="space-y-2 text-xs text-[var(--text-primary)] bg-[var(--surface-secondary)] p-3 rounded-xl border border-[var(--border-color)] mb-4">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#f4c453]" />
                      <span>
                        {sess.scheduled_at
                          ? new Date(sess.scheduled_at).toLocaleString([], {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })
                          : 'TBD'}
                      </span>
                    </div>

                    {sess.meeting_link && (
                      <div className="flex items-center gap-2">
                        <Video className="w-4 h-4 text-emerald-400" />
                        <a
                          href={sess.meeting_link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-400 hover:underline truncate"
                        >
                          {sess.meeting_link}
                        </a>
                      </div>
                    )}
                  </div>

                  {(() => {
                    const objList = Array.isArray(sess.objectives)
                      ? sess.objectives
                      : typeof sess.objectives === 'string'
                        ? sess.objectives.split('\n').map((s) => s.trim()).filter(Boolean)
                        : [];
                    if (objList.length === 0) return null;
                    return (
                      <div className="mb-4">
                        <h4 className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                          Learning Objectives
                        </h4>
                        <ul className="space-y-1">
                          {objList.map((obj, i) => (
                            <li key={i} className="text-xs text-[var(--text-primary)] flex items-start gap-2">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#f4c453] shrink-0 mt-0.5" />
                              <span>{obj}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })()}

                  {/* LEARNING DOCUMENTS & RESOURCES SECTION */}
                  <div className="pt-3 border-t border-[var(--border-color)]">
                    <div className="flex items-center justify-between mb-2.5">
                      <h4 className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-[#f4c453]" />
                        <span>Documents & Resources ({sess.resources?.length || 0})</span>
                      </h4>
                      <button
                        onClick={() => handleOpenAddResource(sess)}
                        className="text-[11px] text-[#f4c453] hover:underline font-semibold flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add Resource</span>
                      </button>
                    </div>

                    {sess.resources && sess.resources.length > 0 ? (
                      <div className="space-y-2">
                        {sess.resources.map((res, i) => {
                          const badge = getFileTypeBadge(res);
                          const BadgeIcon = badge.icon;
                          const isDraft = res.status === 'draft';
                          const isMandatory = res.is_mandatory;

                          return (
                            <div
                              key={res.id || i}
                              className={`p-2.5 rounded-xl border text-xs transition-all ${
                                isDraft
                                  ? 'bg-amber-500/5 border-amber-500/20 text-[#cbd5e1]'
                                  : 'bg-[var(--surface-secondary)] border-[var(--border-color)] text-[var(--text-primary)]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2 min-w-0">
                                  <div className={`p-1.5 rounded-lg border shrink-0 mt-0.5 ${badge.color}`}>
                                    <BadgeIcon className="w-3.5 h-3.5" />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-semibold text-white truncate max-w-[200px]" title={res.title}>
                                        {res.title}
                                      </span>
                                      {isMandatory && (
                                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-400 border border-amber-500/40">
                                          Mandatory
                                        </span>
                                      )}
                                      <span
                                        className={`text-[9px] font-semibold px-1.5 py-0.2 rounded-full border ${
                                          isDraft
                                            ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                                            : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                        }`}
                                      >
                                        {isDraft ? 'Draft' : 'Published'}
                                      </span>
                                    </div>

                                    {res.description && (
                                      <p className="text-[11px] text-[#94a3b8] mt-0.5 line-clamp-1">
                                        {res.description}
                                      </p>
                                    )}

                                    {res.type === 'document' && res.filename && (
                                      <p className="text-[10px] text-[#64748b] mt-0.5">
                                        {res.filename} {res.file_size ? `• ${formatBytes(res.file_size)}` : ''}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {/* Resource Action Icons */}
                                <div className="flex items-center gap-1 shrink-0">
                                  {res.type === 'document' ? (
                                    <>
                                      <button
                                        onClick={() => handlePreviewDocument(sess, res)}
                                        title="Preview Document with Zoom & Page Navigation"
                                        className="p-1 rounded hover:bg-white/10 text-[#94a3b8] hover:text-[#f4c453] transition-colors"
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        onClick={() => handleDownloadResource(sess, res)}
                                        title="Download File"
                                        className="p-1 rounded hover:bg-white/10 text-[#94a3b8] hover:text-emerald-400 transition-colors"
                                      >
                                        <Download className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        onClick={() => handleOpenReplaceFile(sess, res)}
                                        title="Replace Document File"
                                        className="p-1 rounded hover:bg-white/10 text-[#94a3b8] hover:text-blue-400 transition-colors"
                                      >
                                        <RefreshCw className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  ) : (
                                    <a
                                      href={res.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Open External URL"
                                      className="p-1 rounded hover:bg-white/10 text-[#94a3b8] hover:text-[#f4c453] transition-colors"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  )}

                                  <button
                                    onClick={() => handleToggleResourceStatus(sess, res)}
                                    title={isDraft ? 'Publish to Students' : 'Move to Draft'}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                      isDraft
                                        ? 'border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10'
                                        : 'border-amber-500/40 text-amber-400 hover:bg-amber-500/10'
                                    }`}
                                  >
                                    {isDraft ? 'Publish' : 'Draft'}
                                  </button>

                                  <button
                                    onClick={() => handleOpenEditResource(sess, res)}
                                    title="Edit Resource"
                                    className="p-1 rounded hover:bg-white/10 text-[#94a3b8] hover:text-white transition-colors"
                                  >
                                    <Edit className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    onClick={() => handleDeleteResource(sess, res.id)}
                                    title="Delete Resource"
                                    className="p-1 rounded hover:bg-white/10 text-rose-400 hover:text-rose-300 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-center py-4 px-3 rounded-xl border border-dashed border-[var(--border-color)] bg-black/10">
                        <FileText className="w-6 h-6 text-[#64748b] mx-auto mb-1 opacity-60" />
                        <p className="text-xs text-[#94a3b8]">No documents or links added yet.</p>
                        <button
                          onClick={() => handleOpenAddResource(sess)}
                          className="mt-2 text-xs font-semibold text-[#f4c453] hover:underline inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Upload first document or link</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Tasks & Assignments Section */}
                  <div className="pt-4 border-t border-[#1f2d48]/80">
                    <div className="flex items-center justify-between mb-2.5">
                      <div className="flex items-center gap-1.5">
                        <CheckSquare className="w-3.5 h-3.5 text-[#f4c453]" />
                        <span className="text-xs font-bold text-white uppercase tracking-wider">
                          Tasks & Deliverables
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.2 rounded-full bg-white/10 text-white/80">
                          {sessionTasks.length}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleOpenCreateTask(sess)}
                        className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-400 border border-indigo-500/30 flex items-center gap-1 transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Create Task</span>
                      </button>
                    </div>

                    {sessionTasks.length > 0 ? (
                      <div className="space-y-2">
                        {sessionTasks.map((task, taskIdx) => {
                          const isDraft = !task.is_published;
                          const relatedResource = (sess.resources || []).find((r) => r.id === task.related_resource_id);
                          return (
                            <div
                              key={task.id}
                              className={`p-3 rounded-xl border text-xs transition-all ${
                                isDraft
                                  ? 'bg-amber-500/5 border-amber-500/20 text-[#cbd5e1]'
                                  : 'bg-[var(--surface-secondary)] border-[var(--border-color)] text-[var(--text-primary)]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="space-y-1 min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold text-white truncate max-w-[200px]" title={task.title}>
                                      {task.title}
                                    </span>
                                    {task.is_mandatory ? (
                                      <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-400 border border-amber-500/40">
                                        Mandatory
                                      </span>
                                    ) : (
                                      <span className="text-[9px] font-medium px-1.5 py-0.2 rounded border text-slate-400">
                                        Optional
                                      </span>
                                    )}
                                    <span
                                      className={`text-[9px] font-semibold px-1.5 py-0.2 rounded-full border ${
                                        isDraft
                                          ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                                          : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                      }`}
                                    >
                                      {isDraft ? 'Draft' : 'Published'}
                                    </span>
                                    <span className="text-[9px] font-medium px-1.5 py-0.2 rounded bg-purple-500/15 text-purple-400 border border-purple-500/30">
                                      {task.submission_format?.replace('_', ' ')}
                                    </span>
                                  </div>

                                  {task.description && (
                                    <p className="text-[11px] text-[#94a3b8] line-clamp-1">{task.description}</p>
                                  )}

                                  {relatedResource && (
                                    <div className="flex items-center gap-1.5 pt-0.5">
                                      <span className="text-[10px] text-indigo-400 font-semibold inline-flex items-center gap-1">
                                        <FileText className="w-3 h-3" />
                                        Ref: {relatedResource.title}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handlePreviewDocument(sess, relatedResource)}
                                        className="text-[10px] text-indigo-300 underline hover:text-white"
                                      >
                                        Preview Doc
                                      </button>
                                    </div>
                                  )}

                                  {task.checklist && task.checklist.length > 0 && (
                                    <p className="text-[10px] text-[#64748b]">
                                      {task.checklist.length} deliverable{task.checklist.length === 1 ? '' : 's'}
                                    </p>
                                  )}
                                </div>

                                {/* Task Action Buttons */}
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleReorderTask(sess, task.id, 'up')}
                                    disabled={taskIdx === 0}
                                    title="Move Up"
                                    className="p-1 rounded hover:bg-white/10 text-[#94a3b8] hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleReorderTask(sess, task.id, 'down')}
                                    disabled={taskIdx === sessionTasks.length - 1}
                                    title="Move Down"
                                    className="p-1 rounded hover:bg-white/10 text-[#94a3b8] hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleToggleTaskPublish(task)}
                                    title={isDraft ? 'Publish Task' : 'Move to Draft'}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                      isDraft
                                        ? 'border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10'
                                        : 'border-amber-500/40 text-amber-400 hover:bg-amber-500/10'
                                    }`}
                                  >
                                    {isDraft ? 'Publish' : 'Draft'}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditTask(sess, task)}
                                    title="Edit Task"
                                    className="p-1 rounded hover:bg-white/10 text-[#94a3b8] hover:text-[#f4c453] transition-colors"
                                  >
                                    <Edit className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTask(task.id)}
                                    title="Delete Task"
                                    className="p-1 rounded hover:bg-white/10 text-rose-400 hover:text-rose-300 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-center py-3 px-3 rounded-xl border border-dashed border-[var(--border-color)] bg-black/10">
                        <p className="text-xs text-[#94a3b8]">No tasks created for this session yet.</p>
                        <button
                          type="button"
                          onClick={() => handleOpenCreateTask(sess)}
                          className="mt-1.5 text-xs font-semibold text-indigo-400 hover:underline inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Create manual task for Session 0{sess.session_number}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-[#1f2d48] flex items-center justify-between">
                  <span className="text-[11px] text-[#64748b]">Phase 1 • Week 1</span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={Edit}
                      onClick={() => handleOpenEdit(sess)}
                      className="text-xs text-white hover:text-[#f4c453]"
                    >
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={Trash2}
                      onClick={() => handleDelete(sess.id)}
                      className="text-xs text-rose-400 hover:text-rose-300"
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              </Card>
            ); })}
          </div>
        )}
      </div>

      {/* Edit / Create Session Modal */}
      <Modal
        isOpen={Boolean(editingSession)}
        onClose={() => setEditingSession(null)}
        title={editingSession?.id ? `Edit Session 0${sessionNumber}` : `Create Session 0${sessionNumber}`}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveSession} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Session Number *"
              type="number"
              min="1"
              value={sessionNumber}
              onChange={(e) => setSessionNumber(Number(e.target.value))}
              required
            />
            <Input
              label="Scheduled Date & Time *"
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              required
            />
          </div>

          <Input
            label="Session Title *"
            placeholder="e.g. Modern Full-Stack Architecture & React Setup"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />

          <Textarea
            label="Description *"
            placeholder="Overview of topics and practical demonstrations..."
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
          />

          <Input
            label="Meeting URL (Google Meet / Zoom / Discord)"
            type="url"
            placeholder="https://meet.google.com/abc-defg-hij"
            value={meetingLink}
            onChange={(e) => setMeetingLink(e.target.value)}
          />

          <Textarea
            label="Learning Objectives (One per line)"
            placeholder="Understand component lifecycles&#10;Implement REST client with axios&#10;Configure environment variables"
            rows={3}
            value={objectives}
            onChange={(e) => setObjectives(e.target.value)}
          />

          <Textarea
            label="Learning Resources (Format: Title | URL, one per line)"
            placeholder="Official React Docs | https://react.dev&#10;GitHub Repo Template | https://github.com/..."
            rows={2}
            value={resources}
            onChange={(e) => setResources(e.target.value)}
          />

          <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={isPublished}
              onChange={(e) => setIsPublished(e.target.checked)}
              className="rounded border-[#334155] text-[#f4c453] focus:ring-0"
            />
            <span>Publish session immediately (visible on Student Journey)</span>
          </label>

          <div className="flex justify-end gap-2 pt-3">
            <Button variant="ghost" onClick={() => setEditingSession(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={saveLoading}
            >
              Save Session
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Resource Modal */}
      <Modal
        isOpen={resourceModal.isOpen}
        onClose={() => setResourceModal({ isOpen: false, session: null, resource: null, mode: 'add' })}
        title={
          resourceModal.mode === 'replace'
            ? `Replace Document: ${resourceModal.resource?.title || 'Resource'}`
            : resourceModal.mode === 'edit'
            ? `Edit Resource: ${resourceModal.resource?.title || 'Resource'}`
            : `Add Resource to Session 0${resourceModal.session?.session_number || 1}`
        }
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveResource} className="space-y-4">
          {resourceModal.mode === 'replace' ? (
            <div className="space-y-3">
              <p className="text-xs text-[#94a3b8]">
                Select a new document (PDF, DOCX, PPTX) to replace the current file. Existing title, permissions, and progress will be preserved.
              </p>
              <div className="p-4 rounded-xl border border-dashed border-[#334155] bg-black/20 text-center">
                <input
                  type="file"
                  id="replace-file-input"
                  onChange={(e) => setResFile(e.target.files[0] || null)}
                  className="hidden"
                  accept=".pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.txt,.md,.zip,.png,.jpg,.jpeg,.webp"
                  required
                />
                <label htmlFor="replace-file-input" className="cursor-pointer block">
                  <Upload className="w-8 h-8 text-[#f4c453] mx-auto mb-2" />
                  <span className="text-xs font-semibold text-white block">
                    {resFile ? resFile.name : 'Click to choose replacement file'}
                  </span>
                  <span className="text-[10px] text-[#64748b] block mt-1">
                    {resFile ? formatBytes(resFile.size) : 'PDF, DOCX, PPTX up to 50 MB'}
                  </span>
                </label>
              </div>
            </div>
          ) : (
            <>
              {resourceModal.mode === 'add' && (
                <div className="flex p-1 rounded-xl bg-black/30 border border-[#1f2d48]">
                  <button
                    type="button"
                    onClick={() => setResTab('document')}
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all ${
                      resTab === 'document' ? 'bg-[#f4c453] text-black shadow-sm' : 'text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Upload Document</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setResTab('link')}
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all ${
                      resTab === 'link' ? 'bg-[#f4c453] text-black shadow-sm' : 'text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    <LinkIcon className="w-3.5 h-3.5" />
                    <span>External URL</span>
                  </button>
                </div>
              )}

              {resTab === 'document' && resourceModal.mode === 'add' && (
                <div>
                  <label className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                    Select Document *
                  </label>
                  <div className="p-4 rounded-xl border border-dashed border-[#334155] bg-black/20 text-center">
                    <input
                      type="file"
                      id="doc-file-input"
                      onChange={(e) => {
                        const file = e.target.files[0] || null;
                        setResFile(file);
                        if (file && !resTitle) {
                          setResTitle(file.name.replace(/\.[^/.]+$/, ''));
                        }
                      }}
                      className="hidden"
                      accept=".pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.txt,.md,.zip,.png,.jpg,.jpeg,.webp"
                      required={resourceModal.mode === 'add'}
                    />
                    <label htmlFor="doc-file-input" className="cursor-pointer block">
                      <Upload className="w-8 h-8 text-[#f4c453] mx-auto mb-2" />
                      <span className="text-xs font-semibold text-white block">
                        {resFile ? resFile.name : 'Click to choose file from computer'}
                      </span>
                      <span className="text-[10px] text-[#64748b] block mt-1">
                        {resFile ? formatBytes(resFile.size) : 'PDF, DOCX, PPTX, XLSX up to 50 MB'}
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {resTab === 'link' && (
                <Input
                  label="Resource URL *"
                  type="url"
                  placeholder="https://aws.amazon.com/whitepapers/..."
                  value={resUrl}
                  onChange={(e) => setResUrl(e.target.value)}
                  required
                />
              )}

              <Input
                label="Resource Title *"
                placeholder="e.g. AWS Cloud Architecture Blueprint"
                value={resTitle}
                onChange={(e) => setResTitle(e.target.value)}
                required
              />

              <Textarea
                label="Description (Optional)"
                placeholder="Brief explanation of topics covered and relevance..."
                rows={2}
                value={resDescription}
                onChange={(e) => setResDescription(e.target.value)}
              />

              {/* Target Session Assignment */}
              <div>
                <label className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                  Assign to Session *
                </label>
                <select
                  value={resTargetSessionId}
                  onChange={(e) => setResTargetSessionId(e.target.value)}
                  className="w-full bg-[#0b1120] text-xs font-semibold text-white rounded-xl p-2.5 border border-[#334155] focus:outline-none focus:border-[#f4c453]"
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      Session 0{s.session_number}: {s.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs text-white cursor-pointer bg-black/20 p-2.5 rounded-xl border border-[#1f2d48]">
                  <input
                    type="checkbox"
                    checked={resIsMandatory}
                    onChange={(e) => setResIsMandatory(e.target.checked)}
                    className="rounded border-[#334155] text-[#f4c453] focus:ring-0"
                  />
                  <span>Mandatory Resource</span>
                </label>

                <div className="bg-black/20 p-2.5 rounded-xl border border-[#1f2d48] flex items-center justify-between">
                  <span className="text-xs text-white">Status:</span>
                  <select
                    value={resStatus}
                    onChange={(e) => setResStatus(e.target.value)}
                    className="bg-[#0b1120] text-xs font-semibold text-white rounded px-2 py-1 border border-[#334155] focus:outline-none focus:border-[#f4c453]"
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </select>
                </div>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-[#1f2d48]">
            <Button
              variant="ghost"
              onClick={() => setResourceModal({ isOpen: false, session: null, resource: null, mode: 'add' })}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={resSubmitting}
            >
              {resourceModal.mode === 'replace' ? 'Replace File' : resourceModal.mode === 'edit' ? 'Save Changes' : 'Add Resource'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* In-App Document Preview Modal (Zoom, Scroll & Page Controls) */}
      <Modal
        isOpen={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc?.resource?.title || 'Document Preview'}
        maxWidth="max-w-4xl"
      >
        {previewDoc && (
          <div className="space-y-4">
            {/* Top Controls Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-black/40 border border-[#1f2d48] text-xs">
              <div className="flex items-center gap-2 truncate">
                <span className="font-semibold text-white">{previewDoc.filename}</span>
                {previewDoc.resource.file_size ? (
                  <span className="text-[#94a3b8]">({formatBytes(previewDoc.resource.file_size)})</span>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                {/* Zoom Controls */}
                <div className="flex items-center gap-1 bg-black/50 p-1 rounded-lg border border-[#334155]">
                  <button
                    type="button"
                    onClick={() => setZoomLevel((z) => Math.max(50, z - 25))}
                    title="Zoom Out"
                    className="p-1 hover:bg-white/10 rounded text-[#94a3b8] hover:text-white"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] font-mono px-1.5 text-white">{zoomLevel}%</span>
                  <button
                    type="button"
                    onClick={() => setZoomLevel((z) => Math.min(250, z + 25))}
                    title="Zoom In"
                    className="p-1 hover:bg-white/10 rounded text-[#94a3b8] hover:text-white"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomLevel(100)}
                    title="Reset Zoom"
                    className="text-[10px] px-1 hover:bg-white/10 rounded text-[#94a3b8] hover:text-white"
                  >
                    Reset
                  </button>
                </div>

                {/* Page Navigation */}
                {previewDoc.ext === 'pdf' && (
                  <div className="flex items-center gap-1.5 bg-black/50 px-2 py-1 rounded-lg border border-[#334155]">
                    <span className="text-[11px] text-[#94a3b8]">Page</span>
                    <input
                      type="number"
                      min="1"
                      value={pageNumber}
                      onChange={(e) => setPageNumber(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-12 bg-[#0b1120] text-center text-xs text-white rounded border border-[#334155] px-1 py-0.5 focus:outline-none"
                    />
                  </div>
                )}

                <a
                  href={previewDoc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg border border-white/20 text-xs font-semibold hover:bg-white/10 flex items-center gap-1 text-white transition-colors"
                >
                  <span>New Tab</span>
                  <ExternalLink className="w-3 h-3" />
                </a>

                <button
                  type="button"
                  onClick={() => handleDownloadResource(previewDoc.session, previewDoc.resource)}
                  className="px-3 py-1.5 rounded-lg bg-[#f4c453] hover:bg-[#e5b746] text-black text-xs font-bold flex items-center gap-1 shadow-sm transition-colors"
                >
                  <Download className="w-3 h-3" />
                  <span>Download</span>
                </button>
              </div>
            </div>

            {/* Viewer Body */}
            <div className="rounded-xl overflow-hidden bg-black/50 border border-[#1f2d48] min-h-[500px] flex items-center justify-center">
              {['pdf', 'txt', 'md'].includes(previewDoc.ext) ? (
                <iframe
                  src={previewDoc.ext === 'pdf' ? `${previewDoc.url}#page=${pageNumber}&zoom=${zoomLevel}` : previewDoc.url}
                  className="w-full h-[68vh] rounded-xl border-0 bg-white"
                  title={previewDoc.resource.title}
                />
              ) : ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif'].includes(previewDoc.ext) ? (
                <div className="overflow-auto max-h-[68vh] w-full p-4 text-center">
                  <img
                    src={previewDoc.url}
                    alt={previewDoc.resource.title}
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
                    <h4 className="text-base font-bold text-white">{previewDoc.resource.title}</h4>
                    <p className="text-xs text-[#94a3b8] mt-1">
                      This document is in {previewDoc.ext?.toUpperCase() || 'Office'} format. Click below to download or view in an external reader.
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => handleDownloadResource(previewDoc.session, previewDoc.resource)}
                      className="px-4 py-2 rounded-xl bg-[#f4c453] hover:bg-[#e5b746] text-black text-xs font-bold flex items-center gap-1.5"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download File</span>
                    </button>
                    <a
                      href={previewDoc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 rounded-xl border border-white/20 text-xs font-bold hover:bg-white/10 text-white flex items-center gap-1.5"
                    >
                      <span>Open in Browser</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Manual Task Creation & Edit Modal (ZERO AI / Explicit Manual Entry) */}
      <Modal
        isOpen={taskModal.isOpen}
        onClose={() => setTaskModal({ isOpen: false, session: null, task: null, mode: 'create' })}
        title={taskModal.mode === 'edit' ? 'Edit Manual Task' : 'Create Manual Learning Task'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveTask} className="space-y-4">
          <Input
            label="Task Title *"
            placeholder="e.g. Design 3-Tier Multi-VPC Architecture on LocalStack"
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            required
          />

          <Textarea
            label="Detailed Instructions *"
            placeholder="Provide comprehensive, step-by-step instructions for students to follow..."
            rows={4}
            value={taskInstructions}
            onChange={(e) => setTaskInstructions(e.target.value)}
            required
          />

          {/* Deliverables Checklist Manager */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#94a3b8]">
              Required Deliverables & Milestones
            </label>

            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Add manual deliverable (e.g. Push Terraform scripts to GitHub)..."
                value={newDeliverableText}
                onChange={(e) => setNewDeliverableText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddDeliverable();
                  }
                }}
                className="flex-1 bg-[#0b1120] text-xs text-white rounded-xl px-3 py-2 border border-[#334155] focus:outline-none focus:border-[#f4c453]"
              />
              <button
                type="button"
                onClick={handleAddDeliverable}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>

            {taskDeliverables.length > 0 && (
              <div className="space-y-1.5 pt-1 max-h-36 overflow-y-auto">
                {taskDeliverables.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-black/30 border border-[#1f2d48] text-xs"
                  >
                    <span className="text-white truncate">{item.text}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveDeliverable(item.id)}
                      className="p-1 text-[#94a3b8] hover:text-rose-400"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                Submission Format *
              </label>
              <select
                value={taskSubmissionFormat}
                onChange={(e) => setTaskSubmissionFormat(e.target.value)}
                className="w-full bg-[#0b1120] text-xs font-semibold text-white rounded-xl p-2.5 border border-[#334155] focus:outline-none focus:border-[#f4c453]"
              >
                <option value="github_or_link">GitHub Repo or Live Demo URL</option>
                <option value="document_upload">Document Upload (PDF / DOCX)</option>
                <option value="written_report">Written Technical Report</option>
                <option value="external_link">External Project Link</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                Deadline (Optional)
              </label>
              <input
                type="datetime-local"
                value={taskDeadline}
                onChange={(e) => setTaskDeadline(e.target.value)}
                className="w-full bg-[#0b1120] text-xs font-semibold text-white rounded-xl p-2.5 border border-[#334155] focus:outline-none focus:border-[#f4c453]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                Assign to Session *
              </label>
              <select
                value={taskTargetSessionId}
                onChange={(e) => setTaskTargetSessionId(e.target.value)}
                className="w-full bg-[#0b1120] text-xs font-semibold text-white rounded-xl p-2.5 border border-[#334155] focus:outline-none focus:border-[#f4c453]"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    Session 0{s.session_number}: {s.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#94a3b8] mb-1.5">
                Related Learning Document
              </label>
              <select
                value={taskRelatedResourceId}
                onChange={(e) => setTaskRelatedResourceId(e.target.value)}
                className="w-full bg-[#0b1120] text-xs font-semibold text-white rounded-xl p-2.5 border border-[#334155] focus:outline-none focus:border-[#f4c453]"
              >
                <option value="">-- No Source Document (Independent) --</option>
                {sessions.flatMap((s) => s.resources || []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.type})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs text-white cursor-pointer bg-black/20 p-2.5 rounded-xl border border-[#1f2d48]">
              <input
                type="checkbox"
                checked={taskIsMandatory}
                onChange={(e) => setTaskIsMandatory(e.target.checked)}
                className="rounded border-[#334155] text-[#f4c453] focus:ring-0"
              />
              <span>Mandatory Task</span>
            </label>

            <div className="bg-black/20 p-2.5 rounded-xl border border-[#1f2d48] flex items-center justify-between">
              <span className="text-xs text-white">Status:</span>
              <select
                value={taskIsPublished ? 'published' : 'draft'}
                onChange={(e) => setTaskIsPublished(e.target.value === 'published')}
                className="bg-[#0b1120] text-xs font-semibold text-white rounded px-2 py-1 border border-[#334155] focus:outline-none focus:border-[#f4c453]"
              >
                <option value="published">Published (Live)</option>
                <option value="draft">Draft (Hidden)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E5EBE7]">
            <Button
              variant="ghost"
              onClick={() => setTaskModal({ isOpen: false, session: null, task: null, mode: 'create' })}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={taskSubmitting}
            >
              {taskModal.mode === 'edit' ? 'Save Task Changes' : 'Create Task'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default SessionsPage;

