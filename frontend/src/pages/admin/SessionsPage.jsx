import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { sessionsAPI, curriculumAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import { LoadingSpinner, Modal } from '../../components/common/StatCard';
import { AdminStatusPill, AdminEmptyState } from '../../components/admin/AdminUI';
import {
  Plus,
  Pencil,
  Check,
  Archive,
  RotateCcw,
  ArrowLeft,
  Calendar,
  Lock,
  Trash2,
  CheckSquare,
} from 'lucide-react';
import toast from 'react-hot-toast';

const formatUpdatedDate = (iso) => {
  if (!iso) return '—';
  try {
    const dt = new Date(iso);
    const day = String(dt.getDate()).padStart(2, '0');
    const month = dt.toLocaleString('en-US', { month: 'short' });
    const year = dt.getFullYear();
    return `${day}-${month}-${year}`;
  } catch {
    return '—';
  }
};

const formatScheduleShort = (iso) => {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: '2-digit',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '—';
  }
};

const formatSessionTitle = (sess) => {
  const num = String(sess.session_number || 1).padStart(2, '0');
  const raw = (sess.title || '').trim();
  const stripped = raw.replace(/^session\s*0?\d+\s*[:—-]\s*/i, '').trim();
  return `Session ${num} — ${stripped || raw || 'Untitled Session'}`;
};

