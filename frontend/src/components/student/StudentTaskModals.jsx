import React, { useState, useEffect } from 'react';
import { submissionsAPI, sessionResourcesAPI, tasksAPI } from '../../services/api';
import Button from '../common/Button';
import {
  FileText,
  Eye,
  Download,
  ExternalLink,
  X,
  ZoomIn,
  ZoomOut,
  Send,
  CheckCircle2,
  Circle,
  Clock,
  AlertTriangle,
  Link as LinkIcon,
  UploadCloud,
  History,
  ArrowLeft,
  Star,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { formatBytes } from '../../utils/studentFormatters';

export const getStudentTaskStatusMeta = (task) => {
  const decision = task?.submission?.review?.decision || task?.latest_review?.decision || null;
  const rawStatus = (task?.status || 'not_started').toLowerCase();

  if (decision === 'approved' || rawStatus === 'approved') {
    return {
      label: 'Approved',
      badgeClass: 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]',
      canSubmit: false,
      isResubmit: false,
      isApproved: true,
    };
  }
  if (
    decision === 'changes_requested' ||
    decision === 'revision_required' ||
    rawStatus === 'changes_requested' ||
    rawStatus === 'revision_required'
  ) {
    return {
      label: 'Changes Requested',
      badgeClass: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]',
      canSubmit: task?.can_resubmit !== false,
      isResubmit: true,
      isApproved: false,
    };
  }
  if (decision === 'rejected' || rawStatus === 'rejected') {
    return {
      label: 'Rejected',
      badgeClass: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]',
      canSubmit: task?.can_resubmit !== false,
      isResubmit: true,
      isApproved: false,
    };
  }
  if (task?.submission || rawStatus === 'submitted' || rawStatus === 'under_review') {
    return {
      label: 'Under Review',
      badgeClass: 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)]',
      canSubmit: task?.can_resubmit !== false,
      isResubmit: false,
      isApproved: false,
    };
  }
  if (rawStatus === 'overdue') {
    return {
      label: 'Overdue',
      badgeClass: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]',
      canSubmit: true,
      isResubmit: false,
      isApproved: false,
    };
  }
  if (rawStatus === 'in_progress') {
    return {
      label: 'In Progress',
      badgeClass: 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)]',
      canSubmit: true,
      isResubmit: false,
      isApproved: false,
    };
  }
  return {
    label: 'Not Started',
    badgeClass: 'bg-[var(--status-neutral-bg)] text-[var(--status-neutral-text)]',
    canSubmit: true,
    isResubmit: false,
    isApproved: false,
  };
};

