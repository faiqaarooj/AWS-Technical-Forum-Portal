import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  curriculumAPI,
  badgesAPI,
  authAPI,
  resolveBadgeArtworkUrl,
} from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { LoadingSpinner } from '../common/StatCard';
import Button from '../common/Button';
import ProfileAvatarEditor from '../common/ProfileAvatarEditor';
import {
  PageHeading,
  MetricCard,
  StatusPill,
  InfoRow,
  EmptyPanel,
  cleanPrefix,
} from '../common/PortalPrimitives';
import {
  Video,
  BookOpen,
  Award,
  Globe,
  Cloud,
  Terminal,
  Layers,
  Calendar,
  Clock,
  User,
  ExternalLink,
  Download,
  Eye,
  Search,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  FileText,
  Link2,
  Lock,
  Mail,
  Phone,
  Save,
  KeyRound,
  Bell,
  LogOut,
  ArrowRight,
  Check,
  X,
  Star,
} from 'lucide-react';
import toast from 'react-hot-toast';

const formatBytes = (bytes) => {
  if (!bytes && bytes !== 0) return '';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

const getExt = (filename, fileType) => {
  if (filename && filename.includes('.')) return filename.split('.').pop().toLowerCase();
  if (fileType) {
    if (fileType.includes('pdf')) return 'pdf';
    if (fileType.includes('word') || fileType.includes('docx')) return 'docx';
    if (fileType.includes('presentation') || fileType.includes('pptx')) return 'pptx';
    if (fileType.includes('text') || fileType.includes('plain')) return 'txt';
  }
  return 'file';
};

const getFileBadgeTone = (ext, isLink) => {
  if (isLink) return { label: 'LINK', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  switch (ext) {
    case 'pdf':
      return { label: 'PDF', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'docx':
    case 'doc':
      return { label: 'DOCX', cls: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'pptx':
    case 'ppt':
      return { label: 'PPTX', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
    case 'txt':
    case 'md':
      return { label: 'TEXT', cls: 'bg-slate-50 text-slate-700 border-slate-200' };
    default:
      return { label: (ext || 'FILE').toUpperCase(), cls: 'bg-slate-50 text-slate-700 border-slate-200' };
  }
};

// ============================================================================
// 1. DEDICATED STUDENT SESSIONS VIEW (Clean 2-Column Cards + Session Details Modal)
// ============================================================================
const parseObjectivesList = (raw) => {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (typeof raw === 'string') {
    return raw
      .split(/\r?\n|•/)
      .map((line) => line.replace(/^[-*]\s*/, '').trim())
      .filter(Boolean);
  }
  return [];
};

const formatSessionDateTime = (sess) => {
  if (sess?.scheduled_at) {
    const dt = new Date(sess.scheduled_at);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    }
  }
  if (sess?.date) {
    return `${sess.date}${sess.start_time ? ` · ${sess.start_time}` : ''}`;
  }
  return 'Not announced';
};

const getSessionStatus = (sess) => {
  if (sess?.completed || sess?.status === 'completed') return 'Completed';
  if (sess?.scheduled_at) {
    const dt = new Date(sess.scheduled_at);
    if (!Number.isNaN(dt.getTime()) && dt.getTime() < Date.now()) {
      return 'Completed';
    }
  }
  return 'Upcoming';
};

export const StudentSessionsView = ({
  currentDomain,
  enrolledDomains = [],
  onOpenDocument,
  onDownloadDocument,
}) => {
  const activeDomainId = currentDomain?.id || enrolledDomains[0]?.id || enrolledDomains[0]?.domain_id || null;
  const [loading, setLoading] = useState(true);
  const [journey, setJourney] = useState(null);
  const [selectedSession, setSelectedSession] = useState(null);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!activeDomainId) {
        if (mounted) {
          setJourney(null);
          setLoading(false);
        }
        return;
      }
      try {
        setLoading(true);
        const res = await curriculumAPI.getStudentJourney({ domain_id: activeDomainId });
        if (mounted) setJourney(res.data);
      } catch {
        toast.error('Failed to load learning sessions.');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    load();
    return () => { mounted = false; };
  }, [activeDomainId]);

  const allSessions = useMemo(() => {
    const list = [];
    (journey?.phases || []).forEach((phase) => {
      (phase.weeks || []).forEach((week) => {
        (week.sessions || []).forEach((sess) => {
          list.push({
            ...sess,
            phase_number: phase.phase_number,
            phase_title: cleanPrefix(phase.title, 'Phase'),
            week_number: week.week_number,
          });
        });
      });
    });
    return list;
  }, [journey]);

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <LoadingSpinner text="Loading learning sessions..." />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-14">
      {/* Clean Header matching reference */}
      <header className="pt-1">
        <h1 className="text-2xl sm:text-[32px] font-extrabold tracking-tight text-[var(--text-primary)] leading-tight">
          Learning Sessions
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1.5">
          Open a session to review its description, objectives and published resources.
        </p>
      </header>

      {allSessions.length === 0 ? (
        <EmptyPanel
          icon={Video}
          title="No sessions published yet"
          text="Published learning sessions for your current domain will appear here once scheduled by your Domain Lead."
        />
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {allSessions.map((sess, idx) => {
            const title = cleanPrefix(sess.title, 'Session');
            const paddedNum = String(sess.session_number || idx + 1).padStart(2, '0');
            const status = getSessionStatus(sess);
            const isCompleted = status === 'Completed';
            const docsCount = (sess.resources || []).length;
            const summaryText =
              sess.description ||
              sess.agenda ||
              'Review key concepts, practical walkthroughs, and published materials for this session.';
            const durationText = sess.duration_minutes
              ? `${sess.duration_minutes} minutes`
              : `Phase ${sess.phase_number} · Week ${sess.week_number}${docsCount > 0 ? ` · ${docsCount} ${docsCount === 1 ? 'resource' : 'resources'}` : ''}`;

            return (
              <article
                key={sess.id}
                className="rounded-[24px] border border-[var(--border-color)] bg-[var(--surface-card)] p-6 sm:p-7 flex flex-col justify-between gap-6 transition-all hover:border-[var(--border-accent)]"
                style={{ boxShadow: 'var(--card-shadow)' }}
              >
                <div className="space-y-4">
                  {/* Top row: Large soft-tinted session number + status pill */}
                  <div className="flex items-start justify-between gap-4">
                    <span className="text-4xl font-extrabold tracking-tight text-[var(--color-accent)]/30 leading-none select-none">
                      {paddedNum}
                    </span>
                    <span
                      className={`inline-flex items-center px-3.5 py-1.5 rounded-full text-xs font-bold ${
                        isCompleted
                          ? 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                          : 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)]'
                      }`}
                    >
                      {status}
                    </span>
                  </div>

                  {/* Title & Description */}
                  <div>
                    <h2 className="text-xl font-extrabold tracking-tight text-[var(--text-primary)] leading-snug">
                      {title}
                    </h2>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-2 leading-relaxed line-clamp-2">
                      {summaryText}
                    </p>
                  </div>
                </div>

                {/* Bottom section: 2 compact info tiles + full-width button */}
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-3.5">
                      <span className="block text-xs font-bold text-[var(--text-primary)]">
                        {sess.duration_minutes ? 'Duration' : 'Period & Scope'}
                      </span>
                      <span className="block text-xs text-[var(--text-secondary)] mt-1 truncate">
                        {durationText}
                      </span>
                    </div>

                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-3.5">
                      <span className="block text-xs font-bold text-[var(--text-primary)]">
                        Date & time
                      </span>
                      <span className="block text-xs text-[var(--text-secondary)] mt-1 truncate">
                        {formatSessionDateTime(sess)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedSession(sess)}
                    className="w-full py-3.5 px-5 rounded-xl bg-[#172B24] hover:bg-[#2F8052] text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer"
                  >
                    Open Session Details
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Clean Session Details Modal */}
      {selectedSession && (() => {
        const title = cleanPrefix(selectedSession.title, 'Session');
        const status = getSessionStatus(selectedSession);
        const objectives = parseObjectivesList(selectedSession.objectives);
        const docs = selectedSession.resources || [];

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--overlay-scrim)] backdrop-blur-xs">
            <div className="relative w-full max-w-2xl rounded-2xl border border-[var(--border-color)] bg-[var(--surface-card)] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-[var(--border-color)] bg-[var(--surface-subtle)]">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--color-accent-light)] text-[var(--color-accent-text)] text-[11px] font-bold">
                      Session {String(selectedSession.session_number || 1).padStart(2, '0')}
                    </span>
                    <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                      Phase {selectedSession.phase_number} · Week {selectedSession.week_number}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        status === 'Completed'
                          ? 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                          : 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)]'
                      }`}
                    >
                      {status}
                    </span>
                  </div>
                  <h2 className="text-lg font-extrabold text-[var(--text-primary)] leading-snug">
                    {title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSession(null)}
                  className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] shrink-0"
                  aria-label="Close session details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
                {/* Schedule & Instructor tiles */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                      Date & time
                    </span>
                    <span className="text-xs font-bold text-[var(--text-primary)] mt-1 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[var(--color-accent-text)]" />
                      {formatSessionDateTime(selectedSession)}
                    </span>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                      Instructor
                    </span>
                    <span className="text-xs font-bold text-[var(--text-primary)] mt-1 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-[var(--color-accent-text)]" />
                      {selectedSession.instructor_name || 'Domain Instructor'}
                    </span>
                  </div>
                </div>

                {/* Description / Agenda */}
                {(selectedSession.description || selectedSession.agenda) && (
                  <div className="space-y-1.5">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Session Overview
                    </h4>
                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-line">
                      {selectedSession.description || selectedSession.agenda}
                    </p>
                  </div>
                )}

                {/* Learning Objectives */}
                {objectives.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Learning Objectives
                    </h4>
                    <ul className="space-y-1.5">
                      {objectives.map((obj, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-xs text-[var(--text-primary)]">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0 mt-0.5" />
                          <span>{obj}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Published Resources */}
                <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Published Resources ({docs.length})
                  </h4>
                  {docs.length === 0 ? (
                    <p className="text-xs text-[var(--text-secondary)]">
                      No published resources have been attached to this session yet.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {docs.map((res, i) => {
                        const isDoc =
                          res.type === 'document' || Boolean(res.stored_path) || Boolean(res.filename);
                        const ext = getExt(res.filename || res.original_name || res.title, res.mime_type);
                        const badge = getFileBadgeTone(ext, !isDoc);

                        return (
                          <div
                            key={res.id || i}
                            className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-2.5"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold border shrink-0 ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                {res.title || res.filename || 'Material'}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {isDoc && res.id ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onOpenDocument && onOpenDocument(selectedSession, res)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-color)] text-[11px] font-bold text-[var(--color-accent-text)] hover:bg-[var(--color-accent-light)] transition-colors"
                                  >
                                    <Eye className="w-3 h-3" />
                                    Preview
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDownloadDocument && onDownloadDocument(selectedSession, res)}
                                    className="p-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--color-accent-text)]"
                                    title="Download"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              ) : res.url ? (
                                <a
                                  href={res.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-color)] text-[11px] font-bold text-[var(--color-accent-text)] hover:bg-[var(--color-accent-light)]"
                                >
                                  Open <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-[var(--border-color)] bg-[var(--surface-subtle)]">
                <Button type="button" variant="secondary" size="sm" onClick={() => setSelectedSession(null)}>
                  Close
                </Button>
                <div className="flex items-center gap-2">
                  {selectedSession.recording_url && (
                    <a
                      href={selectedSession.recording_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--surface-card)] text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                    >
                      Recording <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {selectedSession.meeting_link && (
                    <a
                      href={selectedSession.meeting_link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-[var(--color-accent-contrast)] text-xs font-bold transition-colors"
                    >
                      Join Live Session <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

// ============================================================================
// 2. DEDICATED STUDENT LEARNING RESOURCES LIBRARY VIEW
// ============================================================================
export const StudentResourcesView = ({
  currentDomain,
  enrolledDomains = [],
  onOpenDocument,
  onDownloadDocument,
}) => {
  const activeDomainId = currentDomain?.id || enrolledDomains[0]?.id || enrolledDomains[0]?.domain_id || null;
  const [loading, setLoading] = useState(true);
  const [journey, setJourney] = useState(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'document' | 'link' | 'mandatory'

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!activeDomainId) {
        if (mounted) {
          setJourney(null);
          setLoading(false);
        }
        return;
      }
      try {
        setLoading(true);
        const res = await curriculumAPI.getStudentJourney({ domain_id: activeDomainId });
        if (mounted) setJourney(res.data);
      } catch {
        toast.error('Failed to load learning resources.');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    load();
    return () => { mounted = false; };
  }, [activeDomainId]);

  const allResources = useMemo(() => {
    const items = [];
    const seen = new Set();
    (journey?.phases || []).forEach((phase) => {
      (phase.weeks || []).forEach((week) => {
        (week.resources || []).forEach((res) => {
          const key = `${res.source || 'res'}:${res.id}`;
          if (seen.has(key)) return;
          seen.add(key);
          items.push({
            ...res,
            phase_number: phase.phase_number,
            week_number: week.week_number,
          });
        });
      });
    });
    (journey?.standalone_resources || []).forEach((res) => {
      const key = `${res.source || 'curriculum'}:${res.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      items.push(res);
    });
    return items;
  }, [journey]);

  const filtered = allResources.filter((r) => {
    const matchesText = `${r.title} ${r.description || ''} ${r.file_name || ''} ${r.session_title || ''}`
      .toLowerCase()
      .includes(search.toLowerCase());
    if (!matchesText) return false;
    const isLink = r.resource_type === 'link' || Boolean(r.external_url);
    if (typeFilter === 'document') return !isLink;
    if (typeFilter === 'link') return isLink;
    if (typeFilter === 'mandatory') return Boolean(r.is_mandatory);
    return true;
  });

  const docCount = allResources.filter((r) => r.resource_type !== 'link' && !r.external_url).length;
  const linkCount = allResources.length - docCount;
  const mandatoryCount = allResources.filter((r) => r.is_mandatory).length;

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <LoadingSpinner text="Loading learning resources library..." />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-14">
      <PageHeading
        eyebrow={`${journey?.domain_name || currentDomain?.name || 'Track'} · Learning`}
        title="Learning Resources Library"
        description="Browse published PDF blueprints, slide decks, specifications, and curated references for your technical track."
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Total Resources" value={allResources.length} note="Published in your track" icon={BookOpen} />
        <MetricCard label="Uploaded Documents" value={docCount} note="PDF, DOCX, PPTX & guides" icon={FileText} />
        <MetricCard label="External References" value={linkCount} note="Curated docs & portals" icon={Link2} />
        <MetricCard label="Mandatory Materials" value={mandatoryCount} note="Required reading" icon={CheckCircle2} />
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--surface-card)] p-3">
        <div className="flex flex-1 items-center gap-2 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-subtle)] px-3 py-2">
          <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search documents, slides, or external links..."
            className="w-full bg-transparent text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            ['all', 'All'],
            ['document', 'Documents'],
            ['link', 'Links'],
            ['mandatory', 'Mandatory'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTypeFilter(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                typeFilter === key
                  ? 'bg-[var(--color-accent)] text-[var(--color-accent-contrast)] font-bold'
                  : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyPanel
          icon={BookOpen}
          title="No matching resources found"
          text="Try clearing your search or filter, or check back after your instructor publishes new materials."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((res) => {
            const isLink = res.resource_type === 'link' || Boolean(res.external_url);
            const ext = getExt(res.file_name || res.title, res.file_type);
            const badge = getFileBadgeTone(ext, isLink);

            return (
              <article
                key={res.id}
                className="rounded-2xl border border-[var(--border-color)] bg-[var(--surface-card)] p-5 flex flex-col justify-between gap-4 transition-all hover:border-[var(--border-accent)]"
                style={{ boxShadow: 'var(--card-shadow)' }}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold border uppercase ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {res.is_mandatory && <StatusPill tone="warning">Mandatory</StatusPill>}
                      <StatusPill>Published</StatusPill>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-sm font-extrabold text-[var(--text-primary)] leading-snug line-clamp-2">
                      {res.title}
                    </h3>
                    {res.description && (
                      <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-2">
                        {res.description}
                      </p>
                    )}
                  </div>

                  <div className="rounded-xl bg-[var(--surface-subtle)] border border-[var(--border-subtle)] px-3 py-1">
                    <InfoRow
                      label="Placement"
                      value={
                        res.phase_number != null
                          ? res.week_number != null
                            ? `Phase ${res.phase_number} · Week ${res.week_number}`
                            : `Phase ${res.phase_number}`
                          : 'Domain Library'
                      }
                    />
                    {res.session_number && (
                      <InfoRow label="Session" value={`Session ${String(res.session_number).padStart(2, '0')}`} />
                    )}
                    {res.file_size_bytes ? (
                      <InfoRow label="File Size" value={formatBytes(res.file_size_bytes)} />
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
                  {!isLink && (res.session_id || res.download_url) ? (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={Download}
                        onClick={() =>
                          onDownloadDocument &&
                          onDownloadDocument(
                            res.session_id ? { id: res.session_id } : null,
                            { ...res, filename: res.file_name }
                          )
                        }
                      >
                        Download
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        icon={Eye}
                        onClick={() =>
                          onOpenDocument &&
                          onOpenDocument(
                            res.session_id ? { id: res.session_id } : null,
                            { ...res, filename: res.file_name }
                          )
                        }
                      >
                        Preview
                      </Button>
                    </>
                  ) : res.external_url ? (
                    <a
                      href={res.external_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--color-accent)] text-[var(--color-accent-contrast)] text-xs font-bold hover:bg-[var(--color-accent-hover)]"
                    >
                      Open Resource <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 3. DEDICATED MY DOMAINS VIEW
// ============================================================================
export const StudentDomainsView = ({ currentDomain, enrolledDomains = [], onSelectDomain }) => {
  const navigate = useNavigate();

  const getDomainMeta = (dom) => {
    const code = (dom.code || dom.name || '').toLowerCase();
    if (code.includes('cloud')) {
      return {
        icon: Cloud,
        focus: 'AWS Core · Multi-Tier VPC · EC2 & S3 · IAM Security · Serverless',
      };
    }
    if (code.includes('devops')) {
      return {
        icon: Terminal,
        focus: 'Docker · GitHub Actions CI/CD · Linux Systems · GitOps Automation',
      };
    }
    return {
      icon: Globe,
      focus: 'Modern Frontend Architecture · React · APIs · Clean UI Systems',
    };
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-14">
      <PageHeading
        eyebrow="Student Workspace"
        title="My Technical Domains"
        description="Switch between your enrolled technical tracks. Each domain maintains independent phases, sessions, tasks, and achievements."
      />

      {enrolledDomains.length === 0 ? (
        <EmptyPanel
          icon={Globe}
          title="No enrolled domains found"
          text="Contact your chapter administrator to be assigned to a technical domain track."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {enrolledDomains.map((dom) => {
            const dId = dom.id || dom.domain_id;
            const dName = dom.name || dom.domain_name;
            const isActive = (currentDomain?.id || currentDomain?.domain_id) === dId;
            const meta = getDomainMeta(dom);
            const Icon = meta.icon;

            return (
              <article
                key={dId}
                className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-all ${
                  isActive
                    ? 'border-[var(--color-accent)] bg-[var(--surface-card)] ring-2 ring-[var(--color-accent)]/15'
                    : 'border-[var(--border-color)] bg-[var(--surface-card)] hover:border-[var(--border-accent)]'
                }`}
                style={{ boxShadow: 'var(--card-shadow)' }}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid h-11 w-11 place-items-center rounded-xl bg-[var(--color-accent-light)] text-[var(--color-accent-text)]">
                      <Icon className="w-5 h-5" />
                    </span>
                    <StatusPill>{isActive ? 'Active Workspace' : 'Enrolled'}</StatusPill>
                  </div>

                  <div>
                    <h3 className="text-base font-extrabold text-[var(--text-primary)]">{dName}</h3>
                    <p className="mt-1 text-xs text-[var(--text-secondary)] leading-relaxed">
                      {dom.description || meta.focus}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
                  <Button
                    variant={isActive ? 'secondary' : 'primary'}
                    size="sm"
                    icon={isActive ? Check : ArrowRight}
                    onClick={() => {
                      if (onSelectDomain) onSelectDomain(dom);
                      toast.success(`Switched workspace to ${dName}`);
                    }}
                  >
                    {isActive ? 'Selected' : 'Switch Track'}
                  </Button>
                  <button
                    type="button"
                    onClick={() => {
                      if (onSelectDomain) onSelectDomain(dom);
                      navigate('/dashboard?tab=Journey');
                    }}
                    className="text-xs font-bold text-[var(--color-accent-text)] hover:underline inline-flex items-center gap-1"
                  >
                    Open Journey <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 4. DEDICATED MY ACHIEVEMENTS & BADGES VIEW
// ============================================================================
export const StudentAchievementsView = ({ currentDomain, enrolledDomains = [], dashboardBadges = [] }) => {
  const navigate = useNavigate();
  const activeDomainId = currentDomain?.id || enrolledDomains[0]?.id || enrolledDomains[0]?.domain_id;
  const [loading, setLoading] = useState(true);
  const [myBadges, setMyBadges] = useState([]);
  const [catalogBadges, setCatalogBadges] = useState([]);
  const [myStarAwards, setMyStarAwards] = useState([]);
  const [totalStars, setTotalStars] = useState(0);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        setLoading(true);
        const [mineRes, catRes, starRes] = await Promise.all([
          badgesAPI.getMyBadges().catch(() => ({ data: { items: [] } })),
          badgesAPI.list({ domain_id: activeDomainId || undefined }).catch(() => ({ data: { items: [] } })),
          curriculumAPI.getMyStarAwards({ domain_id: activeDomainId || undefined }).catch(() => ({ data: { items: [], total_stars: 0 } })),
        ]);
        if (!mounted) return;
        const mine = Array.isArray(mineRes.data) ? mineRes.data : mineRes.data?.items || dashboardBadges || [];
        const cat = Array.isArray(catRes.data) ? catRes.data : catRes.data?.items || [];
        setMyBadges(mine);
        setCatalogBadges(cat);
        setMyStarAwards(starRes.data?.items || []);
        setTotalStars(starRes.data?.total_stars || 0);
      } finally {
        if (mounted) setLoading(false);
      }
    };
    load();
    return () => { mounted = false; };
  }, [activeDomainId]);

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <LoadingSpinner text="Loading your badges and achievements..." />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-14">
      <PageHeading
        eyebrow="Recognition & Credentials"
        title="My Achievements & Badges"
        description="Track verified community badges awarded by Domain Leads and inspect criteria for upcoming milestone credentials."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Earned Badges" value={myBadges.length} note="Verified official credentials" icon={Award} />
        <MetricCard label="Stars Earned" value={totalStars} note={`${myStarAwards.length} Phase/Week awards`} icon={Star} />
        <MetricCard label="Track Credentials" value={catalogBadges.length} note="Available in active domain" icon={Sparkles} />
        <MetricCard label="Registry Verification" value="Public" note="Shareable verification links" icon={ShieldCheck} />
      </div>

      {/* Phase & Week Star Awards History (Strictly separate from Badges) */}
      <section className="space-y-3">
        <h2 className="text-sm font-extrabold uppercase tracking-wider text-[var(--text-primary)] flex items-center gap-2">
          <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
          Phase &amp; Week Star Awards ({myStarAwards.length})
        </h2>

        {myStarAwards.length === 0 ? (
          <EmptyPanel
            icon={Star}
            title="No star awards yet"
            text="Domain Leads manually evaluate and award 1–5 stars for outstanding work across Learning Journey Phases and Weeks."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {myStarAwards.map((sa) => (
              <article
                key={sa.id}
                className="rounded-2xl border border-amber-200/80 bg-[var(--surface-card)] p-5 flex flex-col justify-between gap-3"
                style={{ boxShadow: 'var(--card-shadow)' }}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                      {sa.domain_name || 'Domain'} · {sa.target_type}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-amber-600 font-extrabold text-xs">
                      {Array.from({ length: sa.stars }).map((_, idx) => (
                        <Star key={idx} className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                      ))}
                      <span className="ml-1">{sa.stars}/5</span>
                    </span>
                  </div>
                  <h3 className="text-sm font-extrabold text-[var(--text-primary)]">{sa.target_title}</h3>
                  {sa.reason && (
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{sa.reason}</p>
                  )}
                </div>
                <div className="pt-2.5 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] flex items-center justify-between">
                  <span>{sa.awarded_by_name ? `Awarded by ${sa.awarded_by_name}` : 'Admin Award'}</span>
                  <span>{sa.awarded_at ? new Date(sa.awarded_at).toLocaleDateString() : '—'}</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Earned Badges Section */}
      <section className="space-y-3">
        <h2 className="text-sm font-extrabold uppercase tracking-wider text-[var(--text-primary)] flex items-center gap-2">
          <Award className="w-4 h-4 text-[var(--color-accent-text)]" />
          Earned Credentials ({myBadges.length})
        </h2>

        {myBadges.length === 0 ? (
          <EmptyPanel
            icon={Award}
            title="No badges awarded yet"
            text="Complete mandatory challenges and practical deliverables in your Learning Journey. Domain Leads manually review and award official badges."
            actionLabel="Open Learning Journey"
            onAction={() => navigate('/dashboard?tab=Journey')}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {myBadges.map((item, idx) => {
              const title = item.badge_title || item.title || item.badge?.title || 'Community Achievement Badge';
              const desc = item.badge_description || item.description || item.notes || item.badge?.description || 'Awarded for verified practical completion.';
              const awardedDate = item.awarded_at || item.created_at;
              const verifyId = item.verification_id || item.verification_code;
              const artworkSrc = resolveBadgeArtworkUrl(item.artwork_url);

              return (
                <article
                  key={item.id || idx}
                  className="rounded-2xl border border-[var(--border-color)] bg-[var(--surface-card)] p-5 flex flex-col justify-between gap-4"
                  style={{ boxShadow: 'var(--card-shadow)' }}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      {artworkSrc ? (
                        <div className="h-20 w-20 rounded-2xl border border-[var(--border-color)] bg-[var(--surface-subtle)] p-1.5 flex items-center justify-center overflow-hidden shrink-0">
                          <img
                            src={artworkSrc}
                            alt={title}
                            className="h-full w-full object-contain"
                          />
                        </div>
                      ) : (
                        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--color-accent-light)] text-[var(--color-accent-text)]">
                          <Award className="w-6 h-6" />
                        </span>
                      )}
                      <div className="flex flex-col items-end gap-1">
                        <StatusPill>Earned</StatusPill>
                        {item.category && (
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-accent-text)]">
                            {item.category}
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <h3 className="text-base font-extrabold text-[var(--text-primary)]">{title}</h3>
                      <p className="mt-1 text-xs text-[var(--text-secondary)] leading-relaxed">{desc}</p>
                    </div>
                    <div className="rounded-xl bg-[var(--surface-subtle)] border border-[var(--border-subtle)] px-3 py-1">
                      {item.domain_name && <InfoRow label="Domain" value={item.domain_name} />}
                      {item.difficulty_level && <InfoRow label="Difficulty" value={item.difficulty_level} />}
                      {awardedDate && (
                        <InfoRow
                          label="Awarded"
                          value={new Date(awardedDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                        />
                      )}
                      {verifyId && <InfoRow label="Verification ID" value={verifyId} />}
                    </div>
                  </div>

                  {verifyId && (
                    <div className="pt-3 border-t border-[var(--border-subtle)] flex justify-end">
                      <a
                        href={`/verify/${verifyId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--color-accent-text)] hover:underline"
                      >
                        Verify Credential <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Track Badge Catalog */}
      {catalogBadges.length > 0 && (
        <section className="space-y-3 pt-2">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-[var(--text-primary)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--color-accent-text)]" />
            Available Track Badges ({catalogBadges.length})
          </h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {catalogBadges.map((b) => {
              const isEarned = myBadges.some(
                (m) => (m.badge_id && m.badge_id === b.id) || (m.badge_code && m.badge_code === b.code)
              );
              const artworkSrc = resolveBadgeArtworkUrl(b.artwork_url);
              return (
                <div
                  key={b.id}
                  className="rounded-2xl border border-[var(--border-color)] bg-[var(--surface-card)] p-5 space-y-3"
                  style={{ boxShadow: 'var(--card-shadow)' }}
                >
                  <div className="flex items-start justify-between gap-3">
                    {artworkSrc ? (
                      <div
                        className={`h-20 w-20 rounded-2xl border border-[var(--border-color)] bg-[var(--surface-subtle)] p-1.5 flex items-center justify-center overflow-hidden shrink-0 ${
                          isEarned ? '' : 'opacity-80 grayscale-[20%]'
                        }`}
                      >
                        <img
                          src={artworkSrc}
                          alt={b.title || b.name}
                          className="h-full w-full object-contain"
                        />
                      </div>
                    ) : (
                      <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--surface-subtle)] border border-[var(--border-color)] text-[var(--text-secondary)]">
                        {isEarned ? <Award className="w-4 h-4 text-[var(--color-accent-text)]" /> : <Lock className="w-4 h-4" />}
                      </span>
                    )}
                    <div className="flex flex-col items-end gap-1">
                      <StatusPill tone={isEarned ? 'success' : 'neutral'}>
                        {isEarned ? 'Earned' : 'Available'}
                      </StatusPill>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-accent-text)]">
                        {b.category || 'Milestone'}
                      </span>
                      {b.difficulty_level && (
                        <span className="text-[10px] text-[var(--text-secondary)] font-medium">
                          {b.difficulty_level}
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-[var(--text-primary)]">{b.title || b.name}</h3>
                    <p className="mt-1 text-xs text-[var(--text-secondary)] leading-relaxed">
                      {b.description || b.criteria || 'Complete required phase sessions and approved practical challenges to qualify.'}
                    </p>
                    {b.criteria && b.description && (
                      <p className="mt-2 text-[11px] text-[var(--text-secondary)] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5">
                        <strong className="text-[var(--text-primary)]">Criteria:</strong> {b.criteria}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};

// ============================================================================
// 5. DEDICATED MY PROFILE VIEW
// ============================================================================
export const StudentProfileView = ({ enrolledDomains = [] }) => {
  const { user, refreshUser } = useAuth();
  const [fullName, setFullName] = useState(user?.profile?.full_name || user?.full_name || '');
  const [phone, setPhone] = useState(user?.profile?.phone || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setFullName(user?.profile?.full_name || user?.full_name || '');
    setPhone(user?.profile?.phone || '');
  }, [user]);

  const displayName = fullName || 'Student Builder';
  const rollNo = user?.profile?.student_id || user?.profile?.roll_number || 'LGU Student';
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!fullName.trim()) {
      toast.error('Full name cannot be empty.');
      return;
    }
    try {
      setSaving(true);
      await authAPI.updateProfile({ full_name: fullName.trim(), phone: phone.trim() });
      if (refreshUser) await refreshUser();
      toast.success('Profile details updated successfully!');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-14">
      <PageHeading
        eyebrow="Student Account"
        title="My Profile"
        description="View your verified community identity, enrolled technical tracks, and keep your contact details up to date."
      />

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        {/* Left Identity Summary Card with Profile Picture Upload */}
        <aside className="profile-summary flex flex-col items-center">
          <div className="mb-4 w-full">
            <ProfileAvatarEditor displayName={displayName} size="2xl" shape="squircle" />
          </div>
          <StatusPill>Verified Student</StatusPill>
          <h2 className="mt-3 text-lg font-extrabold text-[var(--text-primary)]">{displayName}</h2>
          <p className="text-[11px] font-mono text-[var(--text-muted)] mt-1">{rollNo}</p>

          <div className="profile-domains w-full">
            <small>Enrolled Technical Tracks</small>
            <div className="flex flex-wrap gap-1.5 mt-1">
              {enrolledDomains.length > 0 ? (
                enrolledDomains.map((d) => (
                  <span key={d.id || d.domain_id}>{d.name || d.domain_name}</span>
                ))
              ) : (
                <span>AWS Community Builder</span>
              )}
            </div>
          </div>
        </aside>

        {/* Right Profile Edit Form */}
        <section
          className="rounded-2xl border border-[var(--border-color)] bg-[var(--surface-card)] p-6 space-y-5"
          style={{ boxShadow: 'var(--card-shadow)' }}
        >
          <div className="pb-4 border-b border-[var(--border-subtle)]">
            <h3 className="text-base font-extrabold text-[var(--text-primary)]">Personal Details</h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Changes are saved directly to your student profile record.
            </p>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                Full Name
                <div className="relative">
                  <User className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-3" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full min-h-10 rounded-xl border border-[var(--input-border)] bg-[var(--surface-subtle)] pl-9 pr-3 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--surface-card)]"
                  />
                </div>
              </label>

              <label className="grid gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                Phone Number
                <div className="relative">
                  <Phone className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-3" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+92 300 0000000"
                    className="w-full min-h-10 rounded-xl border border-[var(--input-border)] bg-[var(--surface-subtle)] pl-9 pr-3 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--surface-card)]"
                  />
                </div>
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                Student Identifier (Read-only)
                <input
                  type="text"
                  disabled
                  value={rollNo}
                  className="w-full min-h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-mono text-[var(--text-muted)] cursor-not-allowed"
                />
              </label>
            </div>

            <div className="pt-4 border-t border-[var(--border-subtle)] flex justify-end">
              <Button variant="primary" size="md" type="submit" icon={Save} isLoading={saving}>
                Save Profile Changes
              </Button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};

// ============================================================================
// 6. DEDICATED STUDENT SETTINGS VIEW (NO THEME SWITCHER)
// ============================================================================
export const StudentSettingsView = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sendingReset, setSendingReset] = useState(false);

  const [prefs, setPrefs] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('student_notification_prefs') || '{}');
      return {
        submissionReviews: saved.submissionReviews ?? true,
        sessionReminders: saved.sessionReminders ?? true,
        deadlineAlerts: saved.deadlineAlerts ?? true,
        badgeAwards: saved.badgeAwards ?? true,
      };
    } catch {
      return {
        submissionReviews: true,
        sessionReminders: true,
        deadlineAlerts: true,
        badgeAwards: true,
      };
    }
  });

  const handleTogglePref = (key) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem('student_notification_prefs', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    toast.success('Notification preference updated.');
  };

  const handleRequestPasswordReset = async () => {
    if (!user?.email) return;
    try {
      setSendingReset(true);
      await authAPI.forgotPassword({ email: user.email });
      toast.success('Password reset instructions have been sent to your registered email.');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not dispatch password reset email.');
    } finally {
      setSendingReset(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-14">
      <PageHeading
        eyebrow="Student Preferences"
        title="Account & Notification Settings"
        description="Manage your learning notification alerts and account security."
      />

      {/* Notifications Card */}
      <section className="settings-card space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-[var(--border-subtle)]">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--color-accent-light)] text-[var(--color-accent-text)]">
            <Bell className="w-4 h-4" />
          </span>
          <div>
            <h2 className="text-sm font-extrabold text-[var(--text-primary)]">Notification Preferences</h2>
            <p className="text-xs text-[var(--text-secondary)]">Choose which workspace updates you want highlighted.</p>
          </div>
        </div>

        {[
          ['submissionReviews', 'Submission Review Feedback', 'Alert me when a Domain Lead approves or requests revisions on my work.'],
          ['sessionReminders', 'Live Session Schedules', 'Remind me about upcoming weekly live workshops and meetings.'],
          ['deadlineAlerts', 'Practical Challenge Deadlines', 'Notify me ahead of mandatory task submission deadlines.'],
          ['badgeAwards', 'Badge & Achievement Awards', 'Notify me when an official community badge is awarded.'],
        ].map(([key, title, desc]) => (
          <label
            key={key}
            className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] py-3.5 last:border-b-0 cursor-pointer"
          >
            <div>
              <strong className="block text-xs font-bold text-[var(--text-primary)]">{title}</strong>
              <span className="text-[11px] text-[var(--text-secondary)]">{desc}</span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(prefs[key])}
              onChange={() => handleTogglePref(key)}
              className="w-4 h-4 accent-[#2F8052] shrink-0 cursor-pointer"
            />
          </label>
        ))}
      </section>

      {/* Account Security Card */}
      <section className="settings-card space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-[var(--border-subtle)]">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--color-accent-light)] text-[var(--color-accent-text)]">
            <KeyRound className="w-4 h-4" />
          </span>
          <div>
            <h2 className="text-sm font-extrabold text-[var(--text-primary)]">Account Security</h2>
            <p className="text-xs text-[var(--text-secondary)]">Password reset and active session controls.</p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2">
          <div>
            <strong className="block text-xs font-bold text-[var(--text-primary)]">Password Reset</strong>
            <span className="text-[11px] text-[var(--text-secondary)]">
              Send a secure password reset link to your registered account email.
            </span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={KeyRound}
            isLoading={sendingReset}
            onClick={handleRequestPasswordReset}
          >
            Send Reset Link
          </Button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-[var(--border-subtle)]">
          <div>
            <strong className="block text-xs font-bold text-[var(--text-primary)]">Sign Out of Portal</strong>
            <span className="text-[11px] text-[var(--text-secondary)]">End your authenticated session on this browser.</span>
          </div>
          <Button
            variant="danger"
            size="sm"
            icon={LogOut}
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            Sign Out
          </Button>
        </div>
      </section>
    </div>
  );
};