export const SessionsPage = () => {
  const { isDomainAdmin, isGlobalAdmin } = useAuth();
  const { currentDomain, domains, allDomains } = useDomain();

  const authorizedDomains = useMemo(
    () => (isGlobalAdmin && allDomains.length > 0 ? allDomains : domains),
    [isGlobalAdmin, allDomains, domains]
  );
  const hasNoAssignedDomains = isDomainAdmin && authorizedDomains.length === 0;

  const [sessions, setSessions] = useState([]);
  const [activeCount, setActiveCount] = useState(0);
  const [archivedCount, setArchivedCount] = useState(0);
  const [viewFilter, setViewFilter] = useState('active'); // 'active' | 'archived'
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState(null);
  const [restoringId, setRestoringId] = useState(null);
  const [confirmDeleteSession, setConfirmDeleteSession] = useState(null);
  const [deletingSession, setDeletingSession] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState(null);

  // Bulk Selection & Deletion state
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedSessionIds, setSelectedSessionIds] = useState([]);
  const [unlinkTasksOnDelete, setUnlinkTasksOnDelete] = useState(true);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkArchiving, setBulkArchiving] = useState(false);
  const [bulkRestoring, setBulkRestoring] = useState(false);

  // Full-page structured Create / Edit Session view state
  const [formMode, setFormMode] = useState(null); // null | 'create' | 'edit'
  const [editingSession, setEditingSession] = useState(null);
  const [saving, setSaving] = useState(false);
  const [phases, setPhases] = useState([]);
  const [weeks, setWeeks] = useState([]);

  const [form, setForm] = useState({
    domain_id: '',
    phase_number: '1',
    week_number: '1',
    session_number: '1',
    title: '',
    description: '',
    agenda: '',
    objectives: '',
    practical_activities: '',
    scheduled_at: '',
    duration_minutes: '',
    meeting_link: '',
    is_published: false,
  });

  const fetchSessions = useCallback(async () => {
    if (hasNoAssignedDomains) {
      setSessions([]);
      setActiveCount(0);
      setArchivedCount(0);
      setLoading(false);
      return;
    }
    if (!currentDomain && authorizedDomains.length === 0) {
      setSessions([]);
      setActiveCount(0);
      setArchivedCount(0);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const params = {
        ...(currentDomain ? { domain_id: currentDomain.id } : {}),
        ...(viewFilter === 'archived' ? { archived_only: true } : {}),
      };
      const res = await sessionsAPI.list(params);
      setSessions(res.data?.items || []);
      setActiveCount(typeof res.data?.active_count === 'number' ? res.data.active_count : 0);
      setArchivedCount(typeof res.data?.archived_count === 'number' ? res.data.archived_count : 0);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load sessions');
    } finally {
      setLoading(false);
    }
  }, [currentDomain, authorizedDomains.length, hasNoAssignedDomains, viewFilter]);

  useEffect(() => {
    setSelectedSessionIds([]);
    fetchSessions();
  }, [fetchSessions]);

  // Load phases for selected domain when form is open
  useEffect(() => {
    const did = Number(form.domain_id);
    if (!formMode || !did) {
      setPhases([]);
      return;
    }
    curriculumAPI
      .listPhases({ domain_id: did, include_unpublished: true })
      .then((res) => setPhases(Array.isArray(res.data) ? res.data : res.data?.items || []))
      .catch(() => setPhases([]));
  }, [formMode, form.domain_id]);

  // Load weeks for selected domain + phase
  useEffect(() => {
    const did = Number(form.domain_id);
    const pnum = Number(form.phase_number);
    if (!formMode || !did || !pnum) {
      setWeeks([]);
      return;
    }
    curriculumAPI
      .listWeeks({ domain_id: did, phase_number: pnum })
      .then((res) => setWeeks(Array.isArray(res.data) ? res.data : res.data?.items || []))
      .catch(() => setWeeks([]));
  }, [formMode, form.domain_id, form.phase_number]);

  const openCreateForm = () => {
    const defaultDomainId = currentDomain?.id || authorizedDomains[0]?.id || '';
    const existingNums = sessions
      .filter((s) => (!defaultDomainId || s.domain_id === defaultDomainId) && (s.phase_number || 1) === 1 && (s.week_number || 1) === 1)
      .map((s) => s.session_number);
    let nextNum = 1;
    while (existingNums.includes(nextNum)) nextNum += 1;

    setEditingSession(null);
    setForm({
      domain_id: defaultDomainId ? String(defaultDomainId) : '',
      phase_number: '1',
      week_number: '1',
      session_number: String(nextNum),
      title: '',
      description: '',
      agenda: '',
      objectives: '',
      practical_activities: '',
      scheduled_at: '',
      duration_minutes: '',
      meeting_link: '',
      is_published: false,
    });
    setFormMode('create');
  };

  const openEditForm = (sess) => {
    const objText =
      sess.objectives_text ||
      (Array.isArray(sess.objectives) ? sess.objectives.join('\n') : sess.objectives || '');

    setEditingSession(sess);
    setForm({
      domain_id: sess.domain_id ? String(sess.domain_id) : '',
      phase_number: String(sess.phase_number || 1),
      week_number: String(sess.week_number || 1),
      session_number: String(sess.session_number || 1),
      title: sess.title || '',
      description: sess.description || '',
      agenda: sess.agenda || '',
      objectives: objText,
      practical_activities: sess.practical_activities || '',
      scheduled_at: sess.scheduled_at ? sess.scheduled_at.slice(0, 16) : '',
      duration_minutes: sess.duration_minutes ? String(sess.duration_minutes) : '',
      meeting_link: sess.meeting_link || '',
      is_published: Boolean(sess.is_published),
    });
    setFormMode('edit');
  };

  const handleSubmitForm = async (e, publishOverride = null) => {
    if (e) e.preventDefault();
    if (!form.title.trim()) {
      toast.error('Session title is required.');
      return;
    }
    const domainId = Number(form.domain_id);
    if (!domainId) {
      toast.error('Please select a domain.');
      return;
    }
    const sessNum = Number(form.session_number);
    if (!sessNum || sessNum < 1) {
      toast.error('Session number must be at least 1.');
      return;
    }

    const parsedObjectives = form.objectives
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const nextPublished = publishOverride !== null ? publishOverride : form.is_published;
    const durationVal = form.duration_minutes ? Number(form.duration_minutes) : null;

    const payload = {
      domain_id: domainId,
      phase_number: Number(form.phase_number) || 1,
      week_number: Number(form.week_number) || 1,
      session_number: sessNum,
      title: form.title.trim(),
      description: form.description.trim() || null,
      agenda: form.agenda.trim() || null,
      objectives: parsedObjectives,
      practical_activities: form.practical_activities.trim() || null,
      scheduled_at: form.scheduled_at ? new Date(form.scheduled_at).toISOString() : null,
      duration_minutes: durationVal && durationVal > 0 ? durationVal : null,
      meeting_link: form.meeting_link.trim() || null,
      is_published: nextPublished,
    };

    try {
      setSaving(true);
      if (formMode === 'edit' && editingSession?.id) {
        // Omit `resources` so all attached session resources remain 100% untouched
        await sessionsAPI.update(editingSession.id, payload);
        toast.success('Session updated successfully.');
      } else {
        await sessionsAPI.create(payload);
        toast.success(nextPublished ? 'Session published.' : 'Session saved as draft.');
      }
      setFormMode(null);
      setEditingSession(null);
      await fetchSessions();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save session.');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublish = async (sess) => {
    try {
      setTogglingId(sess.id);
      const next = !sess.is_published;
      await sessionsAPI.update(sess.id, { is_published: next });
      toast.success(next ? 'Session published.' : 'Session moved to draft.');
      await fetchSessions();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update session status.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleArchive = async (sess) => {
    const resCount = typeof sess.resources_count === 'number' ? sess.resources_count : (sess.resources || []).length;
    const resNote = resCount > 0 ? ` Its ${resCount} attached resource(s) and linked tasks will be hidden from students until restored.` : ' Attached historical resources and tasks will be preserved.';
    if (!window.confirm(`Archive "${formatSessionTitle(sess)}"?${resNote}`)) {
      return;
    }
    try {
      await sessionsAPI.delete(sess.id);
      toast.success('Session archived safely. You can restore it anytime from Archived.');
      await fetchSessions();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to archive session.');
    }
  };

  const handleRestore = async (sess, publish = false) => {
    const modeText = publish
      ? 'restore and publish (immediately visible to enrolled students)'
      : 'restore as a Draft (review before publishing to students)';
    if (!window.confirm(`Are you sure you want to ${modeText} "${formatSessionTitle(sess)}"?`)) {
      return;
    }
    try {
      setRestoringId(sess.id);
      const res = await sessionsAPI.restore(sess.id, { publish });
      toast.success(res.data?.message || (publish ? 'Session restored and published.' : 'Session restored as draft.'));
      await fetchSessions();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to restore session.');
    } finally {
      setRestoringId(null);
    }
  };

  const toggleSelectionMode = () => {
    if (selectionMode) {
      setSelectionMode(false);
      setSelectedSessionIds([]);
    } else {
      setSelectionMode(true);
    }
  };

  const toggleSelectSession = (id) => {
    setSelectedSessionIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedSessionIds.length === sessions.length && sessions.length > 0) {
      setSelectedSessionIds([]);
    } else {
      setSelectedSessionIds(sessions.map((s) => s.id));
    }
  };

  const handleBulkArchive = async () => {
    if (selectedSessionIds.length === 0) return;
    if (
      !window.confirm(
        `Archive ${selectedSessionIds.length} selected session(s)? Attached resources and linked tasks will be safely preserved.`
      )
    ) {
      return;
    }

    try {
      setBulkArchiving(true);
      const results = await Promise.allSettled(
        selectedSessionIds.map((id) => sessionsAPI.delete(id, false))
      );
      const succeeded = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.length - succeeded;
      if (succeeded > 0 && failed === 0) {
        toast.success(`Archived ${succeeded} session(s) safely.`);
      } else if (succeeded > 0) {
        toast.success(`Archived ${succeeded} session(s). ${failed} failed.`);
      } else {
        toast.error('Failed to archive selected sessions.');
      }
      setSelectedSessionIds([]);
      await fetchSessions();
    } catch {
      toast.error('Error during bulk archive.');
    } finally {
      setBulkArchiving(false);
    }
  };

  const handleBulkRestore = async () => {
    if (selectedSessionIds.length === 0) return;
    if (!window.confirm(`Restore ${selectedSessionIds.length} selected session(s) as Drafts?`)) {
      return;
    }

    try {
      setBulkRestoring(true);
      const results = await Promise.allSettled(
        selectedSessionIds.map((id) => sessionsAPI.restore(id, { publish: false }))
      );
      const succeeded = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.length - succeeded;
      if (succeeded > 0 && failed === 0) {
        toast.success(`Restored ${succeeded} session(s) as Draft.`);
      } else if (succeeded > 0) {
        toast.success(`Restored ${succeeded} session(s). ${failed} failed.`);
      } else {
        toast.error('Failed to restore selected sessions.');
      }
      setSelectedSessionIds([]);
      await fetchSessions();
    } catch {
      toast.error('Error during bulk restore.');
    } finally {
      setBulkRestoring(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedSessionIds.length === 0) return;
    try {
      setBulkDeleting(true);
      const results = await Promise.allSettled(
        selectedSessionIds.map((id) => sessionsAPI.delete(id, true, unlinkTasksOnDelete))
      );
      const succeeded = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.length - succeeded;

      if (succeeded > 0 && failed === 0) {
        toast.success(`Permanently deleted ${succeeded} session(s).`);
      } else if (succeeded > 0) {
        toast.success(`Deleted ${succeeded} session(s). ${failed} could not be deleted.`);
      } else {
        const firstError = results.find((r) => r.status === 'rejected')?.reason?.response?.data
          ?.detail;
        toast.error(firstError || 'Failed to delete selected sessions.');
      }
      setShowBulkDeleteModal(false);
      setSelectedSessionIds([]);
      await fetchSessions();
    } catch {
      toast.error('Error during bulk delete.');
    } finally {
      setBulkDeleting(false);
    }
  };

  const handlePermanentDeleteSession = async (forceUnlink = unlinkTasksOnDelete) => {
    if (!confirmDeleteSession) return;
    try {
      setDeletingSession(true);
      setDeleteErrorMessage(null);
      await sessionsAPI.delete(confirmDeleteSession.id, true, forceUnlink);
      toast.success('Session permanently deleted.');
      setConfirmDeleteSession(null);
      await fetchSessions();
    } catch (err) {
      const detail = err.response?.data?.detail || 'Failed to permanently delete session.';
      setDeleteErrorMessage(detail);
      toast.error(detail);
    } finally {
      setDeletingSession(false);
    }
  };

  // -------------------------------------------------------------------------
  // CREATE / EDIT STRUCTURED FORM VIEW
  // -------------------------------------------------------------------------
  if (formMode) {
    return (
      <div className="flex-1 flex flex-col bg-[#F7FAF8] min-h-screen">
        <TopBar
          title={formMode === 'edit' ? 'Edit Session' : 'Create Session'}
          subtitle={
            currentDomain
              ? `${currentDomain.name} · Structured session editor`
              : 'Structured session editor'
          }
        />

        <div className="p-4 sm:p-6 lg:p-8 max-w-5xl w-full space-y-6">
          <div>
            <button
              type="button"
              onClick={() => {
                setFormMode(null);
                setEditingSession(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2F8052] hover:underline mb-3"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Sessions
            </button>
            <h1 className="font-['Manrope'] text-2xl md:text-[30px] font-extrabold tracking-[-0.03em] text-[#172B24]">
              {formMode === 'edit' ? 'Edit Session' : 'Create Session'}
            </h1>
            <p className="mt-1 text-xs text-[#64756B]">
              Complete the structured session information below. Required fields are marked.
            </p>
          </div>

          <form onSubmit={(e) => handleSubmitForm(e)} className="space-y-5">
            {/* Section 1: Basic Information */}
            <section className="rounded-2xl border border-[#E5EBE7] bg-white p-6 shadow-[0_5px_18px_rgba(32,70,49,0.03)] space-y-5">
              <div>
                <h2 className="font-['Manrope'] text-sm font-extrabold text-[#172B24]">
                  Basic Information
                </h2>
                <p className="mt-0.5 text-xs text-[#64756B]">
                  Core identity and placement within the learning journey.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                  Session Title *
                  <input
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="e.g. Linux Environment Fundamentals"
                    className="h-10 rounded-xl border border-[#E5EBE7] bg-white px-3.5 text-xs font-medium text-[#172B24] outline-none focus:border-[#2F8052]"
                  />
                </label>

                <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                  Session Number *
                  <input
                    type="number"
                    min="1"
                    required
                    value={form.session_number}
                    onChange={(e) => setForm((p) => ({ ...p, session_number: e.target.value }))}
                    placeholder="1"
                    className="h-10 rounded-xl border border-[#E5EBE7] bg-white px-3.5 text-xs font-medium text-[#172B24] outline-none focus:border-[#2F8052]"
                  />
                </label>

                <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                  Domain *
                  <select
                    required
                    disabled={formMode === 'edit'}
                    value={form.domain_id}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        domain_id: e.target.value,
                        phase_number: '1',
                        week_number: '1',
                      }))
                    }
                    className="h-10 rounded-xl border border-[#E5EBE7] bg-white px-3.5 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052] disabled:bg-[#F7FAF8] disabled:text-[#64756B]"
                  >
                    <option value="">Select a domain</option>
                    {authorizedDomains.map((dom) => (
                      <option key={dom.id} value={String(dom.id)}>
                        {dom.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                    Parent Phase
                    <select
                      value={form.phase_number}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, phase_number: e.target.value, week_number: '1' }))
                      }
                      className="h-10 rounded-xl border border-[#E5EBE7] bg-white px-3 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052]"
                    >
                      {phases.length > 0 ? (
                        phases.map((ph) => (
                          <option key={ph.id} value={String(ph.phase_number)}>
                            Phase {ph.phase_number}: {ph.title}
                          </option>
                        ))
                      ) : (
                        <option value="1">Phase 1</option>
                      )}
                    </select>
                  </label>

                  <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                    Week
                    <select
                      value={form.week_number}
                      onChange={(e) => setForm((p) => ({ ...p, week_number: e.target.value }))}
                      className="h-10 rounded-xl border border-[#E5EBE7] bg-white px-3 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052]"
                    >
                      {weeks.length > 0 ? (
                        weeks.map((wk) => (
                          <option key={wk.id} value={String(wk.week_number)}>
                            Week {wk.week_number}: {wk.title}
                          </option>
                        ))
                      ) : (
                        <option value="1">Week 1</option>
                      )}
                    </select>
                  </label>
                </div>
              </div>

              <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                Description
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Concise summary of what students will practice in this session..."
                  className="rounded-xl border border-[#E5EBE7] bg-white px-3.5 py-2.5 text-xs font-medium text-[#172B24] outline-none focus:border-[#2F8052]"
                />
              </label>
            </section>

            {/* Section 2: Learning Content */}
            <section className="rounded-2xl border border-[#E5EBE7] bg-white p-6 shadow-[0_5px_18px_rgba(32,70,49,0.03)] space-y-5">
              <div>
                <h2 className="font-['Manrope'] text-sm font-extrabold text-[#172B24]">
                  Learning Content
                </h2>
                <p className="mt-0.5 text-xs text-[#64756B]">
                  Define what the session covers and what students should achieve.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                  Topics Covered
                  <textarea
                    rows={4}
                    value={form.agenda}
                    onChange={(e) => setForm((p) => ({ ...p, agenda: e.target.value }))}
                    placeholder="Key concepts, architecture walkthroughs, or hands-on labs..."
                    className="rounded-xl border border-[#E5EBE7] bg-white px-3.5 py-2.5 text-xs font-medium text-[#172B24] outline-none focus:border-[#2F8052]"
                  />
                </label>

                <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                  Learning Objectives (one per line)
                  <textarea
                    rows={4}
                    value={form.objectives}
                    onChange={(e) => setForm((p) => ({ ...p, objectives: e.target.value }))}
                    placeholder="Understand core concepts&#10;Build a repeatable workflow"
                    className="rounded-xl border border-[#E5EBE7] bg-white px-3.5 py-2.5 text-xs font-medium text-[#172B24] outline-none focus:border-[#2F8052]"
                  />
                </label>
              </div>

              <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                Optional Instructions
                <textarea
                  rows={3}
                  value={form.practical_activities}
                  onChange={(e) => setForm((p) => ({ ...p, practical_activities: e.target.value }))}
                  placeholder="Prerequisites, setup notes, or session preparation instructions..."
                  className="rounded-xl border border-[#E5EBE7] bg-white px-3.5 py-2.5 text-xs font-medium text-[#172B24] outline-none focus:border-[#2F8052]"
                />
              </label>
            </section>

            {/* Section 3: Scheduling */}
            <section className="rounded-2xl border border-[#E5EBE7] bg-white p-6 shadow-[0_5px_18px_rgba(32,70,49,0.03)] space-y-5">
              <div>
                <h2 className="font-['Manrope'] text-sm font-extrabold text-[#172B24]">
                  Scheduling
                </h2>
                <p className="mt-0.5 text-xs text-[#64756B]">
                  Session timing, duration, live meeting link, and publication state.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                  Scheduled Date &amp; Time
                  <input
                    type="datetime-local"
                    value={form.scheduled_at}
                    onChange={(e) => setForm((p) => ({ ...p, scheduled_at: e.target.value }))}
                    className="h-10 rounded-xl border border-[#E5EBE7] bg-white px-3.5 text-xs font-medium text-[#172B24] outline-none focus:border-[#2F8052]"
                  />
                </label>

                <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                  Duration (minutes)
                  <input
                    type="number"
                    min="5"
                    max="600"
                    value={form.duration_minutes}
                    onChange={(e) => setForm((p) => ({ ...p, duration_minutes: e.target.value }))}
                    placeholder="e.g. 90"
                    className="h-10 rounded-xl border border-[#E5EBE7] bg-white px-3.5 text-xs font-medium text-[#172B24] outline-none focus:border-[#2F8052]"
                  />
                </label>

                <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                  Status
                  <select
                    value={form.is_published ? 'published' : 'draft'}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, is_published: e.target.value === 'published' }))
                    }
                    className="h-10 rounded-xl border border-[#E5EBE7] bg-white px-3.5 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052]"
                  >
                    <option value="draft">Draft</option>
                    <option value="published">Published</option>
                  </select>
                </label>
              </div>

              <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                Meeting Link (Optional)
                <input
                  type="url"
                  value={form.meeting_link}
                  onChange={(e) => setForm((p) => ({ ...p, meeting_link: e.target.value }))}
                  placeholder="https://meet.google.com/..."
                  className="h-10 rounded-xl border border-[#E5EBE7] bg-white px-3.5 text-xs font-medium text-[#172B24] outline-none focus:border-[#2F8052]"
                />
              </label>
            </section>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setFormMode(null);
                  setEditingSession(null);
                }}
              >
                Cancel
              </Button>
              {formMode === 'create' ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={saving}
                    onClick={() => handleSubmitForm(null, false)}
                  >
                    Save as Draft
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    isLoading={saving}
                    onClick={() => handleSubmitForm(null, true)}
                  >
                    Publish Session
                  </Button>
                </>
              ) : (
                <Button type="submit" variant="primary" size="sm" isLoading={saving}>
                  Save Changes
                </Button>
              )}
            </div>
          </form>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // SESSIONS TABLE LIST VIEW
  // -------------------------------------------------------------------------
  return (
    <div className="flex-1 flex flex-col bg-[#F7FAF8] min-h-screen">
      <TopBar
        title="Sessions"
        subtitle={
          currentDomain
            ? `${currentDomain.name} · Scheduled learning sessions`
            : 'Scheduled learning sessions across authorized domains'
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full space-y-6">
        {/* Clean Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-['Manrope'] text-2xl md:text-[32px] font-extrabold tracking-[-0.03em] text-[#172B24] leading-tight">
              Sessions
            </h1>
            <p className="mt-1.5 text-xs sm:text-[13px] text-[#64756B]">
              Manage every session in the selected domain and keep it connected to a parent phase.
            </p>
          </div>

          {!hasNoAssignedDomains && (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex rounded-xl border border-[#E5EBE7] bg-white p-1 shadow-xs">
                <button
                  type="button"
                  onClick={() => setViewFilter('active')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    viewFilter === 'active'
                      ? 'bg-[#2F8052] text-white'
                      : 'text-[#52635A] hover:text-[#172B24]'
                  }`}
                >
                  Active ({activeCount})
                </button>
                <button
                  type="button"
                  onClick={() => setViewFilter('archived')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    viewFilter === 'archived'
                      ? 'bg-[#2F8052] text-white'
                      : 'text-[#52635A] hover:text-[#172B24]'
                  }`}
                >
                  Archived ({archivedCount})
                </button>
              </div>
              {sessions.length > 0 && (
                <Button
                  variant={selectionMode ? 'primary' : 'secondary'}
                  size="sm"
                  icon={CheckSquare}
                  onClick={toggleSelectionMode}
                >
                  {selectionMode ? 'Done Selecting' : 'Select'}
                </Button>
              )}
              <Button variant="primary" size="sm" icon={Plus} onClick={openCreateForm}>
                Add Session
              </Button>
            </div>
          )}
        </div>

        {/* On-Demand Bulk Selection Bar */}
        {!hasNoAssignedDomains && selectionMode && sessions.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#F7FAF8] border border-[#C6E2D1]">
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#172B24] cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedSessionIds.length === sessions.length && sessions.length > 0}
                  onChange={toggleSelectAll}
                  className="w-4 h-4 rounded border-[#C8D6CD] text-[#2F8052] focus:ring-[#2F8052] cursor-pointer"
                />
                <span>Select All ({sessions.length})</span>
              </label>
              <span className="text-xs font-bold text-[#276B45] bg-[#E2F2E8] px-2.5 py-0.5 rounded-full">
                {selectedSessionIds.length} selected
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {viewFilter === 'active' ? (
                <Button
                  variant="secondary"
                  size="sm"
                  icon={Archive}
                  disabled={selectedSessionIds.length === 0}
                  isLoading={bulkArchiving}
                  onClick={handleBulkArchive}
                >
                  Archive Selected
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  icon={RotateCcw}
                  disabled={selectedSessionIds.length === 0}
                  isLoading={bulkRestoring}
                  onClick={handleBulkRestore}
                >
                  Restore Selected
                </Button>
              )}
              <Button
                variant="danger"
                size="sm"
                icon={Trash2}
                disabled={selectedSessionIds.length === 0}
                onClick={() => setShowBulkDeleteModal(true)}
              >
                Delete Selected
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSelectionMode(false);
                  setSelectedSessionIds([]);
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {hasNoAssignedDomains ? (
          <AdminEmptyState
            icon={Lock}
            title="No Domain Workspace Assigned"
            description="Your Domain Admin account has no assigned technical domains yet. Contact a Super Admin to gain access."
          />
        ) : loading ? (
          <div className="py-16 flex justify-center">
            <LoadingSpinner text="Loading sessions..." />
          </div>
        ) : sessions.length === 0 ? (
          <AdminEmptyState
            icon={viewFilter === 'archived' ? Archive : Calendar}
            title={
              viewFilter === 'archived'
                ? 'No archived sessions'
                : 'No active sessions'
            }
            description={
              viewFilter === 'archived'
                ? 'Archived sessions will appear here and can be safely restored without losing their resources.'
                : archivedCount > 0
                ? `There are currently ${archivedCount} archived session(s) in this scope. You can inspect and restore them from Archived, or create a new session.`
                : currentDomain
                ? `Create your first session for ${currentDomain.name} and connect it to a parent phase.`
                : 'Create your first learning session to populate this workspace.'
            }
            action={
              viewFilter === 'archived' ? (
                <Button variant="secondary" size="sm" onClick={() => setViewFilter('active')}>
                  Back to Active Sessions
                </Button>
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {archivedCount > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={Archive}
                      onClick={() => setViewFilter('archived')}
                    >
                      View Archived ({archivedCount})
                    </Button>
                  )}
                  <Button variant="primary" size="sm" icon={Plus} onClick={openCreateForm}>
                    Add Session
                  </Button>
                </div>
              )
            }
          />
        ) : (
          <div className="rounded-2xl border border-[#E5EBE7] bg-white shadow-[0_5px_18px_rgba(32,70,49,0.03)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EDF1EE] text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#7A8B82]">
                    {selectionMode && (
                      <th className="py-4 pl-6 pr-2 w-10">
                        <input
                          type="checkbox"
                          checked={selectedSessionIds.length === sessions.length && sessions.length > 0}
                          onChange={toggleSelectAll}
                          aria-label="Select all sessions"
                          className="w-4 h-4 rounded border-[#C8D6CD] text-[#2F8052] focus:ring-[#2F8052] cursor-pointer"
                        />
                      </th>
                    )}
                    <th className={`py-4 ${selectionMode ? 'px-3' : 'pl-6 pr-4'}`}>Session</th>
                    <th className="py-4 px-4">Parent Phase</th>
                    <th className="py-4 px-4">Duration</th>
                    <th className="py-4 px-4">Resources</th>
                    <th className="py-4 px-4">Status</th>
                    <th className="py-4 px-4">Last Updated</th>
                    <th className="py-4 pl-4 pr-6 text-right">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EE] text-xs">
                  {sessions.map((sess) => {
                    const resCount =
                      typeof sess.resources_count === 'number'
                        ? sess.resources_count
                        : (sess.resources || []).length;
                    const durationDisplay = sess.duration_minutes
                      ? `${sess.duration_minutes} min`
                      : formatScheduleShort(sess.scheduled_at);

                    return (
                      <tr
                        key={sess.id}
                        className={`hover:bg-[#F7FAF8]/70 transition-colors ${
                          selectionMode && selectedSessionIds.includes(sess.id) ? 'bg-[#E2F2E8]/35' : ''
                        }`}
                      >
                        {selectionMode && (
                          <td className="py-4 pl-6 pr-2 align-middle">
                            <input
                              type="checkbox"
                              checked={selectedSessionIds.includes(sess.id)}
                              onChange={() => toggleSelectSession(sess.id)}
                              aria-label={`Select ${formatSessionTitle(sess)}`}
                              className="w-4 h-4 rounded border-[#C8D6CD] text-[#2F8052] focus:ring-[#2F8052] cursor-pointer"
                            />
                          </td>
                        )}
                        <td className={`py-4 ${selectionMode ? 'px-3' : 'pl-6 pr-4'} max-w-md`}>
                          <div className="flex items-center gap-2">
                            <p className="font-bold text-[#172B24] truncate">
                              {formatSessionTitle(sess)}
                            </p>
                            {!currentDomain && sess.domain_name && (
                              <span className="shrink-0 rounded-md bg-[#E2F2E8] px-1.5 py-0.5 text-[10px] font-bold text-[#276B45]">
                                {sess.domain_name}
                              </span>
                            )}
                          </div>
                          {sess.description && (
                            <p className="mt-0.5 text-[11px] text-[#64756B] truncate max-w-md">
                              {sess.description}
                            </p>
                          )}
                        </td>

                        <td className="py-4 px-4 text-[#3E5047] font-medium max-w-[200px]">
                          <span className="block truncate">
                            {sess.phase_title || `Phase ${sess.phase_number || 1}`}
                          </span>
                          <span className="text-[10px] text-[#8A9990]">
                            Week {sess.week_number || 1}
                          </span>
                        </td>

                        <td className="py-4 px-4 whitespace-nowrap text-[#3E5047] font-medium">
                          {durationDisplay}
                        </td>

                        <td className="py-4 px-4 whitespace-nowrap text-[#3E5047] font-medium">
                          {resCount > 0 ? `${resCount} ${resCount === 1 ? 'file' : 'files'}` : '—'}
                        </td>

                        <td className="py-4 px-4 whitespace-nowrap">
                          <AdminStatusPill>
                            {sess.is_archived ? 'archived' : sess.is_published ? 'published' : 'draft'}
                          </AdminStatusPill>
                        </td>

                        <td className="py-4 px-4 whitespace-nowrap text-[#3E5047]">
                          {formatUpdatedDate(sess.updated_at || sess.created_at)}
                        </td>

                        <td className="py-4 pl-4 pr-6 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {sess.is_archived ? (
                              <>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  icon={RotateCcw}
                                  isLoading={restoringId === sess.id}
                                  onClick={() => handleRestore(sess, false)}
                                  title="Restore as Draft (preserves all resources)"
                                >
                                  Restore as Draft
                                </Button>
                                <Button
                                  variant="primary"
                                  size="sm"
                                  icon={Check}
                                  isLoading={restoringId === sess.id}
                                  onClick={() => handleRestore(sess, true)}
                                  title="Restore and publish to students immediately"
                                >
                                  Restore &amp; Publish
                                </Button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteSession(sess)}
                                  title="Permanently delete session"
                                  aria-label="Permanently delete session"
                                  className="grid h-8 w-8 place-items-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 hover:border-rose-300 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditForm(sess)}
                                  title="Edit session"
                                  aria-label="Edit session"
                                  className="grid h-8 w-8 place-items-center rounded-lg border border-[#E5EBE7] bg-white text-[#52635A] hover:border-[#BFD9C8] hover:text-[#172B24] transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  type="button"
                                  disabled={togglingId === sess.id}
                                  onClick={() => handleTogglePublish(sess)}
                                  title={sess.is_published ? 'Move to draft' : 'Publish session'}
                                  aria-label={sess.is_published ? 'Move to draft' : 'Publish session'}
                                  className={`grid h-8 w-8 place-items-center rounded-lg border transition-colors ${
                                    sess.is_published
                                      ? 'border-[#C6E2D1] bg-[#E2F2E8]/60 text-[#276B45] hover:bg-[#E2F2E8]'
                                      : 'border-[#E5EBE7] bg-white text-[#52635A] hover:border-[#BFD9C8] hover:text-[#276B45]'
                                  }`}
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleArchive(sess)}
                                  title="Archive session"
                                  aria-label="Archive session"
                                  className="grid h-8 w-8 place-items-center rounded-lg border border-[#E5EBE7] bg-white text-[#52635A] hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 transition-colors"
                                >
                                  <Archive className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteSession(sess)}
                                  title="Permanently delete session"
                                  aria-label="Permanently delete session"
                                  className="grid h-8 w-8 place-items-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 hover:border-rose-300 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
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

      {/* Permanent Delete Session Modal (Frosted Glass) */}
      <Modal
        isOpen={Boolean(confirmDeleteSession)}
        onClose={() => {
          setConfirmDeleteSession(null);
          setDeleteErrorMessage(null);
        }}
        title="Permanently Delete Session?"
        maxWidth="max-w-md"
      >
        {confirmDeleteSession && (
          <div className="space-y-4">
            <p className="text-xs leading-5 text-[#52635A]">
              Permanently delete <strong className="text-[#172B24]">{formatSessionTitle(confirmDeleteSession)}</strong> and any unreferenced files attached to it? This action cannot be undone.
            </p>

            <label className="flex items-start gap-2.5 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={unlinkTasksOnDelete}
                onChange={(e) => setUnlinkTasksOnDelete(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-[#C8D6CD] text-[#2F8052] focus:ring-[#2F8052] cursor-pointer"
              />
              <span className="text-xs text-[#3E5047] leading-tight">
                <strong className="block text-[#172B24] font-semibold">Automatically unlink active tasks</strong>
                Unassign tasks linked to this session so deletion is not blocked. Tasks, rubrics, and student submissions remain completely safe.
              </span>
            </label>

            {deleteErrorMessage && (
              <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-xs text-rose-800 space-y-2">
                <p className="font-semibold">⚠️ Deletion blocked</p>
                <p className="text-[11px] leading-4 text-rose-700">{deleteErrorMessage}</p>
                <Button
                  variant="danger"
                  size="sm"
                  className="w-full mt-1"
                  isLoading={deletingSession}
                  onClick={() => handlePermanentDeleteSession(true)}
                >
                  Unlink Tasks &amp; Force Delete
                </Button>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setConfirmDeleteSession(null);
                  setDeleteErrorMessage(null);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                icon={Trash2}
                isLoading={deletingSession}
                onClick={() => handlePermanentDeleteSession(unlinkTasksOnDelete)}
              >
                Delete Permanently
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Bulk Delete Sessions Modal (Frosted Glass) */}
      <Modal
        isOpen={showBulkDeleteModal}
        onClose={() => setShowBulkDeleteModal(false)}
        title={`Permanently Delete ${selectedSessionIds.length} Session(s)?`}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs leading-5 text-[#52635A]">
            You are about to permanently delete <strong className="text-[#172B24]">{selectedSessionIds.length} session(s)</strong> and any attached files not shared elsewhere. This action cannot be undone.
          </p>

          <label className="flex items-start gap-2.5 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={unlinkTasksOnDelete}
              onChange={(e) => setUnlinkTasksOnDelete(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-[#C8D6CD] text-[#2F8052] focus:ring-[#2F8052] cursor-pointer"
            />
            <span className="text-xs text-[#3E5047] leading-tight">
              <strong className="block text-[#172B24] font-semibold">Automatically unlink active tasks</strong>
              Unassign tasks from these sessions so deletion is not blocked. Tasks and student work are safely preserved.
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowBulkDeleteModal(false)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              icon={Trash2}
              isLoading={bulkDeleting}
              onClick={handleBulkDelete}
            >
              Delete {selectedSessionIds.length} Session(s)
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default SessionsPage;