// ============================================================================
// 1. AUTHORIZED TASK DOCUMENT PREVIEW MODAL (Read-Only — Never Submits)
// ============================================================================
export const TaskDocumentPreviewModal = ({ task, onClose }) => {
  const [zoomLevel, setZoomLevel] = useState(100);
  const [pageNumber, setPageNumber] = useState(1);

  useEffect(() => {
    setZoomLevel(100);
    setPageNumber(1);
  }, [task?.id]);

  if (!task) return null;

  const hasDirectDoc = Boolean(
    task.has_requirement_document ||
    task.requirement_doc_name ||
    task.requirement_doc_stored_path
  );
  const hasSessionDoc = Boolean(task.related_resource);

  if (!hasDirectDoc && !hasSessionDoc) return null;

  const isDirect = !hasSessionDoc && hasDirectDoc;
  const resource = task.related_resource;
  const sessionId = resource ? (resource.session_id || task.session_id) : null;
  const isExternalLink = !isDirect && resource?.type === 'link' && resource?.url;

  const filename = isDirect
    ? (task.requirement_doc_name || 'task-document')
    : (resource?.filename || resource?.original_name || resource?.title || 'document');

  const ext = filename.includes('.') ? filename.split('.').pop().toLowerCase() : '';
  const isOfficeDoc = ['docx', 'doc', 'pptx', 'ppt', 'xlsx', 'xls'].includes(ext);

  const [blobUrl, setBlobUrl] = useState(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [docError, setDocError] = useState(null);

  useEffect(() => {
    let active = true;
    if (isExternalLink || isOfficeDoc) {
      setBlobUrl(null);
      return () => {};
    }

    setLoadingDoc(true);
    setDocError(null);

    const loadBlob = async () => {
      try {
        const res = isDirect
          ? await tasksAPI.fetchDocumentBlob(task.id, false)
          : await sessionResourcesAPI.fetchFileBlob(sessionId, resource.id, false);
        if (!active) return;
        const objUrl = URL.createObjectURL(res.data);
        setBlobUrl(objUrl);
      } catch (err) {
        if (!active) return;
        setDocError(err.response?.data?.detail || 'Failed to load document preview.');
      } finally {
        if (active) setLoadingDoc(false);
      }
    };

    loadBlob();

    return () => {
      active = false;
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [task.id, isDirect, sessionId, resource?.id, isExternalLink, isOfficeDoc]);

  const previewUrl = isExternalLink ? resource.url : blobUrl;

  const allowDownload = isDirect || (!isExternalLink && resource?.allow_download !== false);

  const fileSizeBytes = isDirect ? task.requirement_doc_size_bytes : resource?.size_bytes;
  const formattedSize = fileSizeBytes ? formatBytes(fileSizeBytes) : null;

  const handleDownload = async () => {
    try {
      toast.loading('Downloading document...', { id: 'task-doc-dl' });
      if (isDirect) {
        await tasksAPI.downloadDocument(task.id, filename);
      } else {
        await sessionResourcesAPI.downloadFile(sessionId, resource.id, filename);
      }
      toast.success('Download complete!', { id: 'task-doc-dl' });
    } catch {
      toast.error('Download failed or not permitted.', { id: 'task-doc-dl' });
    }
  };

  const handleOpenNewTab = () => {
    if (isExternalLink) {
      window.open(resource.url, '_blank', 'noopener,noreferrer');
    } else if (blobUrl) {
      window.open(blobUrl, '_blank');
    } else {
      handleDownload();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--overlay-scrim)] backdrop-blur-xs">
      <div className="relative w-full max-w-4xl rounded-2xl border border-[var(--border-color)] bg-[var(--surface-card)] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border-color)] bg-[var(--surface-subtle)]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[var(--color-accent-light)] text-[var(--color-accent-text)] flex flex-col items-center justify-center shrink-0 shadow-xs">
              <FileText className="w-4 h-4" />
              <span className="text-[8px] font-extrabold uppercase leading-none mt-0.5">
                {ext ? ext.toUpperCase() : 'DOC'}
              </span>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-accent-text)]">
                {isDirect ? 'Task Requirement Document' : 'Task Instructions Document'}
              </p>
              <h3 className="text-sm font-extrabold text-[var(--text-primary)] truncate">
                {isDirect ? filename : (resource?.title || filename)}
                {formattedSize && (
                  <span className="font-normal text-[var(--text-muted)] ml-1.5 font-mono text-xs">
                    ({formattedSize})
                  </span>
                )}
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {!isExternalLink && !isOfficeDoc && ['pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(ext) && (
              <div className="flex items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--surface-card)] px-2 py-1">
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.max(50, z - 25))}
                  className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--text-secondary)]"
                  title="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono px-1 text-[var(--text-primary)]">
                  {zoomLevel}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.min(200, z + 25))}
                  className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--text-secondary)]"
                  title="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {ext === 'pdf' && !isExternalLink && (
              <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--surface-card)] px-2 py-1">
                <span className="text-[11px] text-[var(--text-muted)]">Page</span>
                <input
                  type="number"
                  min="1"
                  value={pageNumber}
                  onChange={(e) => setPageNumber(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-11 text-center text-xs bg-transparent text-[var(--text-primary)] outline-none"
                />
              </div>
            )}

            <button
              type="button"
              onClick={handleOpenNewTab}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-color)] bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open</span>
            </button>

            {allowDownload && (
              <Button variant="primary" size="sm" icon={Download} onClick={handleDownload}>
                Download
              </Button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
              aria-label="Close document preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Viewer Body */}
        <div className="flex-1 overflow-auto bg-[var(--app-bg)] p-4 min-h-[420px] flex items-center justify-center">
          {loadingDoc ? (
            <div className="text-center py-12 space-y-3">
              <div className="w-8 h-8 mx-auto border-2 border-[var(--color-accent-text)] border-t-transparent rounded-full animate-spin" />
              <p className="text-xs font-semibold text-[var(--text-secondary)]">Loading secure preview...</p>
            </div>
          ) : docError ? (
            <div className="text-center max-w-md space-y-3 p-6 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300">
              <AlertTriangle className="w-8 h-8 mx-auto text-rose-400" />
              <p className="text-xs font-medium">{docError}</p>
              {allowDownload && (
                <Button variant="secondary" size="sm" icon={Download} onClick={handleDownload}>
                  Download Directly
                </Button>
              )}
            </div>
          ) : isExternalLink ? (
            <div className="text-center max-w-md space-y-3 p-6 rounded-2xl border border-[var(--border-color)] bg-[var(--surface-card)] shadow-xs">
              <FileText className="w-10 h-10 mx-auto text-[var(--color-accent-text)]" />
              <h4 className="text-sm font-extrabold text-[var(--text-primary)]">
                {resource.title}
              </h4>
              <p className="text-xs text-[var(--text-secondary)]">
                This instruction guide is hosted externally. Open it in a new browser tab to review before starting your work.
              </p>
              <button
                type="button"
                onClick={handleOpenNewTab}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-[var(--color-accent-contrast)] text-xs font-bold transition-colors cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Resource</span>
              </button>
            </div>
          ) : isOfficeDoc ? (
            /* Dedicated Office / Word DOCX Card */
            <div className="text-center max-w-lg space-y-4 p-8 rounded-2xl border border-[var(--border-accent)] bg-[var(--surface-card)] shadow-lg">
              <div className="w-16 h-16 rounded-2xl bg-[var(--color-accent-light)] border border-[var(--border-accent)] text-[var(--color-accent-text)] flex flex-col items-center justify-center mx-auto shadow-xs">
                <FileText className="w-7 h-7" />
                <span className="text-[10px] font-black uppercase tracking-wider mt-0.5">
                  {ext.toUpperCase()}
                </span>
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-extrabold text-[var(--text-primary)] break-all">
                  {filename}
                </h4>
                {formattedSize && (
                  <p className="text-xs text-[var(--text-muted)] font-mono">
                    Size: {formattedSize} &middot; {ext.toUpperCase()} Document
                  </p>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-md mx-auto">
                Microsoft Word (.docx) documents cannot be rendered inline inside web browsers. Download this file to review the full task instructions in Word, LibreOffice, or Google Docs.
              </p>
              <div className="flex items-center justify-center gap-3 pt-2">
                <Button variant="primary" size="md" icon={Download} onClick={handleDownload}>
                  Download Document
                </Button>
                <button
                  type="button"
                  onClick={handleOpenNewTab}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] text-xs font-bold text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open in Browser</span>
                </button>
              </div>
            </div>
          ) : ['pdf', 'txt', 'md'].includes(ext) ? (
            <iframe
              src={ext === 'pdf' ? `${previewUrl}#page=${pageNumber}&zoom=${zoomLevel}` : previewUrl}
              title={isDirect ? filename : (resource?.title || filename)}
              className="w-full h-[66vh] rounded-xl border border-[var(--border-color)] bg-white"
            />
          ) : ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif'].includes(ext) ? (
            <div className="overflow-auto max-h-[66vh] w-full text-center">
              <img
                src={previewUrl}
                alt={isDirect ? filename : (resource?.title || filename)}
                style={{ transform: `scale(${zoomLevel / 100})`, transformOrigin: 'top center' }}
                className="max-h-[62vh] mx-auto object-contain rounded-lg transition-transform"
              />
            </div>
          ) : (
            <div className="text-center max-w-md space-y-3 p-6 rounded-2xl border border-[var(--border-color)] bg-[var(--surface-card)]">
              <FileText className="w-10 h-10 mx-auto text-[var(--color-accent-text)]" />
              <h4 className="text-sm font-extrabold text-[var(--text-primary)]">{filename}</h4>
              <p className="text-xs text-[var(--text-secondary)]">
                Preview is not available inline for {ext ? ext.toUpperCase() : 'this'} format.
              </p>
              {allowDownload && (
                <Button variant="primary" size="sm" icon={Download} onClick={handleDownload}>
                  Download Document
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. TASK DETAILS & IN-PLACE SUBMISSION MODAL (Never Redirects to /submissions)
// ============================================================================
export const TaskDetailsAndSubmitModal = ({
  task,
  initialMode = 'details',
  onClose,
  onOpenDocument,
  onToggleChecklist,
  onSubmitted,
}) => {
  const [mode, setMode] = useState(initialMode);
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [textContent, setTextContent] = useState('');
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setMode(initialMode);
    setEvidenceUrl('');
    setTextContent('');
    setNotes('');
    setFiles([]);
  }, [task?.id, initialMode]);

  if (!task) return null;

  const statusMeta = getStudentTaskStatusMeta(task);
  const history = Array.isArray(task.submission_history)
    ? task.submission_history
    : task.submission
    ? [task.submission]
    : [];
  const latestSubmission = history[0] || task.submission || null;
  const latestReview = latestSubmission?.review || task.latest_review || null;
  const checklist = Array.isArray(task.checklist) ? task.checklist : [];

  const hasDirectDoc = Boolean(
    task.has_requirement_document ||
    task.requirement_doc_name ||
    task.requirement_doc_stored_path
  );
  const hasSessionDoc = Boolean(task.has_document && task.related_resource);
  const hasDocument = hasDirectDoc || hasSessionDoc;

  const documentTitle = hasDirectDoc
    ? (task.requirement_doc_name || 'Requirement Document')
    : (task.related_resource?.title || task.related_resource?.filename || 'Instruction Document');

  const docExt = documentTitle.includes('.')
    ? documentTitle.split('.').pop().toUpperCase()
    : 'DOC';

  const docSizeBytes = hasDirectDoc
    ? task.requirement_doc_size_bytes
    : task.related_resource?.size_bytes;

  const docFormattedSize = docSizeBytes ? formatBytes(docSizeBytes) : null;

  const handleDownloadTaskDoc = async () => {
    try {
      toast.loading('Downloading requirement document...', { id: 'task-doc-dl-modal' });
      if (hasDirectDoc) {
        await tasksAPI.downloadDocument(task.id, documentTitle);
      } else if (task.related_resource) {
        const sessId = task.related_resource.session_id || task.session_id;
        await sessionResourcesAPI.downloadFile(sessId, task.related_resource.id, documentTitle);
      }
      toast.success('Download complete!', { id: 'task-doc-dl-modal' });
    } catch {
      toast.error('Download failed or not permitted.', { id: 'task-doc-dl-modal' });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!statusMeta.canSubmit) {
      toast.error('This task is already approved and cannot be overwritten.');
      return;
    }

    if (!evidenceUrl.trim() && !textContent.trim() && !notes.trim() && files.length === 0) {
      toast.error('Please provide a deliverable link, summary, notes, or upload a file.');
      return;
    }

    const formData = new FormData();
    formData.append('task_id', task.id);
    if (evidenceUrl.trim()) formData.append('link', evidenceUrl.trim());
    if (textContent.trim()) formData.append('text_content', textContent.trim());
    if (notes.trim()) formData.append('note', notes.trim());
    for (let i = 0; i < files.length; i += 1) {
      formData.append('files', files[i]);
    }

    try {
      setSubmitting(true);
      await submissionsAPI.submitWork(formData);
      toast.success(
        statusMeta.isResubmit
          ? 'Updated deliverables resubmitted for review!'
          : 'Work submitted for Domain Lead evaluation!'
      );
      if (onSubmitted) await onSubmitted();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to submit deliverables.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--overlay-scrim)] backdrop-blur-xs">
      <div className="relative w-full max-w-2xl rounded-2xl border border-[var(--border-color)] bg-[var(--surface-card)] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-[var(--border-color)] bg-[var(--surface-subtle)]">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  task.is_mandatory !== false
                    ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]'
                    : 'bg-[var(--status-success-bg)] text-[var(--status-success-text)]'
                }`}
              >
                {task.is_mandatory !== false
                  ? 'Mandatory'
                  : `Optional · Week ${task.week_number || 1}`}
              </span>
              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statusMeta.badgeClass}`}>
                {statusMeta.label}
              </span>
              {task.domain_name && (
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-accent-text)]">
                  {task.domain_name}
                </span>
              )}
            </div>
            <h2 className="text-lg font-extrabold text-[var(--text-primary)] leading-snug">
              {mode === 'submit'
                ? `${statusMeta.isResubmit ? 'Resubmit Work' : 'Submit Work'} — ${task.title}`
                : task.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {mode === 'details' ? (
            <>
              {/* Instructions & Metadata */}
              <div className="space-y-3">
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-line">
                  {task.description || 'Review the requirements below and submit your deliverables before the evaluation window closes.'}
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                      Deadline
                    </span>
                    <span className="text-xs font-bold text-[var(--text-primary)] mt-0.5 block">
                      {task.deadline ? new Date(task.deadline).toLocaleDateString() : 'Flexible window'}
                    </span>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                      Format
                    </span>
                    <span className="text-xs font-bold text-[var(--text-primary)] capitalize mt-0.5 block">
                      {(task.submission_format || 'Link / Files').replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                      Phase / Week
                    </span>
                    <span className="text-xs font-bold text-[var(--text-primary)] mt-0.5 block">
                      Phase {task.phase_number || 1} · Week {task.week_number || 1}
                    </span>
                  </div>
                </div>
              </div>

              {/* Associated Document Banner — Shown when either a direct requirement doc or session resource exists */}
              {hasDocument && (
                <div className="rounded-xl border border-[var(--border-accent)] bg-[var(--color-accent-light)]/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[var(--surface-card)] border border-[var(--border-accent)] text-[var(--color-accent-text)] flex flex-col items-center justify-center shrink-0 shadow-xs">
                      <FileText className="w-4 h-4" />
                      <span className="text-[8px] font-extrabold uppercase leading-none mt-0.5">
                        {docExt}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--color-accent-text)] block">
                        {hasDirectDoc ? 'Task Requirement Document' : 'Associated Instruction Document'}
                      </span>
                      <span className="text-xs font-bold text-[var(--text-primary)] truncate block">
                        {documentTitle}
                        {docFormattedSize && (
                          <span className="font-normal text-[var(--text-muted)] ml-1.5 font-mono text-[11px]">
                            ({docFormattedSize})
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon={Eye}
                      onClick={() => onOpenDocument && onOpenDocument(task)}
                    >
                      Preview
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      icon={Download}
                      onClick={handleDownloadTaskDoc}
                    >
                      Download
                    </Button>
                  </div>
                </div>
              )}

              {/* Interactive Checklist */}
              {checklist.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Requirements Checklist ({checklist.filter((c) => c.completed).length}/{checklist.length})
                  </h4>
                  <div className="space-y-1.5">
                    {checklist.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onToggleChecklist && onToggleChecklist(task.id, item.id, item.completed)}
                        className={`w-full flex items-start gap-2.5 p-2.5 rounded-xl border text-left text-xs transition-colors ${
                          item.completed
                            ? 'bg-[var(--surface-subtle)] border-[var(--border-subtle)] text-[var(--text-muted)] line-through'
                            : 'bg-[var(--surface-card)] border-[var(--border-color)] text-[var(--text-primary)] hover:border-[var(--border-accent)]'
                        }`}
                      >
                        {item.completed ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--color-accent)] shrink-0 mt-0.5" />
                        ) : (
                          <Circle className="w-4 h-4 text-[var(--text-muted)] shrink-0 mt-0.5" />
                        )}
                        <span>{item.text || item.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Submission Status & History */}
              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-3">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  <span>Your Submission Status</span>
                </h4>

                {history.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-color)] bg-[var(--surface-subtle)] p-5 text-center space-y-1.5">
                    <p className="text-xs font-bold text-[var(--text-primary)]">
                      No deliverables submitted yet
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Review the task instructions first. Your status remains unchanged until you submit your work.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {latestReview?.feedback && (
                      <div className="rounded-xl border border-[var(--border-color)] bg-[var(--surface-subtle)] p-4 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                            Domain Lead Feedback
                          </span>
                          {latestReview.star_rating && (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600">
                              <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                              {latestReview.star_rating}/5
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                          {latestReview.feedback}
                        </p>
                      </div>
                    )}

                    <div className="space-y-2">
                      {history.map((sub) => (
                        <div
                          key={sub.id}
                          className="rounded-xl border border-[var(--border-color)] bg-[var(--surface-card)] p-3.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-[var(--color-accent-light)] text-[var(--color-accent-text)] font-mono text-[10px] font-bold">
                                v{sub.version}
                              </span>
                              <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {sub.submitted_at ? new Date(sub.submitted_at).toLocaleString() : 'Submitted'}
                              </span>
                            </div>
                            <span className="text-[11px] font-semibold capitalize text-[var(--text-secondary)]">
                              {sub.review?.decision ? sub.review.decision.replace(/_/g, ' ') : 'Awaiting Review'}
                            </span>
                          </div>

                          {sub.link && (
                            <a
                              href={sub.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-accent-text)] hover:underline break-all"
                            >
                              <LinkIcon className="w-3 h-3 shrink-0" />
                              <span>{sub.link}</span>
                            </a>
                          )}

                          {sub.note && (
                            <p className="text-xs text-[var(--text-secondary)]">{sub.note}</p>
                          )}

                          {sub.files?.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {sub.files.map((f) => (
                                <button
                                  key={f.id}
                                  type="button"
                                  onClick={() => submissionsAPI.downloadSubmissionFile(f.id, f.original_name)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border-color)] text-[11px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                                  title="Download submission file"
                                >
                                  <Download className="w-3 h-3 text-[var(--color-accent-text)]" />
                                  <span>{f.original_name}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* SUBMIT / RESUBMIT FORM */
            <form id="student-task-submit-form" onSubmit={handleSubmit} className="space-y-4">
              {statusMeta.isResubmit && latestReview?.feedback && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Previous Reviewer Feedback</span>
                  </div>
                  <p className="text-xs text-amber-900">{latestReview.feedback}</p>
                </div>
              )}

              {hasDocument && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-3.5 py-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-[var(--color-accent-text)] shrink-0" />
                    <span className="text-xs text-[var(--text-secondary)] truncate">
                      {hasDirectDoc ? 'Requirement' : 'Reference'}:{' '}
                      <strong className="text-[var(--text-primary)]">{documentTitle}</strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDocument && onOpenDocument(task)}
                    className="text-xs font-bold text-[var(--color-accent-text)] hover:underline shrink-0 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Preview
                  </button>
                </div>
              )}

              <label className="grid gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                Deliverable / Repository / Live URL
                <input
                  type="url"
                  value={evidenceUrl}
                  onChange={(e) => setEvidenceUrl(e.target.value)}
                  placeholder="https://github.com/username/project-repo"
                  className="w-full min-h-10 rounded-xl border border-[var(--input-border)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--surface-card)]"
                />
              </label>

              <label className="grid gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                Summary / Implementation Notes
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Summarize what you built, tested, or updated in this submission..."
                  className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--surface-card)]"
                />
              </label>

              <label className="grid gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                Attach Deliverable Files (Optional)
                <div className="rounded-xl border border-dashed border-[var(--input-border)] bg-[var(--surface-subtle)] p-4 text-center space-y-1.5">
                  <UploadCloud className="w-5 h-5 mx-auto text-[var(--color-accent-text)]" />
                  <input
                    type="file"
                    multiple
                    onChange={(e) => setFiles(Array.from(e.target.files || []))}
                    className="block w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[var(--color-accent-light)] file:text-[var(--color-accent-text)] hover:file:bg-[var(--surface-hover)] cursor-pointer"
                  />
                  {files.length > 0 && (
                    <p className="text-[11px] font-semibold text-[var(--color-accent-text)]">
                      {files.length} file{files.length === 1 ? '' : 's'} selected
                    </p>
                  )}
                </div>
              </label>

              <p className="text-[11px] text-[var(--text-muted)]">
                Submitting creates version v{(latestSubmission?.version || 0) + 1} while preserving all previous submission history.
              </p>
            </form>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-[var(--border-color)] bg-[var(--surface-subtle)]">
          {mode === 'submit' ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={ArrowLeft}
                onClick={() => setMode('details')}
                disabled={submitting}
              >
                Back to Details
              </Button>
              <Button
                type="submit"
                form="student-task-submit-form"
                variant="primary"
                size="sm"
                icon={Send}
                isLoading={submitting}
              >
                {statusMeta.isResubmit ? 'Resubmit Work' : 'Submit Work'}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Close
              </Button>
              <div className="flex items-center gap-2">
                {hasDocument && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={Eye}
                    onClick={() => onOpenDocument && onOpenDocument(task)}
                  >
                    View Document
                  </Button>
                )}
                {statusMeta.canSubmit && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    icon={Send}
                    onClick={() => setMode('submit')}
                  >
                    {statusMeta.isResubmit ? 'Resubmit Work' : 'Submit Work'}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

