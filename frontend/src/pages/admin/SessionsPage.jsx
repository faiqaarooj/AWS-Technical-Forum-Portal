import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { sessionsAPI, curriculumAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import { LoadingSpinner } from '../../components/common/StatCard';
import { AdminStatusPill, AdminEmptyState } from '../../components/admin/AdminUI';
import {
  Plus,
  Pencil,
  Check,
  Archive,
  ArrowLeft,
  Calendar,
  Lock,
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
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState(null);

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
      setLoading(false);
      return;
    }
    if (!currentDomain && authorizedDomains.length === 0) {
      setSessions([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const params = currentDomain ? { domain_id: currentDomain.id } : {};
      const res = await sessionsAPI.list(params);
      setSessions(res.data?.items || []);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load sessions');
    } finally {
      setLoading(false);
    }
  }, [currentDomain, authorizedDomains.length, hasNoAssignedDomains]);

  useEffect(() => {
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
      .then((res) => setPhases(res.data || []))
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
      .then((res) => setWeeks(res.data || []))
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
    if (!window.confirm(`Archive "${formatSessionTitle(sess)}"? Attached historical resources and tasks will be preserved.`)) {
      return;
    }
    try {
      await sessionsAPI.delete(sess.id);
      toast.success('Session archived safely.');
      await fetchSessions();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to archive session.');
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
            <Button variant="primary" size="sm" icon={Plus} onClick={openCreateForm}>
              Add Session
            </Button>
          )}
        </div>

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
            icon={Calendar}
            title="No sessions scheduled yet"
            description={
              currentDomain
                ? `Create your first session for ${currentDomain.name} and connect it to a parent phase.`
                : 'Create your first learning session to populate this workspace.'
            }
            action={
              <Button variant="primary" size="sm" icon={Plus} onClick={openCreateForm}>
                Add Session
              </Button>
            }
          />
        ) : (
          <div className="rounded-2xl border border-[#E5EBE7] bg-white shadow-[0_5px_18px_rgba(32,70,49,0.03)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EDF1EE] text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#7A8B82]">
                    <th className="py-4 pl-6 pr-4">Session</th>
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
                        className="hover:bg-[#F7FAF8]/70 transition-colors"
                      >
                        <td className="py-4 pl-6 pr-4 max-w-md">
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
                            {sess.is_published ? 'published' : 'draft'}
                          </AdminStatusPill>
                        </td>

                        <td className="py-4 px-4 whitespace-nowrap text-[#3E5047]">
                          {formatUpdatedDate(sess.updated_at || sess.created_at)}
                        </td>

                        <td className="py-4 pl-4 pr-6 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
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
    </div>
  );
};

export default SessionsPage;
