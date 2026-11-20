import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useDomain } from '../../context/DomainContext';
import { tasksAPI, teamsAPI, studentsAPI, sessionResourcesAPI } from '../../services/api';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import Input, { Textarea, Select } from '../../components/common/Input';
import { Card } from '../../components/common/Card';
import { StatusBadge } from '../../components/common/Badge';
import { Modal, LoadingSpinner, EmptyState } from '../../components/common/StatCard';
import UserAvatar from '../../components/common/UserAvatar';
import ResourcePreviewModal from '../../components/admin/ResourcePreviewModal';
import {
  TaskDocumentPreviewModal,
  TaskDetailsAndSubmitModal,
  getStudentTaskStatusMeta,
} from '../../components/student/StudentTaskModals';
import {
  CheckSquare,
  PlusCircle,
  Clock,
  Send,
  Trash2,
  Play,
  Users,
  Edit3,
  FileText,
  UploadCloud,
  CheckCircle2,
  Circle,
  Plus,
  X,
  Sparkles,
  Globe,
  Cloud,
  Terminal,
  Layers,
  Lock,
  Bell,
  AlertTriangle,
  UserCheck,
  Check,
  Mail,
  RefreshCw,
  Search,
  Archive,
  Eye,
} from 'lucide-react';
import toast from 'react-hot-toast';

export const TasksListPage = () => {
  const [searchParams] = useSearchParams();
  const { isAdmin, user } = useAuth();
  const { theme } = useTheme();
  const { domains, allDomains, currentDomain, selectDomain } = useDomain();
  const navigate = useNavigate();

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState([]);
  const [pendingDocFile, setPendingDocFile] = useState(null);
  const [adminPreviewResource, setAdminPreviewResource] = useState(null);
  const [specDetailTask, setSpecDetailTask] = useState(null);

  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');

  // Student in-place document preview & submission modal state (never redirects to /submissions)
  const [studentModalTaskId, setStudentModalTaskId] = useState(null);
  const [studentModalMode, setStudentModalMode] = useState('details');
  const [docPreviewTask, setDocPreviewTask] = useState(null);
  const activeStudentModalTask = tasks.find((t) => t.id === studentModalTaskId) || null;

  // Creation modal state
  const [isCreateOpen, setIsCreateOpen] = useState(searchParams.get('openCreate') === 'true');
  const [createLoading, setCreateLoading] = useState(false);
  const [parseLoading, setParseLoading] = useState(false);
  const [teams, setTeams] = useState([]);
  const [students, setStudents] = useState([]);

  // Domain-specific students for targeted assignment
  const [domainStudents, setDomainStudents] = useState([]);
  const [domainStudentsLoading, setDomainStudentsLoading] = useState(false);
  const [studentSearchTerm, setStudentSearchTerm] = useState('');

  // Deadline tracking & reminder modal state
  const [trackerTask, setTrackerTask] = useState(null);
  const [trackerData, setTrackerData] = useState(null);
  const [trackerLoading, setTrackerLoading] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [reminderNote, setReminderNote] = useState('');
  const [sendingReminder, setSendingReminder] = useState(false);

  // Automated deadline condition runner
  const [autoCheckLoading, setAutoCheckLoading] = useState(false);
  const [conditionHours, setConditionHours] = useState('48');

  // Edit modal state
  const [editingTask, setEditingTask] = useState(null);
  const [editLoading, setEditLoading] = useState(false);

  // Form state
  const initialForm = {
    title: '',
    description: '',
    priority: 'medium',
    deadline: '',
    assignment_type: 'all',
    domain_id: currentDomain?.id ? String(currentDomain.id) : (domains[0]?.id ? String(domains[0].id) : ''),
    assigned_user_ids: [],
    assigned_team_id: '',
    requirement_doc_name: '',
    checklist: [],
    is_mandatory: true,
    phase_number: 1,
    week_number: 1,
  };
  const [taskForm, setTaskForm] = useState(initialForm);
  const [newChecklistText, setNewChecklistText] = useState('');

  const fetchTasks = async () => {
    setLoading(true);
    try {
      const res = await tasksAPI.list({
        status: statusFilter || undefined,
        priority: priorityFilter || undefined,
        domain_id: currentDomain?.id || undefined,
      });
      setTasks(res.data.items || []);
    } catch (err) {
      if (err.response?.status === 403) {
        toast.error('Domain Isolation: You are not enrolled in this domain workspace.');
        setTasks([]);
      } else {
        toast.error('Failed to load tasks');
      }
    } finally {
      setLoading(false);
    }
  };

  const fetchAssigneesData = async () => {
    if (!isAdmin) return;
    try {
      const [tRes, sRes] = await Promise.all([
        teamsAPI.list(),
        studentsAPI.list({ page_size: 100 }),
      ]);
      setTeams(tRes.data || []);
      setStudents(sRes.data.items || []);
    } catch {
      console.error('Failed to load teams/students for task assignment');
    }
  };

  useEffect(() => {
    fetchTasks();
  }, [statusFilter, priorityFilter, currentDomain]);

  useEffect(() => {
    fetchAssigneesData();
  }, [isAdmin]);

  // Dynamically load students enrolled in the currently selected domain
  useEffect(() => {
    const fetchDomainStudents = async () => {
      if (!isAdmin) return;
      const targetDomainId = taskForm.domain_id || currentDomain?.id;
      if (!targetDomainId) {
        setDomainStudents([]);
        return;
      }
      setDomainStudentsLoading(true);
      try {
        const res = await studentsAPI.list({ domain_id: targetDomainId, page_size: 100 });
        setDomainStudents(res.data.items || []);
      } catch (err) {
        console.error('Failed to load domain students', err);
        setDomainStudents([]);
      } finally {
        setDomainStudentsLoading(false);
      }
    };
    fetchDomainStudents();
  }, [taskForm.domain_id, currentDomain, isAdmin]);

  // Open the Domain Students & Deadline Reminder Desk Modal
  const openTrackerModal = async (task) => {
    setTrackerTask(task);
    setTrackerLoading(true);
    setSelectedStudentIds([]);
    try {
      const res = await tasksAPI.getPendingAssignees(task.id);
      setTrackerData(res.data);
      // Auto-select all unsubmitted students
      const unsubmitted = (res.data.students || [])
        .filter((s) => !s.has_submitted)
        .map((s) => s.user_id);
      setSelectedStudentIds(unsubmitted);
    } catch (err) {
      toast.error('Failed to load student tracking data');
    } finally {
      setTrackerLoading(false);
    }
  };

  const handleSendReminder = async () => {
    if (!trackerTask || selectedStudentIds.length === 0) {
      toast.error('Please select at least one student to remind');
      return;
    }
    setSendingReminder(true);
    try {
      const res = await tasksAPI.sendReminder(trackerTask.id, {
        target: 'selected',
        user_ids: selectedStudentIds,
        custom_message: reminderNote.trim() || undefined,
      });
      toast.success(res.data.message || `Dispatched reminders to ${selectedStudentIds.length} student(s)`);
      const updated = await tasksAPI.getPendingAssignees(trackerTask.id);
      setTrackerData(updated.data);
      setReminderNote('');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to dispatch reminders');
    } finally {
      setSendingReminder(false);
    }
  };

  const handleRunConditionCheck = async () => {
    setAutoCheckLoading(true);
    try {
      const res = await tasksAPI.checkDeadlineReminders({
        hours_threshold: Number(conditionHours),
        auto_dispatch: true,
      });
      const { tasks_evaluated, total_reminders_sent } = res.data;
      if (total_reminders_sent > 0) {
        toast.success(`Evaluated ${tasks_evaluated} upcoming task(s): Sent ${total_reminders_sent} reminder(s) to unsubmitted students!`);
      } else {
        toast.success(`Evaluated ${tasks_evaluated} upcoming task(s): All assigned domain students are on track!`);
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to evaluate deadline conditions');
    } finally {
      setAutoCheckLoading(false);
    }
  };

  // Handle uploading and parsing requirements document (.md, .txt, .pdf, .docx)
  const handleDocUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const ext = file.name.includes('.') ? `.${file.name.split('.').pop().toLowerCase()}` : '';
    if (!['.pdf', '.md', '.markdown', '.txt', '.docx'].includes(ext)) {
      toast.error('Unsupported format. Please upload a PDF, Markdown (.md), Text (.txt), or DOCX file.');
      e.target.value = '';
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      toast.error('File exceeds the 25 MB maximum upload limit.');
      e.target.value = '';
      return;
    }

    setPendingDocFile(file);
    setTaskForm((prev) => ({
      ...prev,
      requirement_doc_name: file.name,
      title: prev.title || file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' '),
    }));

    if (['.md', '.markdown', '.txt', '.pdf'].includes(ext)) {
      setParseLoading(true);
      const formData = new FormData();
      formData.append('file', file);
      try {
        const res = await tasksAPI.parseRequirements(formData);
        const { checklist: parsedItems = [], status: parseStatus, warning } = res.data || {};
        if (parsedItems.length > 0) {
          setTaskForm((prev) => ({
            ...prev,
            checklist: [...prev.checklist, ...parsedItems],
          }));
        }
        if (parseStatus === 'SUCCESS') {
          toast.success(`Attached ${file.name} & extracted ${parsedItems.length} requirement items.`);
        } else if (warning) {
          toast(warning, { icon: '⚠️', duration: 6000 });
        } else {
          toast.success(`Attached ${file.name} (ready to save & preview).`);
        }
      } catch (err) {
        const detailMsg = err.response?.data?.detail || 'Could not extract checklist items from document.';
        toast.error(detailMsg);
        toast(`Document ${file.name} remains attached and will be saved with the task.`, { icon: 'ℹ️', duration: 4000 });
      } finally {
        setParseLoading(false);
      }
    } else {
      toast.success(`Attached ${file.name} (file will be stored when you save).`);
    }
    e.target.value = '';
  };

  const addManualChecklistItem = () => {
    if (!newChecklistText.trim()) return;
    const newItem = {
      id: Date.now(),
      text: newChecklistText.trim(),
      completed: false,
    };
    setTaskForm((prev) => ({
      ...prev,
      checklist: [...prev.checklist, newItem],
    }));
    setNewChecklistText('');
  };

  const removeChecklistItem = (id) => {
    setTaskForm((prev) => ({
      ...prev,
      checklist: prev.checklist.filter((item) => item.id !== id),
    }));
  };

  const handleCreateTask = async (e) => {
    e.preventDefault();
    setCreateLoading(true);
    try {
      const payload = {
        title: taskForm.title,
        description: taskForm.description,
        priority: taskForm.priority,
        deadline: taskForm.deadline ? new Date(taskForm.deadline).toISOString() : null,
        assignment_type: taskForm.assignment_type,
        domain_id: taskForm.domain_id ? Number(taskForm.domain_id) : undefined,
        requirement_doc_name: taskForm.requirement_doc_name || null,
        checklist: taskForm.checklist || [],
        is_mandatory: Boolean(taskForm.is_mandatory),
        phase_number: Number(taskForm.phase_number) || 1,
        week_number: Number(taskForm.week_number) || 1,
        assigned_user_ids:
          taskForm.assignment_type === 'individual'
            ? (taskForm.assigned_user_ids || []).map(Number)
            : [],
        assigned_team_ids:
          taskForm.assignment_type === 'team' && taskForm.assigned_team_id
            ? [Number(taskForm.assigned_team_id)]
            : [],
      };

      const createRes = await tasksAPI.create(payload);
      const newTaskId = createRes.data?.id;
      if (pendingDocFile && newTaskId) {
        const docFd = new FormData();
        docFd.append('file', pendingDocFile);
        try {
          await tasksAPI.uploadDocument(newTaskId, docFd);
        } catch (docErr) {
          toast.error(docErr.response?.data?.detail || 'Task created, but document upload failed.');
        }
      }
      toast.success('Task created successfully!');
      setIsCreateOpen(false);
      setPendingDocFile(null);
      setTaskForm(initialForm);
      fetchTasks();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to create task');
    } finally {
      setCreateLoading(false);
    }
  };

  const handleOpenEdit = (task) => {
    setPendingDocFile(null);
    setEditingTask(task);
    setTaskForm({
      title: task.title,
      description: task.description || '',
      priority: task.priority,
      deadline: task.deadline ? task.deadline.slice(0, 16) : '',
      assignment_type: task.assignment_type,
      domain_id: task.domain_id ? String(task.domain_id) : '',
      status: task.status,
      assigned_user_ids: task.assigned_user_ids ? task.assigned_user_ids.map(Number) : [],
      assigned_team_id: task.assigned_team_ids?.[0] ? String(task.assigned_team_ids[0]) : '',
      requirement_doc_name: task.requirement_doc_name || '',
      checklist: task.checklist || [],
      is_mandatory: task.is_mandatory !== false,
      phase_number: task.phase_number || 1,
      week_number: task.week_number || 1,
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingTask) return;
    setEditLoading(true);
    try {
      const payload = {
        title: taskForm.title,
        description: taskForm.description,
        priority: taskForm.priority,
        deadline: taskForm.deadline ? new Date(taskForm.deadline).toISOString() : null,
        status: taskForm.status,
        assignment_type: taskForm.assignment_type,
        domain_id: taskForm.domain_id ? Number(taskForm.domain_id) : null,
        requirement_doc_name: taskForm.requirement_doc_name || null,
        checklist: taskForm.checklist || [],
        is_mandatory: Boolean(taskForm.is_mandatory),
        phase_number: Number(taskForm.phase_number) || 1,
        week_number: Number(taskForm.week_number) || 1,
        assigned_user_ids:
          taskForm.assignment_type === 'individual'
            ? (taskForm.assigned_user_ids || []).map(Number)
            : [],
        assigned_team_ids:
          taskForm.assignment_type === 'team' && taskForm.assigned_team_id
            ? [Number(taskForm.assigned_team_id)]
            : [],
      };

      await tasksAPI.update(editingTask.id, payload);
      if (pendingDocFile) {
        const docFd = new FormData();
        docFd.append('file', pendingDocFile);
        await tasksAPI.uploadDocument(editingTask.id, docFd);
      }
      toast.success('Task updated successfully!');
      setEditingTask(null);
      setPendingDocFile(null);
      setTaskForm(initialForm);
      fetchTasks();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update task');
    } finally {
      setEditLoading(false);
    }
  };

  const handleToggleChecklist = async (taskId, itemId, currentCompleted) => {
    try {
      await tasksAPI.toggleChecklist(taskId, itemId, !currentCompleted);
      // Optimistic update local state
      setTasks((prevTasks) =>
        prevTasks.map((t) => {
          if (t.id === taskId) {
            const updatedChecklist = (t.checklist || []).map((c) =>
              c.id === itemId ? { ...c, completed: !currentCompleted } : c
            );
            return { ...t, checklist: updatedChecklist };
          }
          return t;
        })
      );
    } catch {
      toast.error('Failed to update checklist item');
    }
  };

  const handleStartTask = async (taskId) => {
    try {
      await tasksAPI.updateStatus(taskId, 'in_progress');
      toast.success('Task marked as In Progress');
      fetchTasks();
    } catch {
      toast.error('Failed to update task status');
    }
  };

  const handleArchiveTask = async (task) => {
    if (!window.confirm(`Archive "${task.title}"? Historical student submissions and progress will be preserved.`)) return;
    try {
      await tasksAPI.archive(task.id);
      toast.success('Task archived safely.');
      fetchTasks();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to archive task');
    }
  };

  const handleDeleteTask = async (task) => {
    if (!task.can_delete) {
      toast.error('This task has student submissions or progress and cannot be deleted. Archive it instead.');
      return;
    }
    if (!window.confirm(`Permanently delete "${task.title}"?`)) return;
    try {
      await tasksAPI.delete(task.id);
      toast.success('Task deleted');
      fetchTasks();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to delete task');
    }
  };

  const openAdminDocumentPreview = (task) => {
    if (task.has_requirement_document) {
      setAdminPreviewResource({
        source: 'task',
        taskId: task.id,
        id: `task_doc_${task.id}`,
        title: task.title,
        fileName: task.requirement_doc_name || 'task-document.pdf',
        fileSizeBytes: task.requirement_doc_size_bytes || null,
        hasFile: true,
      });
      return;
    }
    if (task.has_document && task.related_resource) {
      const rr = task.related_resource;
      setAdminPreviewResource({
        source: 'session',
        sessionId: rr.session_id || task.session_id,
        id: rr.id,
        title: rr.title || task.title,
        fileName: rr.filename || rr.title || 'document',
        externalUrl: rr.url || null,
        hasFile: rr.type === 'document',
      });
    }
  };

  const toggleSelectionMode = () => {
    setSelectionMode((prev) => {
      if (prev) setSelectedTaskIds([]);
      return !prev;
    });
  };

  const toggleSelectTask = (taskId) => {
    setSelectedTaskIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId]
    );
  };

  const toggleSelectAll = () => {
    if (selectedTaskIds.length === tasks.length && tasks.length > 0) {
      setSelectedTaskIds([]);
    } else {
      setSelectedTaskIds(tasks.map((t) => t.id));
    }
  };

  const handleBulkArchive = async () => {
    if (selectedTaskIds.length === 0) return;
    if (!window.confirm(`Archive ${selectedTaskIds.length} selected task(s)? Historical student submissions and progress will be preserved.`)) return;

    const results = await Promise.allSettled(
      selectedTaskIds.map((id) => tasksAPI.archive(id))
    );
    const succeeded = results.filter((r) => r.status === 'fulfilled').length;
    const failedCount = results.length - succeeded;

    if (succeeded > 0 && failedCount === 0) {
      toast.success(`Archived ${succeeded} task(s) safely.`);
      setSelectedTaskIds([]);
      setSelectionMode(false);
    } else if (succeeded > 0) {
      toast.error(`Archived ${succeeded} task(s); ${failedCount} failed.`);
      setSelectedTaskIds([]);
    } else {
      toast.error(`Failed to archive selected task(s).`);
    }
    fetchTasks();
  };

  const handleBulkDelete = async () => {
    if (selectedTaskIds.length === 0) return;
    if (!window.confirm(`Attempt to permanently delete ${selectedTaskIds.length} selected task(s)? Tasks with student submissions or progress are automatically protected.`)) return;

    const results = await Promise.allSettled(
      selectedTaskIds.map((id) => tasksAPI.delete(id).then(() => ({ id })))
    );

    let deletedCount = 0;
    const protectedIds = [];
    let otherErrors = 0;

    results.forEach((res, idx) => {
      const tid = selectedTaskIds[idx];
      if (res.status === 'fulfilled') {
        deletedCount += 1;
      } else if (res.reason?.response?.status === 409) {
        protectedIds.push(tid);
      } else {
        otherErrors += 1;
      }
    });

    if (deletedCount > 0 && protectedIds.length === 0 && otherErrors === 0) {
      toast.success(`Deleted ${deletedCount} task(s).`);
      setSelectedTaskIds([]);
      setSelectionMode(false);
    } else if (protectedIds.length > 0) {
      const parts = [];
      if (deletedCount > 0) parts.push(`${deletedCount} deleted`);
      parts.push(`${protectedIds.length} protected by student submissions/progress (click Archive Selected instead)`);
      if (otherErrors > 0) parts.push(`${otherErrors} failed`);
      toast.error(parts.join(' · '), { duration: 6000 });
      setSelectedTaskIds(protectedIds);
    } else {
      toast.error(`Failed to delete ${otherErrors} task(s).`);
    }
    fetchTasks();
  };

  const getDomainIcon = (code, isSelected = false) => {
    const iconClass = isSelected ? 'w-3.5 h-3.5 text-white' : 'w-3.5 h-3.5';
    switch (code) {
      case 'web':
        return <Globe className={isSelected ? iconClass : 'w-3.5 h-3.5 text-blue-600'} />;
      case 'cloud':
        return <Cloud className={isSelected ? iconClass : 'w-3.5 h-3.5 text-amber-600'} />;
      case 'devops':
        return <Terminal className={isSelected ? iconClass : 'w-3.5 h-3.5 text-emerald-600'} />;
      default:
        return <Layers className={isSelected ? iconClass : 'w-3.5 h-3.5 text-indigo-600'} />;
    }
  };

  const getDomainBadge = (task) => {
    const code = task.domain_code;
    const name = task.domain_name || (code ? code.toUpperCase() : 'General');
    switch (code) {
      case 'web':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-blue-50 text-blue-700 border border-blue-200 font-semibold">
            <Globe className="w-3 h-3" />
            {name}
          </span>
        );
      case 'cloud':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
            <Cloud className="w-3 h-3" />
            {name}
          </span>
        );
      case 'devops':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-[#E2F2E8] text-[#276B45] border border-[#C6E2D1] font-semibold">
            <Terminal className="w-3 h-3" />
            {name}
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-slate-100 text-[#52635A] border border-[#E5EBE7] font-semibold">
            <Layers className="w-3 h-3" />
            {name}
          </span>
        );
    }
  };

  const domainOptions = isAdmin ? (allDomains.length > 0 ? allDomains : domains) : domains;

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title={
          isAdmin
            ? (currentDomain ? `${currentDomain.name} Task Manager` : 'Task Manager')
            : (currentDomain ? `${currentDomain.name} Assignments` : 'Assigned Tasks')
        }
        subtitle={
          !isAdmin
            ? (currentDomain
                ? `Work through your required ${currentDomain.name} deliverables and to-dos`
                : 'Track assignments, work through required to-dos, and submit deliverables')
            : undefined
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl w-full">
        {isAdmin && (
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="font-['Manrope'] text-2xl md:text-[30px] font-extrabold tracking-[-0.03em] text-[#172B24] leading-tight">
                {currentDomain ? `${currentDomain.name} Tasks` : 'Task Manager'}
              </h1>
              <p className="mt-1 text-xs text-[#64756B]">
                Assign deliverables, attach requirement documents, and track student completion.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {tasks.length > 0 && (
                <Button
                  variant={selectionMode ? 'primary' : 'secondary'}
                  size="sm"
                  icon={CheckSquare}
                  onClick={toggleSelectionMode}
                >
                  {selectionMode ? 'Done Selecting' : 'Select'}
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                icon={PlusCircle}
                onClick={() => {
                  setPendingDocFile(null);
                  setTaskForm({
                    ...initialForm,
                    domain_id: currentDomain?.id ? String(currentDomain.id) : (domains[0]?.id ? String(domains[0].id) : ''),
                  });
                  setIsCreateOpen(true);
                }}
              >
                New Task
              </Button>
            </div>
          </div>
        )}
        {/* Domain Workspace Selector Bar */}
        <div className="p-3 rounded-2xl border border-[#E5EBE7] bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] uppercase font-bold tracking-wider text-[#64756B] px-2">
              Workspace:
            </span>

            {isAdmin && (
              <button
                onClick={() => selectDomain(null)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  currentDomain === null
                    ? 'bg-[#2F8052] text-white shadow-xs font-bold'
                    : 'text-[#172B24] hover:bg-[#E2F2E8] hover:text-[#172B24]'
                }`}
              >
                <Layers className={`w-3.5 h-3.5 ${currentDomain === null ? 'text-white' : 'text-indigo-600'}`} />
                <span>All Workspaces</span>
              </button>
            )}

            {domainOptions.map((d) => {
              const isSelected = currentDomain && currentDomain.id === d.id;
              return (
                <button
                  key={d.id}
                  onClick={() => selectDomain(d)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    isSelected
                      ? 'bg-[#2F8052] text-white shadow-xs font-bold'
                      : 'text-[#172B24] hover:bg-[#E2F2E8] hover:text-[#172B24]'
                  }`}
                >
                  {getDomainIcon(d.code, isSelected)}
                  <span>{d.name}</span>
                </button>
              );
            })}
          </div>

          <div className="text-xs text-[#64756B] px-2 flex items-center gap-2">
            <span>Showing:</span>
            <span className="font-semibold text-[#172B24]">
              {currentDomain ? currentDomain.name : 'All Technical Domains'}
            </span>
          </div>
        </div>

        {/* Filters & Compact Inline Deadline Reminders Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border border-[#E5EBE7] bg-white p-3.5 rounded-2xl shadow-xs">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
            <div className="w-full sm:w-44">
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { label: 'All Statuses', value: '' },
                  { label: 'Not Started', value: 'not_started' },
                  { label: 'In Progress', value: 'in_progress' },
                  { label: 'Submitted', value: 'submitted' },
                  { label: 'Under Review', value: 'under_review' },
                  { label: 'Revision Required', value: 'revision_required' },
                  { label: 'Approved', value: 'approved' },
                  { label: 'Overdue', value: 'overdue' },
                ]}
              />
            </div>

            <div className="w-full sm:w-40">
              <Select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                options={[
                  { label: 'All Priorities', value: '' },
                  { label: 'Low', value: 'low' },
                  { label: 'Medium', value: 'medium' },
                  { label: 'High', value: 'high' },
                  { label: 'Urgent', value: 'urgent' },
                ]}
              />
            </div>
          </div>

          {/* Minimal Inline Deadline Reminder Control (Admin Only — wired to POST /tasks/reminders/check-deadlines) */}
          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2 pt-2 lg:pt-0 border-t lg:border-t-0 border-[#EDF1EE]">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#52635A]">
                <Clock className="w-3.5 h-3.5 text-[#2F8052]" />
                Deadline Reminders:
              </span>
              <select
                value={conditionHours}
                onChange={(e) => setConditionHours(e.target.value)}
                aria-label="Deadline reminder window"
                className="h-9 bg-[#F7FAF8] border border-[#E5EBE7] rounded-lg px-2.5 text-xs font-medium text-[#172B24] focus:outline-none focus:border-[#2F8052] focus:bg-white"
              >
                <option value="12">Due within 12h</option>
                <option value="24">Due within 24h</option>
                <option value="48">Due within 48h</option>
                <option value="72">Due within 72h</option>
              </select>
              <Button
                variant="secondary"
                size="sm"
                icon={Bell}
                isLoading={autoCheckLoading}
                onClick={handleRunConditionCheck}
                title="Send deadline reminder emails to unsubmitted students for tasks due within the selected window"
              >
                Send Reminders
              </Button>
            </div>
          )}
        </div>

        {/* On-Demand Bulk Selection Bar (Admin Only — hidden until Select mode is enabled) */}
        {isAdmin && selectionMode && tasks.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#F7FAF8] border border-[#C6E2D1]">
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#172B24] cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedTaskIds.length === tasks.length && tasks.length > 0}
                  onChange={toggleSelectAll}
                  className="w-4 h-4 rounded border-[#C8D6CD] text-[#2F8052] focus:ring-[#2F8052] cursor-pointer"
                />
                <span>Select All ({tasks.length})</span>
              </label>
              <span className="text-xs font-bold text-[#276B45] bg-[#E2F2E8] px-2.5 py-0.5 rounded-full">
                {selectedTaskIds.length} selected
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={Archive}
                disabled={selectedTaskIds.length === 0}
                onClick={handleBulkArchive}
              >
                Archive Selected
              </Button>
              <Button
                variant="danger"
                size="sm"
                icon={Trash2}
                disabled={selectedTaskIds.length === 0}
                onClick={handleBulkDelete}
              >
                Delete Selected
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={toggleSelectionMode}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {/* Task Cards List */}
        {loading ? (
          <LoadingSpinner text="Loading tasks..." />
        ) : tasks.length === 0 ? (
          <EmptyState
            title="No tasks found"
            message={
              isAdmin
                ? 'Create a new task or upload a requirements document to generate tasks.'
                : 'You have no assigned tasks matching this filter.'
            }
            icon={CheckSquare}
            action={
              isAdmin ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setTaskForm(initialForm);
                    setIsCreateOpen(true);
                  }}
                  className="theme-btn-primary"
                >
                  Create First Task
                </Button>
              ) : null
            }
          />
        ) : !isAdmin ? (
          /* STUDENT VIEW: Clean 2-column card grid with separate View Document, View Details, and Submit Work actions */
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--text-primary)]">
                Challenges & Tasks
              </h1>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                Understand practical requirements, submit work and track Domain Lead evaluation.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {tasks.map((task) => {
                const statusMeta = getStudentTaskStatusMeta(task);
                const hasDoc = Boolean(
                  task.has_requirement_document ||
                  task.requirement_doc_name ||
                  (task.has_document && task.related_resource)
                );

                return (
                  <article
                    key={task.id}
                    className="rounded-2xl border border-[var(--border-color)] bg-[var(--surface-card)] p-6 flex flex-col justify-between gap-5 transition-all hover:border-[var(--border-accent)]"
                    style={{ boxShadow: 'var(--card-shadow)' }}
                  >
                    <div className="space-y-3">
                      {/* Top badges: Mandatory/Optional + Status */}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-bold ${
                            task.is_mandatory !== false
                              ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]'
                              : 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                          }`}
                        >
                          {task.is_mandatory !== false
                            ? 'Mandatory'
                            : `Optional · does not block Week ${task.week_number || 1}`}
                        </span>
                        <span
                          className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-bold ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                      </div>

                      {/* Domain eyebrow, title & concise description */}
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--color-accent-text)]">
                          {task.domain_name || 'Technical Track'}
                        </p>
                        <h3 className="text-lg font-extrabold text-[var(--text-primary)] mt-1 leading-snug">
                          {task.title}
                        </h3>
                        <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1.5 line-clamp-2 leading-relaxed">
                          {task.description || 'Review the task instructions and complete the required practical deliverables.'}
                        </p>
                      </div>
                    </div>

                    {/* Action buttons: Separate View Document (only when doc exists), View Details, and Submit Work */}
                    <div className="flex flex-wrap items-center gap-2.5 pt-2">
                      {hasDoc && (
                        <button
                          type="button"
                          onClick={() => setDocPreviewTask(task)}
                          className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[var(--border-accent)] bg-[var(--color-accent-light)]/50 hover:bg-[var(--color-accent-light)] text-xs font-bold text-[var(--color-accent-text)] transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                          <span>View Document</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setStudentModalTaskId(task.id);
                          setStudentModalMode('details');
                        }}
                        className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] text-xs font-bold text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <span>View Details</span>
                      </button>

                      {statusMeta.canSubmit && (
                        <button
                          type="button"
                          onClick={() => {
                            setStudentModalTaskId(task.id);
                            setStudentModalMode('submit');
                          }}
                          className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-[var(--color-accent-contrast)] text-xs font-bold shadow-xs transition-colors cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5 shrink-0" />
                          <span>{statusMeta.isResubmit ? 'Resubmit Work' : 'Submit Work'}</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ) : (
          /* ADMIN VIEW: Clean Linear Table Layout (no admin checkboxes on requirements, on-demand selection, real document preview) */
          <div className="rounded-2xl border border-[#E5EBE7] bg-white shadow-[0_5px_18px_rgba(32,70,49,0.03)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#E5EBE7] bg-[#F7FAF8] text-[#52635A] text-[10px] uppercase tracking-[0.12em] font-extrabold">
                    {selectionMode && <th className="py-3.5 pl-5 pr-2 w-10" />}
                    <th className={`py-3.5 ${selectionMode ? 'px-3' : 'pl-6 pr-4'}`}>Task</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Domain</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Document</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Deadline</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Assigned</th>
                    <th className="py-3.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3.5 pl-4 pr-6 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EE]">
                  {tasks.map((task) => {
                    const checklist = task.checklist || [];
                    const hasPreviewableDoc = Boolean(
                      task.has_requirement_document || (task.has_document && task.related_resource)
                    );
                    const isOverdueTask =
                      task.deadline &&
                      new Date(task.deadline) < new Date() &&
                      task.status !== 'approved';
                    const diffHours = task.deadline
                      ? Math.round((new Date(task.deadline) - new Date()) / (1000 * 60 * 60))
                      : null;

                    return (
                      <tr
                        key={task.id}
                        className={`hover:bg-[#F7FAF8]/80 transition-colors ${
                          selectionMode && selectedTaskIds.includes(task.id) ? 'bg-[#E2F2E8]/35' : ''
                        }`}
                      >
                        {selectionMode && (
                          <td className="py-4 pl-5 pr-2 align-middle">
                            <input
                              type="checkbox"
                              checked={selectedTaskIds.includes(task.id)}
                              onChange={() => toggleSelectTask(task.id)}
                              aria-label={`Select ${task.title}`}
                              className="w-4 h-4 rounded border-[#C8D6CD] text-[#2F8052] focus:ring-[#2F8052] cursor-pointer"
                            />
                          </td>
                        )}

                        <td className={`py-4 ${selectionMode ? 'px-3' : 'pl-6 pr-4'} max-w-[320px]`}>
                          <button
                            type="button"
                            onClick={() => setSpecDetailTask(task)}
                            className="text-left group"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-sm text-[#172B24] group-hover:text-[#2F8052] transition-colors">
                                {task.title}
                              </span>
                              <StatusBadge status={task.priority} />
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#64756B] line-clamp-1">
                              {task.description || 'No description provided.'}
                            </p>
                            {checklist.length > 0 && (
                              <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#52635A]">
                                <FileText className="w-3 h-3 text-[#2F8052]" />
                                {checklist.length} requirement{checklist.length === 1 ? '' : 's'} (read-only spec)
                              </span>
                            )}
                          </button>
                        </td>

                        <td className="py-4 px-4 whitespace-nowrap">
                          {getDomainBadge(task)}
                        </td>

                        <td className="py-4 px-4 whitespace-nowrap">
                          {hasPreviewableDoc ? (
                            <button
                              type="button"
                              onClick={() => openAdminDocumentPreview(task)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#E2F2E8] text-[#276B45] border border-[#C6E2D1] hover:bg-[#d3ebd9] transition-colors"
                              title={task.requirement_doc_name || task.related_resource?.filename || 'Preview document'}
                            >
                              <Eye className="w-3.5 h-3.5 shrink-0" />
                              <span className="max-w-[140px] truncate">
                                Preview
                              </span>
                            </button>
                          ) : task.requirement_doc_name ? (
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(task)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100/70 transition-colors"
                              title={`Legacy filename "${task.requirement_doc_name}" was not persisted on disk. Click to upload PDF.`}
                            >
                              <UploadCloud className="w-3.5 h-3.5 shrink-0" />
                              <span>Upload PDF to enable preview.</span>
                            </button>
                          ) : (
                            <span className="text-xs text-[#8A9990]">—</span>
                          )}
                        </td>

                        <td className="py-4 px-4 whitespace-nowrap">
                          {task.deadline ? (
                            <div className="space-y-0.5">
                              <div className="text-xs font-medium text-[#172B24]">
                                {new Date(task.deadline).toLocaleDateString()}
                              </div>
                              {isOverdueTask ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700">
                                  <AlertTriangle className="w-3 h-3" />
                                  Overdue
                                </span>
                              ) : diffHours !== null && diffHours >= 0 && diffHours <= 48 && task.status !== 'approved' ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800">
                                  <Clock className="w-3 h-3" />
                                  Due in {diffHours}h
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-xs text-[#64756B]">No deadline</span>
                          )}
                        </td>

                        <td className="py-4 px-4 max-w-[180px]">
                          <span className="text-xs font-medium text-[#3E5047] block truncate">
                            {task.assignment_type === 'all'
                              ? 'All Students'
                              : task.assignees?.length > 0
                              ? task.assignees.map((a) => a.name).join(', ')
                              : 'Unassigned'}
                          </span>
                        </td>

                        <td className="py-4 px-4 whitespace-nowrap">
                          <StatusBadge status={task.status} />
                        </td>

                        <td className="py-4 pl-4 pr-6 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSpecDetailTask(task)}
                              className="p-2 text-[#52635A] hover:text-[#172B24] hover:bg-[#F7FAF8] rounded-lg transition-colors border border-[#E5EBE7]"
                              title="View read-only task specification"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openTrackerModal(task)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg transition-colors border border-[#C6E2D1] bg-[#E2F2E8]/70 text-[#276B45] hover:bg-[#2F8052] hover:text-white"
                              title="Track submissions & remind pending students"
                            >
                              <Bell className="w-3.5 h-3.5" />
                              <span>Track</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(task)}
                              className="p-2 text-[#52635A] hover:text-[#172B24] hover:bg-[#E2F2E8] rounded-lg transition-colors border border-[#E5EBE7]"
                              title="Edit task"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleArchiveTask(task)}
                              className="p-2 text-amber-700 hover:bg-amber-50 rounded-lg transition-colors border border-[#E5EBE7]"
                              title="Archive task (preserves student submissions & progress)"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTask(task)}
                              disabled={!task.can_delete}
                              className={`p-2 rounded-lg transition-colors border ${
                                task.can_delete
                                  ? 'text-rose-600 hover:bg-rose-50 border-rose-200'
                                  : 'text-[#B5C2BA] border-[#E5EBE7] cursor-not-allowed'
                              }`}
                              title={
                                task.can_delete
                                  ? 'Delete unused task'
                                  : 'Cannot permanently delete: has student submissions or progress. Archive instead.'
                              }
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* CREATE TASK MODAL */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Create New Community Task"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateTask} className="space-y-4">
          {/* Upload Requirements Document Banner */}
          <div className="p-4 rounded-xl border border-dashed border-[#2F8052]/40 bg-[#E2F2E8]/40 hover:border-[#2F8052] transition-colors">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#172B24] flex items-center gap-1.5">
                <UploadCloud className="w-4 h-4 text-[#2F8052]" />
                Upload Requirement Document (Auto-generates to-do list)
              </span>
              {parseLoading && (
                <span className="text-xs text-[#2F8052] animate-pulse">
                  Extracting requirements...
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#64756B] mb-3">
              Upload a Markdown (.md), Text (.txt), or PDF document. It will automatically extract
              milestones and task requirements into an interactive checklist.
            </p>
            <input
              type="file"
              accept=".md,.markdown,.txt,.pdf,.docx"
              onChange={handleDocUpload}
              className="block w-full text-xs text-[#64756B] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#E2F2E8] file:text-[#2F8052] hover:file:bg-[#d0ead7] cursor-pointer"
            />
            {pendingDocFile && (
              <p className="mt-2 text-[11px] font-semibold text-[#276B45]">
                Ready to upload on save: {pendingDocFile.name}
              </p>
            )}
          </div>

          <Input
            label="Task Title *"
            placeholder="e.g. Implement Multi-Tier VPC and Subnets"
            value={taskForm.title}
            onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
            required
          />

          <Textarea
            label="Instructions & Description *"
            placeholder="Provide clear milestone requirements, submission guidelines, and expected deliverables..."
            rows={3}
            value={taskForm.description}
            onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Priority Level"
              value={taskForm.priority}
              onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
              options={[
                { label: 'Low', value: 'low' },
                { label: 'Medium', value: 'medium' },
                { label: 'High', value: 'high' },
                { label: 'Urgent', value: 'urgent' },
              ]}
            />

            <Input
              label="Deadline (Date & Time)"
              type="datetime-local"
              value={taskForm.deadline}
              onChange={(e) => setTaskForm({ ...taskForm, deadline: e.target.value })}
            />
          </div>

          <div className="p-3 rounded-xl bg-[#E2F2E8]/60 border border-[#2F8052]/30 flex items-center justify-between">
            <label className="flex items-center gap-2.5 text-xs text-[#172B24] cursor-pointer">
              <input
                type="checkbox"
                checked={taskForm.is_mandatory}
                onChange={(e) => setTaskForm({ ...taskForm, is_mandatory: e.target.checked })}
                className="rounded border-[#E5EBE7] text-[#2F8052] focus:ring-0"
              />
              <div>
                <span className="font-semibold text-[#2F8052]">Phase 1 • Week 1 Mandatory Challenge</span>
                <span className="text-[11px] text-[#64756B] block">Required for students to qualify for the Week 1 Completion Badge</span>
              </div>
            </label>
            <span className="text-[10px] px-2 py-0.5 rounded font-mono font-bold bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/30">
              P1 • W1
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Domain Workspace *"
              value={taskForm.domain_id}
              onChange={(e) => setTaskForm({ ...taskForm, domain_id: e.target.value })}
              options={[
                { label: 'Choose a Domain Workspace...', value: '' },
                ...domainOptions.map((d) => ({
                  label: d.name,
                  value: String(d.id),
                })),
              ]}
              required
            />

            <Select
              label="Assignment Target"
              value={taskForm.assignment_type}
              onChange={(e) => setTaskForm({ ...taskForm, assignment_type: e.target.value })}
              options={[
                { label: 'All Students in Workspace (Open pool)', value: 'all' },
                { label: 'Specific Student', value: 'individual' },
                { label: 'Team', value: 'team' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-3">
            {taskForm.assignment_type === 'individual' ? (
              <div className="space-y-2 p-3 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8]">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#172B24] flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#2F8052]" />
                    Target Specific Students in this Domain
                    <span className="text-[11px] text-[#64756B]">
                      ({(taskForm.assigned_user_ids || []).length} of {domainStudents.length} selected)
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setTaskForm({
                          ...taskForm,
                          assigned_user_ids: domainStudents.map((s) => s.user_id),
                        })
                      }
                      className="text-[11px] text-[#2F8052] hover:underline font-semibold"
                    >
                      Select All
                    </button>
                    <span className="text-[#E5EBE7]">|</span>
                    <button
                      type="button"
                      onClick={() => setTaskForm({ ...taskForm, assigned_user_ids: [] })}
                      className="text-[11px] text-[#64756B] hover:text-[#172B24]"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {domainStudentsLoading ? (
                  <div className="py-3 text-center text-xs text-[#64756B]">Loading domain members...</div>
                ) : domainStudents.length === 0 ? (
                  <div className="py-3 text-center text-xs text-[#64756B]">
                    No students currently enrolled in this domain workspace.
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#64756B]" />
                      <input
                        type="text"
                        placeholder="Filter domain students by name or ID..."
                        value={studentSearchTerm}
                        onChange={(e) => setStudentSearchTerm(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 bg-white border border-[#E5EBE7] rounded-lg text-xs text-[#172B24] placeholder-[#64756B]/60 focus:outline-none focus:border-[#2F8052]"
                      />
                    </div>

                    <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                      {domainStudents
                        .filter((s) => {
                          if (!studentSearchTerm) return true;
                          const term = studentSearchTerm.toLowerCase();
                          return (
                            (s.full_name && s.full_name.toLowerCase().includes(term)) ||
                            (s.student_id && s.student_id.toLowerCase().includes(term)) ||
                            (s.email && s.email.toLowerCase().includes(term))
                          );
                        })
                        .map((s) => {
                          const isSelected = (taskForm.assigned_user_ids || []).includes(s.user_id);
                          return (
                            <div
                              key={s.user_id}
                              onClick={() => {
                                const current = taskForm.assigned_user_ids || [];
                                const updated = isSelected
                                  ? current.filter((id) => id !== s.user_id)
                                  : [...current, s.user_id];
                                setTaskForm({ ...taskForm, assigned_user_ids: updated });
                              }}
                              className={`flex items-center justify-between p-2 rounded-lg cursor-pointer text-xs border transition-colors ${
                                isSelected
                                  ? 'bg-[#E2F2E8] border-[#2F8052]/40 text-[#172B24] font-medium'
                                  : 'bg-white border-[#E5EBE7] text-[#172B24] hover:bg-[#E2F2E8]'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <div
                                  className={`w-4 h-4 rounded flex items-center justify-center border text-[10px] ${
                                    isSelected
                                      ? 'bg-[#2F8052] text-white border-[#2F8052] font-bold'
                                      : 'border-[#E5EBE7] text-transparent'
                                  }`}
                                >
                                  ✓
                                </div>
                                <span className="truncate text-[#172B24]">{s.full_name}</span>
                                <span className="text-[11px] text-[#64756B] font-mono">({s.student_id})</span>
                              </div>
                              {s.team_name && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#E2F2E8] text-[#2F8052]">
                                  {s.team_name}
                                </span>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  </>
                )}
              </div>
            ) : taskForm.assignment_type === 'team' ? (
              <Select
                label="Select Team"
                value={taskForm.assigned_team_id}
                onChange={(e) => setTaskForm({ ...taskForm, assigned_team_id: e.target.value })}
                options={[
                  { label: 'Choose a team...', value: '' },
                  ...teams.map((t) => ({ label: t.name, value: String(t.id) })),
                ]}
              />
            ) : (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-[#E2F2E8] border border-[#2F8052]/20 text-xs text-[#2F8052]">
                <Users className="w-4 h-4 shrink-0" />
                <span>
                  Open to all {domainStudents.length > 0 ? `${domainStudents.length} ` : ''}students enrolled in this domain workspace.
                </span>
              </div>
            )}
          </div>

          {/* Checklist Items Manager */}
          <div className="border-t border-[#E5EBE7] pt-4 space-y-2">
            <label className="block text-xs font-semibold text-[#172B24]">
              Generated To-Do Checklist ({taskForm.checklist.length} items)
            </label>

            {taskForm.checklist.length > 0 && (
              <div className="max-h-48 overflow-y-auto space-y-1.5 p-2 rounded-lg bg-[#F7FAF8] border border-[#E5EBE7]">
                {taskForm.checklist.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 p-2 rounded bg-white border border-[#E5EBE7] text-xs text-[#172B24]"
                  >
                    <span className="truncate flex-1">{item.text}</span>
                    <button
                      type="button"
                      onClick={() => removeChecklistItem(item.id)}
                      className="text-rose-600 hover:text-rose-800 p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <Input
                placeholder="Add manual checklist item..."
                value={newChecklistText}
                onChange={(e) => setNewChecklistText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addManualChecklistItem();
                  }
                }}
              />
              <Button variant="secondary" size="md" onClick={addManualChecklistItem} icon={Plus}>
                Add
              </Button>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="ghost" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={createLoading}
            >
              Create Task
            </Button>
          </div>
        </form>
      </Modal>

      {/* EDIT TASK MODAL */}
      <Modal
        isOpen={Boolean(editingTask)}
        onClose={() => setEditingTask(null)}
        title={`Edit Task: ${editingTask?.title}`}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          {/* Option to upload/replace persisted requirement document */}
          <div className="p-3 rounded-xl border border-dashed border-[#2F8052]/40 bg-[#E2F2E8]/40 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-[#64756B]">
              <span className="text-[#172B24] font-medium block">Requirement Document (PDF, MD, TXT, DOCX)</span>
              {pendingDocFile ? (
                <span className="text-[11px] font-semibold text-[#276B45]">
                  New file queued for upload: {pendingDocFile.name}
                </span>
              ) : editingTask?.has_requirement_document ? (
                <span className="text-[11px] text-[#276B45]">
                  Stored &amp; previewable: {taskForm.requirement_doc_name}
                </span>
              ) : taskForm.requirement_doc_name ? (
                <span className="text-[11px] text-amber-800">
                  {taskForm.requirement_doc_name} — Upload PDF to enable preview.
                </span>
              ) : (
                <span className="text-[11px] text-[#64756B]">No document uploaded yet.</span>
              )}
            </div>
            <label className="py-1.5 px-3 rounded-lg bg-white border border-[#E5EBE7] hover:bg-[#E2F2E8] text-xs font-semibold text-[#172B24] cursor-pointer transition-colors">
              <span>{parseLoading ? 'Parsing...' : 'Upload PDF / Doc'}</span>
              <input
                type="file"
                accept=".md,.markdown,.txt,.pdf,.docx"
                onChange={handleDocUpload}
                className="hidden"
              />
            </label>
          </div>

          <Input
            label="Task Title *"
            value={taskForm.title}
            onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
            required
          />

          <Textarea
            label="Instructions & Description *"
            rows={3}
            value={taskForm.description}
            onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
            required
          />

          <div className="grid grid-cols-3 gap-3">
            <Select
              label="Priority"
              value={taskForm.priority}
              onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
              options={[
                { label: 'Low', value: 'low' },
                { label: 'Medium', value: 'medium' },
                { label: 'High', value: 'high' },
                { label: 'Urgent', value: 'urgent' },
              ]}
            />

            <Select
              label="Task Status"
              value={taskForm.status}
              onChange={(e) => setTaskForm({ ...taskForm, status: e.target.value })}
              options={[
                { label: 'Not Started', value: 'not_started' },
                { label: 'In Progress', value: 'in_progress' },
                { label: 'Submitted', value: 'submitted' },
                { label: 'Under Review', value: 'under_review' },
                { label: 'Revision Required', value: 'revision_required' },
                { label: 'Approved', value: 'approved' },
                { label: 'Overdue', value: 'overdue' },
              ]}
            />

            <Input
              label="Deadline"
              type="datetime-local"
              value={taskForm.deadline}
              onChange={(e) => setTaskForm({ ...taskForm, deadline: e.target.value })}
            />
          </div>

          <div className="p-3 rounded-xl bg-[#E2F2E8]/60 border border-[#2F8052]/30 flex items-center justify-between">
            <label className="flex items-center gap-2.5 text-xs text-[#172B24] cursor-pointer">
              <input
                type="checkbox"
                checked={taskForm.is_mandatory}
                onChange={(e) => setTaskForm({ ...taskForm, is_mandatory: e.target.checked })}
                className="rounded border-[#E5EBE7] text-[#2F8052] focus:ring-0"
              />
              <div>
                <span className="font-semibold text-[#2F8052]">Phase 1 • Week 1 Mandatory Challenge</span>
                <span className="text-[11px] text-[#64756B] block">Required for students to qualify for the Week 1 Completion Badge</span>
              </div>
            </label>
            <span className="text-[10px] px-2 py-0.5 rounded font-mono font-bold bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/30">
              P1 • W1
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Domain Workspace *"
              value={taskForm.domain_id}
              onChange={(e) => setTaskForm({ ...taskForm, domain_id: e.target.value })}
              options={[
                { label: 'Choose a Domain Workspace...', value: '' },
                ...domainOptions.map((d) => ({
                  label: d.name,
                  value: String(d.id),
                })),
              ]}
              required
            />

            <Select
              label="Assignment Target"
              value={taskForm.assignment_type}
              onChange={(e) => setTaskForm({ ...taskForm, assignment_type: e.target.value })}
              options={[
                { label: 'All Students in Workspace (Open pool)', value: 'all' },
                { label: 'Specific Student', value: 'individual' },
                { label: 'Team', value: 'team' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-3">
            {taskForm.assignment_type === 'individual' ? (
              <div className="space-y-2 p-3 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8]">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#172B24] flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#2F8052]" />
                    Target Specific Students in this Domain
                    <span className="text-[11px] text-[#64756B]">
                      ({(taskForm.assigned_user_ids || []).length} of {domainStudents.length} selected)
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setTaskForm({
                          ...taskForm,
                          assigned_user_ids: domainStudents.map((s) => s.user_id),
                        })
                      }
                      className="text-[11px] text-[#2F8052] hover:underline font-semibold"
                    >
                      Select All
                    </button>
                    <span className="text-[#E5EBE7]">|</span>
                    <button
                      type="button"
                      onClick={() => setTaskForm({ ...taskForm, assigned_user_ids: [] })}
                      className="text-[11px] text-[#64756B] hover:text-[#172B24]"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {domainStudentsLoading ? (
                  <div className="py-3 text-center text-xs text-[#64756B]">Loading domain members...</div>
                ) : domainStudents.length === 0 ? (
                  <div className="py-3 text-center text-xs text-[#64756B]">
                    No students currently enrolled in this domain workspace.
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#64756B]" />
                      <input
                        type="text"
                        placeholder="Filter domain students by name or ID..."
                        value={studentSearchTerm}
                        onChange={(e) => setStudentSearchTerm(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 bg-white border border-[#E5EBE7] rounded-lg text-xs text-[#172B24] placeholder-[#64756B]/60 focus:outline-none focus:border-[#2F8052]"
                      />
                    </div>

                    <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                      {domainStudents
                        .filter((s) => {
                          if (!studentSearchTerm) return true;
                          const term = studentSearchTerm.toLowerCase();
                          return (
                            (s.full_name && s.full_name.toLowerCase().includes(term)) ||
                            (s.student_id && s.student_id.toLowerCase().includes(term)) ||
                            (s.email && s.email.toLowerCase().includes(term))
                          );
                        })
                        .map((s) => {
                          const isSelected = (taskForm.assigned_user_ids || []).includes(s.user_id);
                          return (
                            <div
                              key={s.user_id}
                              onClick={() => {
                                const current = taskForm.assigned_user_ids || [];
                                const updated = isSelected
                                  ? current.filter((id) => id !== s.user_id)
                                  : [...current, s.user_id];
                                setTaskForm({ ...taskForm, assigned_user_ids: updated });
                              }}
                              className={`flex items-center justify-between p-2 rounded-lg cursor-pointer text-xs border transition-colors ${
                                isSelected
                                  ? 'bg-[#E2F2E8] border-[#2F8052]/40 text-[#172B24] font-medium'
                                  : 'bg-white border-[#E5EBE7] text-[#172B24] hover:bg-[#E2F2E8]'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <div
                                  className={`w-4 h-4 rounded flex items-center justify-center border text-[10px] ${
                                    isSelected
                                      ? 'bg-[#2F8052] text-white border-[#2F8052] font-bold'
                                      : 'border-[#E5EBE7] text-transparent'
                                  }`}
                                >
                                  ✓
                                </div>
                                <span className="truncate text-[#172B24]">{s.full_name}</span>
                                <span className="text-[11px] text-[#64756B] font-mono">({s.student_id})</span>
                              </div>
                              {s.team_name && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#E2F2E8] text-[#2F8052]">
                                  {s.team_name}
                                </span>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  </>
                )}
              </div>
            ) : taskForm.assignment_type === 'team' ? (
              <Select
                label="Assign Team"
                value={taskForm.assigned_team_id}
                onChange={(e) => setTaskForm({ ...taskForm, assigned_team_id: e.target.value })}
                options={[
                  { label: 'Choose a team...', value: '' },
                  ...teams.map((t) => ({ label: t.name, value: String(t.id) })),
                ]}
              />
            ) : (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-[#E2F2E8] border border-[#2F8052]/20 text-xs text-[#2F8052]">
                <Users className="w-4 h-4 shrink-0" />
                <span>
                  Open to all {domainStudents.length > 0 ? `${domainStudents.length} ` : ''}students enrolled in this domain workspace.
                </span>
              </div>
            )}
          </div>

          {/* Checklist Manager in Edit Modal */}
          <div className="border-t border-[#E5EBE7] pt-4 space-y-2">
            <label className="block text-xs font-semibold text-[#172B24]">
              To-Do Checklist ({taskForm.checklist.length} items)
            </label>

            {taskForm.checklist.length > 0 && (
              <div className="max-h-48 overflow-y-auto space-y-1.5 p-2 rounded-lg bg-[#F7FAF8] border border-[#E5EBE7]">
                {taskForm.checklist.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 p-2 rounded bg-white border border-[#E5EBE7] text-xs text-[#172B24]"
                  >
                    <span className={`truncate flex-1 ${item.completed ? 'line-through text-[#64756B]' : ''}`}>
                      {item.text}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeChecklistItem(item.id)}
                      className="text-rose-600 hover:text-rose-800 p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <Input
                placeholder="Add checklist item..."
                value={newChecklistText}
                onChange={(e) => setNewChecklistText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addManualChecklistItem();
                  }
                }}
              />
              <Button variant="secondary" size="md" onClick={addManualChecklistItem} icon={Plus}>
                Add
              </Button>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="ghost" onClick={() => setEditingTask(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={editLoading}
            >
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* DOMAIN STUDENTS & DEADLINE REMINDER TRACKING MODAL */}
      <Modal
        isOpen={Boolean(trackerTask)}
        onClose={() => {
          setTrackerTask(null);
          setTrackerData(null);
        }}
        title="Milestone Submissions & Deadline Reminder Desk"
        maxWidth="max-w-3xl"
      >
        {trackerLoading || !trackerData ? (
          <div className="py-8">
            <LoadingSpinner text="Loading deliverable submission roster..." />
          </div>
        ) : (
          <div className="space-y-5">
            {/* Task Summary Banner */}
            <div className="p-4 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold text-[#172B24]">{trackerData.title}</span>
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/30">
                    {trackerData.domain_name}
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  {trackerData.deadline ? (
                    <span className="flex items-center gap-1.5 text-[#64756B]">
                      <Clock className="w-3.5 h-3.5 text-[#2F8052]" />
                      Due: {new Date(trackerData.deadline).toLocaleDateString()} at{' '}
                      {new Date(trackerData.deadline).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  ) : (
                    <span className="text-[#64756B]">No deadline set</span>
                  )}
                </div>
              </div>

              {/* Progress & Stat Cards */}
              <div className="grid grid-cols-3 gap-3 pt-1">
                <div className="p-3 rounded-lg bg-white border border-[#E5EBE7] text-center shadow-xs">
                  <div className="text-[11px] text-[#64756B] uppercase tracking-wider font-semibold">Total Assignees</div>
                  <div className="text-xl font-bold text-[#172B24] mt-0.5">{trackerData.total_assignees}</div>
                </div>
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-center shadow-xs">
                  <div className="text-[11px] text-emerald-800 uppercase tracking-wider font-semibold">Submitted</div>
                  <div className="text-xl font-bold text-emerald-700 mt-0.5">{trackerData.submitted_count}</div>
                </div>
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-center shadow-xs">
                  <div className="text-[11px] text-amber-800 uppercase tracking-wider font-semibold">Pending Submission</div>
                  <div className="text-xl font-bold text-amber-700 mt-0.5">{trackerData.pending_count}</div>
                </div>
              </div>

              {/* Progress bar */}
              <div className="pt-1">
                <div className="w-full h-1.5 bg-[#E5EBE7] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300 bg-[#2F8052]"
                    style={{
                      width: `${trackerData.total_assignees > 0 ? Math.round((trackerData.submitted_count / trackerData.total_assignees) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Reminder Controls */}
            <div className="p-4 rounded-xl border border-[#2F8052]/30 bg-[#E2F2E8]/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#2F8052]" />
                  <span className="text-xs font-bold text-[#172B24] uppercase tracking-wider">
                    Targeted Email Reminders (Real SMTP)
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      const unsubmitted = (trackerData.students || [])
                        .filter((s) => !s.has_submitted)
                        .map((s) => s.user_id);
                      setSelectedStudentIds(unsubmitted);
                    }}
                    className="text-[#2F8052] hover:underline font-semibold"
                  >
                    Select All Pending ({trackerData.pending_count})
                  </button>
                  <span className="text-[#E5EBE7]">|</span>
                  <button
                    type="button"
                    onClick={() => setSelectedStudentIds([])}
                    className="text-[#64756B] hover:text-[#172B24]"
                  >
                    Deselect All
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  placeholder="Add optional custom note in reminder email (e.g. Please include your GitHub repo link)..."
                  value={reminderNote}
                  onChange={(e) => setReminderNote(e.target.value)}
                  className="flex-1 px-3 py-2 bg-white border border-[#E5EBE7] rounded-lg text-xs text-[#172B24] placeholder-[#64756B]/60 focus:outline-none focus:border-[#2F8052]"
                />
                <Button
                  variant="primary"
                  onClick={handleSendReminder}
                  disabled={sendingReminder || selectedStudentIds.length === 0}
                  icon={Send}
                  isLoading={sendingReminder}
                >
                  Send to {selectedStudentIds.length} Student(s)
                </Button>
              </div>
            </div>

            {/* Students Table */}
            <div className="border border-[#E5EBE7] rounded-xl overflow-hidden bg-white shadow-xs">
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#F7FAF8] border-b border-[#E5EBE7] text-[#64756B] uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="py-2.5 px-3 w-8">
                        <input
                          type="checkbox"
                          checked={
                            selectedStudentIds.length > 0 &&
                            selectedStudentIds.length === (trackerData.students || []).filter((s) => !s.has_submitted).length
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              const unsubmitted = (trackerData.students || [])
                                .filter((s) => !s.has_submitted)
                                .map((s) => s.user_id);
                              setSelectedStudentIds(unsubmitted);
                            } else {
                              setSelectedStudentIds([]);
                            }
                          }}
                          className="rounded border-[#E5EBE7] text-[#2F8052] focus:ring-0 cursor-pointer"
                        />
                      </th>
                      <th className="py-2.5 px-3">Student Name</th>
                      <th className="py-2.5 px-3">Student ID</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Reminder History</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5EBE7]">
                    {trackerData.students.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-xs text-[#64756B]">
                          No students currently enrolled in this domain workspace.
                        </td>
                      </tr>
                    ) : (
                      trackerData.students.map((student) => {
                        const isSelected = selectedStudentIds.includes(student.user_id);
                        return (
                          <tr
                            key={student.user_id}
                            className={`hover:bg-[#F7FAF8] transition-colors ${
                              student.has_submitted ? 'opacity-70' : ''
                            }`}
                          >
                            <td className="py-2 px-3">
                              {!student.has_submitted ? (
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {
                                    if (isSelected) {
                                      setSelectedStudentIds(selectedStudentIds.filter((id) => id !== student.user_id));
                                    } else {
                                      setSelectedStudentIds([...selectedStudentIds, student.user_id]);
                                    }
                                  }}
                                  className="rounded border-[#E5EBE7] text-[#2F8052] focus:ring-0 cursor-pointer"
                                />
                              ) : (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              )}
                            </td>
                            <td className="py-2 px-3 font-semibold text-[#172B24]">
                              <div className="flex items-center gap-2.5">
                                <UserAvatar
                                  avatarUrl={student.avatar_url}
                                  name={student.full_name || student.email}
                                  size="xs"
                                  shape="circle"
                                  tone="accent"
                                />
                                <div>
                                  <div>{student.full_name}</div>
                                  <div className="text-[10px] text-[#64756B]">{student.email}</div>
                                </div>
                              </div>
                            </td>
                            <td className="py-2 px-3 text-[#64756B] font-mono">{student.student_id}</td>
                            <td className="py-2 px-3">
                              {student.has_submitted ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  <Check className="w-3 h-3" />
                                  Submitted
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                  <Clock className="w-3 h-3" />
                                  Pending
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-[#64756B]">
                              {student.last_reminder_sent_at ? (
                                <span className="text-[11px] text-amber-800">
                                  Sent {new Date(student.last_reminder_sent_at).toLocaleDateString()}
                                </span>
                              ) : (
                                <span className="text-[11px] text-[#64756B]">None yet</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* ADMIN READ-ONLY TASK SPECIFICATION MODAL */}
      {isAdmin && (
        <Modal
          isOpen={Boolean(specDetailTask)}
          onClose={() => setSpecDetailTask(null)}
          title={specDetailTask ? specDetailTask.title : 'Task Specification'}
          maxWidth="max-w-2xl"
        >
          {specDetailTask && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={specDetailTask.priority} />
                <StatusBadge status={specDetailTask.status} />
                {getDomainBadge(specDetailTask)}
                <span className="text-[11px] text-[#64756B] ml-auto">
                  Phase {specDetailTask.phase_number || 1} &middot; Week {specDetailTask.week_number || 1}
                </span>
              </div>

              <div className="rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] p-4 space-y-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#64756B]">
                  Instructions &amp; Description
                </span>
                <p className="text-xs text-[#172B24] leading-relaxed whitespace-pre-line">
                  {specDetailTask.description || 'No description provided.'}
                </p>
              </div>

              {/* Document Section */}
              <div className="rounded-xl border border-[#E5EBE7] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#64756B] block">
                    Requirement Document
                  </span>
                  {specDetailTask.has_requirement_document ? (
                    <span className="text-xs font-semibold text-[#172B24] truncate block mt-0.5">
                      {specDetailTask.requirement_doc_name}
                    </span>
                  ) : specDetailTask.has_document && specDetailTask.related_resource ? (
                    <span className="text-xs font-semibold text-[#172B24] truncate block mt-0.5">
                      {specDetailTask.related_resource.title || specDetailTask.related_resource.filename}
                    </span>
                  ) : specDetailTask.requirement_doc_name ? (
                    <span className="text-xs font-medium text-amber-800 block mt-0.5">
                      {specDetailTask.requirement_doc_name} — Upload PDF to enable preview.
                    </span>
                  ) : (
                    <span className="text-xs text-[#64756B] block mt-0.5">No document attached.</span>
                  )}
                </div>

                {specDetailTask.has_requirement_document || (specDetailTask.has_document && specDetailTask.related_resource) ? (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={Eye}
                    onClick={() => openAdminDocumentPreview(specDetailTask)}
                  >
                    Preview Document
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={UploadCloud}
                    onClick={() => {
                      const t = specDetailTask;
                      setSpecDetailTask(null);
                      handleOpenEdit(t);
                    }}
                  >
                    Upload Document
                  </Button>
                )}
              </div>

              {/* Read-Only Requirements Specification (zero admin checkboxes) */}
              <div className="rounded-xl border border-[#E5EBE7] bg-white p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#64756B]">
                    Requirements Specification (Read-Only for Admins)
                  </span>
                  <span className="text-[11px] font-semibold text-[#2F8052]">
                    {(specDetailTask.checklist || []).length} item{(specDetailTask.checklist || []).length === 1 ? '' : 's'}
                  </span>
                </div>
                {(specDetailTask.checklist || []).length === 0 ? (
                  <p className="text-xs text-[#64756B]">No checklist requirements defined for this task.</p>
                ) : (
                  <ol className="space-y-2 pl-0 list-none">
                    {(specDetailTask.checklist || []).map((item, idx) => (
                      <li
                        key={item.id || idx}
                        className="flex items-start gap-2.5 rounded-lg bg-[#F7FAF8] border border-[#E5EBE7] px-3 py-2 text-xs text-[#172B24]"
                      >
                        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#E2F2E8] text-[10px] font-bold text-[#276B45]">
                          {idx + 1}
                        </span>
                        <span className="leading-relaxed">{item.text}</span>
                      </li>
                    ))}
                  </ol>
                )}
                <p className="text-[11px] text-[#64756B]">
                  Students check off these requirements individually in the Student Portal. To inspect per-student completion, use <strong>Track</strong>.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E5EBE7]">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={Edit3}
                  onClick={() => {
                    const t = specDetailTask;
                    setSpecDetailTask(null);
                    handleOpenEdit(t);
                  }}
                >
                  Edit Task
                </Button>
                <Button variant="primary" size="sm" onClick={() => setSpecDetailTask(null)}>
                  Close
                </Button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* ADMIN IN-APP DOCUMENT PREVIEW MODAL */}
      {isAdmin && adminPreviewResource && (
        <ResourcePreviewModal
          resource={adminPreviewResource}
          onClose={() => setAdminPreviewResource(null)}
          onDownload={() => {
            if (adminPreviewResource.source === 'task') {
              tasksAPI.downloadDocument(adminPreviewResource.taskId, adminPreviewResource.fileName);
            } else if (adminPreviewResource.source === 'session') {
              sessionResourcesAPI.downloadFile(
                adminPreviewResource.sessionId,
                adminPreviewResource.id,
                adminPreviewResource.fileName
              );
            }
          }}
        />
      )}

      {/* STUDENT IN-PLACE TASK DETAILS, SUBMISSION & DOCUMENT PREVIEW MODALS */}
      {!isAdmin && activeStudentModalTask && (
        <TaskDetailsAndSubmitModal
          task={activeStudentModalTask}
          initialMode={studentModalMode}
          onClose={() => setStudentModalTaskId(null)}
          onOpenDocument={(t) => setDocPreviewTask(t)}
          onToggleChecklist={handleToggleChecklist}
          onSubmitted={fetchTasks}
        />
      )}

      {!isAdmin && docPreviewTask && (
        <TaskDocumentPreviewModal
          task={docPreviewTask}
          onClose={() => setDocPreviewTask(null)}
        />
      )}
    </div>
  );
};

export default TasksListPage;
