import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  curriculumAPI,
  sessionsAPI,
  sessionResourcesAPI,
} from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import { LoadingSpinner, Modal } from '../../components/common/StatCard';
import {
  AdminStatusPill,
  AdminEmptyState,
} from '../../components/admin/AdminUI';
import ResourcePreviewModal from '../../components/admin/ResourcePreviewModal';
import {
  BookOpen,
  FileText,
  ExternalLink,
  Download,
  Eye,
  Search,
  Plus,
  UploadCloud,
  Link2,
  Pencil,
  RefreshCw,
  Archive,
  RotateCcw,
  Trash2,
  Check,
  Lock,
  AlertTriangle,
  X,
  File as FileIcon,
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

const formatDate = (iso) => {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return '—';
  }
};

const getCategoryEyebrow = (item) => {
  if (!item.hasFile) {
    if (item.resourceType === 'video') return 'VIDEO REFERENCE';
    return 'DOCUMENTATION · LINK';
  }
  const ext = item.fileName && item.fileName.includes('.')
    ? item.fileName.split('.').pop().toUpperCase()
    : '';
  const typeLabel =
    item.resourceType === 'slide'
      ? 'SLIDE DECK'
      : item.resourceType === 'code'
        ? 'TECHNICAL FILE'
        : 'DOCUMENT';
  return ext ? `${typeLabel} · ${ext}` : typeLabel;
};

const normalizeUnifiedResource = (raw, source) => {
  if (source === 'curriculum') {
    const hasFile = Boolean(raw.has_file);
    return {
      key: `curriculum:${raw.id}`,
      source: 'curriculum',
      id: raw.id,
      title: raw.title,
      description: raw.description || '',
      resourceType: raw.resource_type || (hasFile ? 'document' : 'link'),
      hasFile,
      fileName: raw.file_name || null,
      fileType: raw.file_type || null,
      fileSizeBytes: raw.file_size_bytes || null,
      externalUrl: raw.external_url || null,
      domainId: raw.domain_id,
      domainName: raw.domain_name || 'Domain',
      phaseNumber: raw.phase_number ?? null,
      weekNumber: raw.week_number ?? null,
      sessionId: raw.session_id ?? null,
      sessionTitle: raw.session_title || null,
      isStandalone: Boolean(raw.is_standalone),
      isMandatory: Boolean(raw.is_mandatory),
      isPublished: Boolean(raw.is_published),
      isArchived: Boolean(raw.is_archived),
      status: raw.status || (raw.is_archived ? 'archived' : raw.is_published ? 'published' : 'draft'),
      uploaderName: raw.uploader_name || null,
      createdAt: raw.created_at || null,
      updatedAt: raw.updated_at || null,
      taskReferences: raw.task_references || [],
      canHardDelete: Boolean(raw.can_hard_delete),
    };
  }

  const hasFile = Boolean(raw.stored_path || raw.type === 'document');
  const isArchived = Boolean(raw.is_archived);
  const isPublished = !isArchived && raw.is_published !== false && raw.status !== 'draft';
  return {
    key: `session:${raw.session_id}:${raw.id}`,
    source: 'session',
    id: raw.id,
    title: raw.title || raw.original_name || raw.filename || 'Session Resource',
    description: raw.description || '',
    resourceType: hasFile ? 'document' : 'link',
    hasFile,
    fileName: raw.original_name || raw.filename || null,
    fileType: raw.mime_type || raw.file_extension || null,
    fileSizeBytes: raw.file_size || null,
    externalUrl: raw.url || null,
    domainId: raw.domain_id,
    domainName: raw.domain_name || 'Domain',
    phaseNumber: raw.phase_number ?? 1,
    weekNumber: raw.week_number ?? 1,
    sessionId: raw.session_id ?? null,
    sessionTitle: raw.session_title || null,
    isStandalone: false,
    isMandatory: Boolean(raw.is_mandatory),
    isPublished,
    isArchived,
    status: isArchived ? 'archived' : isPublished ? 'published' : 'draft',
    uploaderName: raw.uploader_name || null,
    createdAt: raw.created_at || null,
    updatedAt: raw.updated_at || null,
    taskReferences: raw.task_references || [],
    canHardDelete: Boolean(raw.can_hard_delete),
  };
};

export const ResourcesPage = () => {
  const { isDomainAdmin, isGlobalAdmin } = useAuth();
  const { currentDomain, domains, allDomains } = useDomain();

  const authorizedDomains = useMemo(
    () => (isGlobalAdmin && allDomains.length > 0 ? allDomains : domains),
    [isGlobalAdmin, allDomains, domains]
  );
  const hasNoAssignedDomains = isDomainAdmin && authorizedDomains.length === 0;

  const [uploadConfig, setUploadConfig] = useState({
    max_file_size_bytes: 50 * 1024 * 1024,
    max_file_size_mb: 50,
    allowed_extensions: [
      '.csv', '.doc', '.docx', '.jpeg', '.jpg', '.json', '.md',
      '.pdf', '.png', '.ppt', '.pptx', '.txt', '.webp', '.xls',
      '.xlsx', '.yaml', '.yml', '.zip',
    ],
  });

  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [domainFilter, setDomainFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('active');
  const [placementFilter, setPlacementFilter] = useState('all');

  const [previewResource, setPreviewResource] = useState(null);

  // Add / Edit Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingResource, setEditingResource] = useState(null);
  const [addMode, setAddMode] = useState('upload');
  const [formState, setFormState] = useState({
    title: '',
    description: '',
    resource_type: 'document',
    external_url: '',
    domain_id: '',
    phase_number: '',
    week_number: '',
    session_id: '',
    is_published: true,
    is_mandatory: false,
  });
  const [selectedFile, setSelectedFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef(null);

  const [domainPhases, setDomainPhases] = useState([]);
  const [domainWeeks, setDomainWeeks] = useState([]);
  const [domainSessions, setDomainSessions] = useState([]);

  // Replace File modal state
  const [replaceTarget, setReplaceTarget] = useState(null);
  const [replaceFile, setReplaceFile] = useState(null);
  const [replaceDragging, setReplaceDragging] = useState(false);
  const [replaceProgress, setReplaceProgress] = useState(0);
  const [replacing, setReplacing] = useState(false);
  const replaceInputRef = useRef(null);

  // Delete confirmation modal (strictly unused drafts only)
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    curriculumAPI
      .getResourceConfig()
      .then((res) => {
        if (res.data) setUploadConfig(res.data);
      })
      .catch(() => {});
  }, []);

  const fetchResources = useCallback(async () => {
    if (hasNoAssignedDomains) {
      setResources([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const scopeParams = {
        include_archived: true,
        ...(currentDomain ? { domain_id: currentDomain.id } : {}),
      };

      const [currRes, sessRes] = await Promise.all([
        curriculumAPI.listResources(scopeParams).catch(() => ({ data: [] })),
        sessionResourcesAPI.listAll(scopeParams).catch(() => ({ data: { items: [] } })),
      ]);

      const seen = new Set();
      const unified = [];

      (currRes.data || []).forEach((item) => {
        const norm = normalizeUnifiedResource(item, 'curriculum');
        if (!seen.has(norm.key)) {
          seen.add(norm.key);
          unified.push(norm);
        }
      });

      (sessRes.data?.items || []).forEach((item) => {
        const norm = normalizeUnifiedResource(item, 'session');
        if (!seen.has(norm.key)) {
          seen.add(norm.key);
          unified.push(norm);
        }
      });

      unified.sort((a, b) => {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tb - ta;
      });

      setResources(unified);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load resources');
    } finally {
      setLoading(false);
    }
  }, [currentDomain, hasNoAssignedDomains]);

  useEffect(() => {
    fetchResources();
  }, [fetchResources]);

  useEffect(() => {
    setDomainFilter('all');
  }, [currentDomain?.id]);

  useEffect(() => {
    const did = Number(formState.domain_id);
    if (!drawerOpen || !did) {
      setDomainPhases([]);
      setDomainSessions([]);
      return;
    }

    Promise.all([
      curriculumAPI.listPhases({ domain_id: did, include_unpublished: true }).catch(() => ({ data: [] })),
      sessionsAPI.list({ domain_id: did }).catch(() => ({ data: { items: [] } })),
    ]).then(([phRes, sessRes]) => {
      setDomainPhases(Array.isArray(phRes.data) ? phRes.data : phRes.data?.items || []);
      setDomainSessions(sessRes.data?.items || []);
    });
  }, [drawerOpen, formState.domain_id]);

  useEffect(() => {
    const did = Number(formState.domain_id);
    const pnum = formState.phase_number ? Number(formState.phase_number) : null;
    if (!drawerOpen || !did || !pnum) {
      setDomainWeeks([]);
      return;
    }
    curriculumAPI
      .listWeeks({ domain_id: did, phase_number: pnum })
      .then((res) => setDomainWeeks(Array.isArray(res.data) ? res.data : res.data?.items || []))
      .catch(() => setDomainWeeks([]));
  }, [drawerOpen, formState.domain_id, formState.phase_number]);

  const archivedCount = useMemo(
    () => resources.filter((r) => r.isArchived).length,
    [resources]
  );

  const filteredResources = useMemo(() => {
    const q = search.trim().toLowerCase();
    return resources.filter((item) => {
      if (statusFilter === 'active' && item.isArchived) return false;
      if (statusFilter === 'published' && (item.isArchived || !item.isPublished)) return false;
      if (statusFilter === 'draft' && (item.isArchived || item.isPublished)) return false;
      if (statusFilter === 'archived' && !item.isArchived) return false;

      if (!currentDomain && domainFilter !== 'all' && String(item.domainId) !== String(domainFilter)) {
        return false;
      }
      if (typeFilter !== 'all' && item.resourceType !== typeFilter) {
        return false;
      }
      if (placementFilter === 'standalone' && !item.isStandalone) return false;
      if (placementFilter === 'associated' && item.isStandalone) return false;

      if (q) {
        const hay = `${item.title} ${item.description} ${item.fileName || ''} ${item.domainName} ${item.sessionTitle || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [resources, statusFilter, currentDomain, domainFilter, typeFilter, placementFilter, search]);

  const validateSelectedFile = (file) => {
    if (!file) return null;
    const ext = file.name.includes('.') ? `.${file.name.split('.').pop().toLowerCase()}` : '';
    if (!uploadConfig.allowed_extensions.includes(ext)) {
      return `Unsupported format "${ext || 'unknown'}". Allowed: ${uploadConfig.allowed_extensions.join(', ')}`;
    }
    if (file.size === 0) {
      return 'Selected file is empty (0 bytes).';
    }
    if (file.size > uploadConfig.max_file_size_bytes) {
      return `File exceeds the maximum configured limit of ${uploadConfig.max_file_size_mb} MB.`;
    }
    return null;
  };

  const handleFilePick = (file, forReplace = false) => {
    const err = validateSelectedFile(file);
    if (err) {
      toast.error(err);
      return;
    }
    if (forReplace) {
      setReplaceFile(file);
    } else {
      setSelectedFile(file);
      if (!formState.title.trim()) {
        const base = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
        setFormState((prev) => ({ ...prev, title: base }));
      }
    }
  };

  const openAddDrawer = () => {
    const defaultDomainId = currentDomain?.id || authorizedDomains[0]?.id || '';
    setEditingResource(null);
    setAddMode('upload');
    setSelectedFile(null);
    setUploadProgress(0);
    setFormState({
      title: '',
      description: '',
      resource_type: 'document',
      external_url: '',
      domain_id: defaultDomainId ? String(defaultDomainId) : '',
      phase_number: '',
      week_number: '',
      session_id: '',
      is_published: true,
      is_mandatory: false,
    });
    setDrawerOpen(true);
  };

  const openEditDrawer = (item) => {
    setEditingResource(item);
    setAddMode(item.hasFile ? 'upload' : 'link');
    setSelectedFile(null);
    setUploadProgress(0);
    setFormState({
      title: item.title || '',
      description: item.description || '',
      resource_type: item.resourceType || (item.hasFile ? 'document' : 'link'),
      external_url: item.externalUrl || '',
      domain_id: item.domainId ? String(item.domainId) : '',
      phase_number: item.phaseNumber != null ? String(item.phaseNumber) : '',
      week_number: item.weekNumber != null ? String(item.weekNumber) : '',
      session_id: item.sessionId != null ? String(item.sessionId) : '',
      is_published: item.isPublished,
      is_mandatory: item.isMandatory,
    });
    setDrawerOpen(true);
  };

  const handleSaveResource = async (e) => {
    e.preventDefault();
    if (!formState.title.trim()) {
      toast.error('Please enter a resource title.');
      return;
    }

    const domId = Number(formState.domain_id);
    if (!domId) {
      toast.error('Please select an authorized domain.');
      return;
    }

    try {
      setSubmitting(true);
      setUploadProgress(0);

      if (editingResource) {
        if (editingResource.source === 'curriculum') {
          const payload = {
            title: formState.title.trim(),
            description: formState.description.trim() || null,
            resource_type: formState.resource_type,
            domain_id: domId,
            phase_number: formState.phase_number ? Number(formState.phase_number) : null,
            week_number: formState.week_number ? Number(formState.week_number) : null,
            session_id: formState.session_id ? Number(formState.session_id) : null,
            is_mandatory: formState.is_mandatory,
            is_published: formState.is_published,
          };
          if (!editingResource.hasFile) {
            payload.external_url = formState.external_url.trim();
          }
          await curriculumAPI.updateResource(editingResource.id, payload);
          toast.success('Resource updated successfully.');
        } else {
          const payload = {
            title: formState.title.trim(),
            description: formState.description.trim(),
            is_mandatory: formState.is_mandatory,
            status: formState.is_published ? 'published' : 'draft',
          };
          if (!editingResource.hasFile && formState.external_url.trim()) {
            payload.url = formState.external_url.trim();
          }
          if (formState.session_id && Number(formState.session_id) !== editingResource.sessionId) {
            payload.target_session_id = Number(formState.session_id);
          }
          await sessionResourcesAPI.update(editingResource.sessionId, editingResource.id, payload);
          toast.success('Session resource updated.');
        }
      } else if (addMode === 'upload') {
        if (!selectedFile) {
          toast.error('Please select or drop a file to upload.');
          setSubmitting(false);
          return;
        }
        const fd = new FormData();
        fd.append('domain_id', String(domId));
        fd.append('title', formState.title.trim());
        if (formState.description.trim()) fd.append('description', formState.description.trim());
        fd.append('resource_type', formState.resource_type);
        fd.append('is_mandatory', String(formState.is_mandatory));
        fd.append('is_published', String(formState.is_published));
        if (formState.phase_number) fd.append('phase_number', String(formState.phase_number));
        if (formState.week_number) fd.append('week_number', String(formState.week_number));
        if (formState.session_id) fd.append('session_id', String(formState.session_id));
        fd.append('file', selectedFile);

        await curriculumAPI.uploadResource(fd, {
          onUploadProgress: (evt) => {
            if (evt.total) {
              setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
            }
          },
        });
        toast.success('Resource uploaded successfully.');
      } else {
        if (!formState.external_url.trim()) {
          toast.error('Please enter a valid HTTP or HTTPS URL.');
          setSubmitting(false);
          return;
        }
        await curriculumAPI.createLinkResource({
          domain_id: domId,
          title: formState.title.trim(),
          description: formState.description.trim() || null,
          resource_type: formState.resource_type === 'document' ? 'link' : formState.resource_type,
          external_url: formState.external_url.trim(),
          phase_number: formState.phase_number ? Number(formState.phase_number) : null,
          week_number: formState.week_number ? Number(formState.week_number) : null,
          session_id: formState.session_id ? Number(formState.session_id) : null,
          is_mandatory: formState.is_mandatory,
          is_published: formState.is_published,
        });
        toast.success('External link resource created.');
      }

      setDrawerOpen(false);
      await fetchResources();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save resource.');
    } finally {
      setSubmitting(false);
      setUploadProgress(0);
    }
  };

  const handleReplaceFileSubmit = async (e) => {
    e.preventDefault();
    if (!replaceTarget || !replaceFile) {
      toast.error('Select a replacement file first.');
      return;
    }
    try {
      setReplacing(true);
      setReplaceProgress(0);
      const fd = new FormData();
      fd.append('file', replaceFile);
      const progressConfig = {
        onUploadProgress: (evt) => {
          if (evt.total) setReplaceProgress(Math.round((evt.loaded * 100) / evt.total));
        },
      };

      const res =
        replaceTarget.source === 'curriculum'
          ? await curriculumAPI.replaceResourceFile(replaceTarget.id, fd, progressConfig)
          : await sessionResourcesAPI.replaceFile(replaceTarget.sessionId, replaceTarget.id, fd, progressConfig);

      if (res.data?.task_warning) {
        toast.success(res.data.task_warning, { duration: 5000 });
      } else {
        toast.success('File replaced cleanly.');
      }
      setReplaceTarget(null);
      setReplaceFile(null);
      await fetchResources();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to replace file.');
    } finally {
      setReplacing(false);
      setReplaceProgress(0);
    }
  };

  const handleTogglePublish = async (item) => {
    try {
      const nextPublished = !item.isPublished;
      if (item.source === 'curriculum') {
        await curriculumAPI.updateResource(item.id, { is_published: nextPublished });
      } else {
        await sessionResourcesAPI.update(item.sessionId, item.id, {
          status: nextPublished ? 'published' : 'draft',
        });
      }
      toast.success(nextPublished ? 'Resource published.' : 'Resource moved to draft.');
      await fetchResources();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to change publication status.');
    }
  };

  const handleArchiveToggle = async (item) => {
    try {
      if (item.source === 'curriculum') {
        if (item.isArchived) {
          await curriculumAPI.restoreResource(item.id);
          toast.success('Resource restored as Draft.');
        } else {
          await curriculumAPI.archiveResource(item.id);
          toast.success('Resource archived safely.');
        }
      } else {
        await sessionResourcesAPI.update(item.sessionId, item.id, {
          is_archived: !item.isArchived,
        });
        toast.success(item.isArchived ? 'Session resource restored as Draft.' : 'Session resource archived safely.');
      }
      await fetchResources();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update archive status.');
    }
  };

  const handlePermanentDelete = async () => {
    if (!deleteTarget) return;
    try {
      setDeleting(true);
      if (deleteTarget.source === 'curriculum') {
        await curriculumAPI.deleteResource(deleteTarget.id, true);
      } else {
        await sessionResourcesAPI.delete(deleteTarget.sessionId, deleteTarget.id);
      }
      toast.success('Unused draft resource permanently deleted.');
      setDeleteTarget(null);
      await fetchResources();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Cannot permanently delete this resource.');
    } finally {
      setDeleting(false);
    }
  };

  const handleDownload = async (item) => {
    if (!item.hasFile && item.externalUrl) {
      window.open(item.externalUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    try {
      if (item.source === 'session') {
        await sessionResourcesAPI.downloadFile(item.sessionId, item.id, item.fileName || item.title);
      } else {
        await curriculumAPI.downloadResourceFile(item.id, item.fileName || item.title);
      }
    } catch {
      toast.error('Unable to download file.');
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F7FAF8] min-h-screen">
      <TopBar
        title="Resource Library"
        subtitle={
          currentDomain
            ? `${currentDomain.name} · Learning documents, slides, and links`
            : 'Learning documents, slides, and links across authorized domains'
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full space-y-6">
        {/* Clean Header matching Resource Library reference */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-['Manrope'] text-2xl md:text-[32px] font-extrabold tracking-[-0.03em] text-[#172B24] leading-tight">
              Resource Library
            </h1>
            <p className="mt-1.5 text-xs sm:text-[13px] text-[#64756B]">
              Manage documentation, links, guides, and uploaded learning documents from one place.
            </p>
          </div>

          {!hasNoAssignedDomains && (
            <Button variant="primary" size="sm" icon={Plus} onClick={openAddDrawer}>
              Add Resource
            </Button>
          )}
        </div>

        {hasNoAssignedDomains ? (
          <AdminEmptyState
            icon={Lock}
            title="No Domain Workspace Assigned"
            description="Your Domain Admin account has no assigned technical domains yet. Ask a Super Admin to assign a domain before managing resources."
          />
        ) : (
          <>
            {/* Slim Single-Row Search & Filter Bar */}
            <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 rounded-2xl border border-[#E5EBE7] bg-white p-3 shadow-[0_5px_18px_rgba(32,70,49,0.02)]">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-[#7A8B82] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search resources by title, filename, or session..."
                  className="h-9 w-full rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] pl-8 pr-3 text-xs text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!currentDomain && authorizedDomains.length > 1 && (
                  <select
                    aria-label="Filter by domain"
                    value={domainFilter}
                    onChange={(e) => setDomainFilter(e.target.value)}
                    className="h-9 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] px-2.5 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                  >
                    <option value="all">All Domains</option>
                    {authorizedDomains.map((d) => (
                      <option key={d.id} value={String(d.id)}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  aria-label="Filter by resource type"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className="h-9 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] px-2.5 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                >
                  <option value="all">All Types</option>
                  <option value="document">Document</option>
                  <option value="slide">Slide</option>
                  <option value="link">External Link</option>
                  <option value="code">Code / Data</option>
                  <option value="video">Video</option>
                </select>

                <select
                  aria-label="Filter by placement"
                  value={placementFilter}
                  onChange={(e) => setPlacementFilter(e.target.value)}
                  className="h-9 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] px-2.5 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                >
                  <option value="all">All Placements</option>
                  <option value="standalone">Standalone</option>
                  <option value="associated">Linked</option>
                </select>

                <div className="inline-flex rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] p-0.5">
                  {[
                    ['active', 'Active'],
                    ['published', 'Published'],
                    ['draft', 'Draft'],
                    ['archived', `Archived (${archivedCount})`],
                  ].map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                        statusFilter === val
                          ? 'bg-[#2F8052] text-white'
                          : 'text-[#52635A] hover:text-[#172B24]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {loading ? (
              <div className="py-16 flex justify-center">
                <LoadingSpinner text="Loading resource library..." />
              </div>
            ) : filteredResources.length === 0 ? (
              <AdminEmptyState
                icon={BookOpen}
                title="No resources found"
                description={
                  search || typeFilter !== 'all' || placementFilter !== 'all' || statusFilter !== 'active'
                    ? 'Try adjusting or clearing your filters to view other resources.'
                    : 'Upload your first document, slide deck, template, or reference link into the Resource Library.'
                }
                action={
                  statusFilter === 'active' && !search ? (
                    <Button variant="primary" size="sm" icon={Plus} onClick={openAddDrawer}>
                      Add Resource
                    </Button>
                  ) : null
                }
              />
            ) : (
              /* Clean 3-Column Card Grid matching Screenshot 3 */
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {filteredResources.map((item) => {
                  const hasTaskLinks = item.taskReferences.length > 0;
                  const phaseLabel = item.isStandalone
                    ? 'Standalone'
                    : item.phaseNumber != null
                      ? `Phase ${item.phaseNumber}${item.weekNumber != null ? ` · Week ${item.weekNumber}` : ''}`
                      : 'Domain Library';

                  return (
                    <article
                      key={item.key}
                      className="rounded-2xl border border-[#E5EBE7] bg-white p-5 flex flex-col justify-between gap-4 shadow-[0_5px_18px_rgba(32,70,49,0.03)] hover:border-[#BFD9C8] transition-all"
                    >
                      <div className="space-y-4">
                        {/* Top Row: Mint Icon Tile + Status Pill */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E2F2E8] text-[#2F8052]">
                            {item.hasFile ? (
                              <FileText className="w-4 h-4" />
                            ) : (
                              <Link2 className="w-4 h-4" />
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap justify-end">
                            {item.isMandatory && <AdminStatusPill tone="warning">mandatory</AdminStatusPill>}
                            <AdminStatusPill>
                              {item.status === 'archived'
                                ? 'archived'
                                : item.status === 'published'
                                  ? 'published'
                                  : 'draft'}
                            </AdminStatusPill>
                          </div>
                        </div>

                        {/* Category Eyebrow + Title + 2-Line Description */}
                        <div>
                          <span className="block text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#2F8052]">
                            {getCategoryEyebrow(item)}
                          </span>
                          <h3 className="mt-1 font-['Manrope'] text-[15px] font-extrabold text-[#172B24] leading-snug line-clamp-2">
                            {item.title}
                          </h3>
                          <p className="mt-1.5 text-xs leading-5 text-[#64756B] line-clamp-2 min-h-[2.5rem]">
                            {item.description ||
                              (item.hasFile
                                ? item.fileName || 'Uploaded learning material'
                                : item.externalUrl || 'External reference link')}
                          </p>
                        </div>

                        {/* Soft Sage Metadata Box */}
                        <div className="rounded-xl border border-[#EDF1EE] bg-[#F7FAF8] divide-y divide-[#EDF1EE] px-3.5 py-0.5 text-[11px]">
                          {!currentDomain && (
                            <div className="flex items-center justify-between gap-3 py-2">
                              <span className="text-[#7A8B82]">Domain</span>
                              <span className="font-bold text-[#172B24] truncate text-right">
                                {item.domainName}
                              </span>
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-3 py-2">
                            <span className="text-[#7A8B82]">Placement</span>
                            <span className="font-bold text-[#172B24] truncate text-right">
                              {phaseLabel}
                            </span>
                          </div>
                          {item.sessionTitle && (
                            <div className="flex items-center justify-between gap-3 py-2">
                              <span className="text-[#7A8B82] shrink-0">Session</span>
                              <span className="font-bold text-[#172B24] truncate text-right">
                                {item.sessionTitle}
                              </span>
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-3 py-2">
                            <span className="text-[#7A8B82] shrink-0">
                              {item.hasFile ? 'Size' : 'Updated'}
                            </span>
                            <span className="font-bold text-[#172B24] truncate text-right">
                              {item.hasFile && item.fileSizeBytes
                                ? `${formatBytes(item.fileSizeBytes)}${item.uploaderName ? ` · ${item.uploaderName}` : ''}`
                                : formatDate(item.updatedAt || item.createdAt)}
                            </span>
                          </div>
                        </div>

                        {hasTaskLinks && (
                          <div className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] font-bold text-amber-800">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">
                              Linked to {item.taskReferences.map((t) => t.title).join(', ')}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Bottom-Right Crisp Square Icon Actions */}
                      <div className="pt-2 flex items-center justify-end gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setPreviewResource(item)}
                          title="Preview"
                          aria-label="Preview resource"
                          className="grid h-8 w-8 place-items-center rounded-lg border border-[#E5EBE7] bg-white text-[#52635A] hover:border-[#BFD9C8] hover:text-[#2F8052] transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDownload(item)}
                          title={item.hasFile ? 'Download file' : 'Open external link'}
                          aria-label={item.hasFile ? 'Download file' : 'Open external link'}
                          className="grid h-8 w-8 place-items-center rounded-lg border border-[#E5EBE7] bg-white text-[#52635A] hover:border-[#BFD9C8] hover:text-[#172B24] transition-colors"
                        >
                          {item.hasFile ? (
                            <Download className="w-3.5 h-3.5" />
                          ) : (
                            <ExternalLink className="w-3.5 h-3.5" />
                          )}
                        </button>

                        {!item.isArchived && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditDrawer(item)}
                              title="Edit resource"
                              aria-label="Edit resource"
                              className="grid h-8 w-8 place-items-center rounded-lg border border-[#E5EBE7] bg-white text-[#52635A] hover:border-[#BFD9C8] hover:text-[#172B24] transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>

                            {item.hasFile && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReplaceTarget(item);
                                  setReplaceFile(null);
                                  setReplaceProgress(0);
                                }}
                                title="Replace uploaded file"
                                aria-label="Replace file"
                                className="grid h-8 w-8 place-items-center rounded-lg border border-[#E5EBE7] bg-white text-[#52635A] hover:border-[#BFD9C8] hover:text-[#172B24] transition-colors"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleTogglePublish(item)}
                              title={item.isPublished ? 'Unpublish (Move to Draft)' : 'Publish to Students'}
                              aria-label={item.isPublished ? 'Unpublish' : 'Publish'}
                              className={`grid h-8 w-8 place-items-center rounded-lg border transition-colors ${
                                item.isPublished
                                  ? 'border-[#C6E2D1] bg-[#E2F2E8]/60 text-[#276B45] hover:bg-[#E2F2E8]'
                                  : 'border-[#E5EBE7] bg-white text-[#52635A] hover:border-[#BFD9C8] hover:text-[#276B45]'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => handleArchiveToggle(item)}
                          title={item.isArchived ? 'Restore as Draft' : 'Archive safely'}
                          aria-label={item.isArchived ? 'Restore resource' : 'Archive resource'}
                          className="grid h-8 w-8 place-items-center rounded-lg border border-[#E5EBE7] bg-white text-[#52635A] hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 transition-colors"
                        >
                          {item.isArchived ? (
                            <RotateCcw className="w-3.5 h-3.5" />
                          ) : (
                            <Archive className="w-3.5 h-3.5" />
                          )}
                        </button>

                        {item.canHardDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            title="Permanently delete unused draft"
                            aria-label="Delete unused draft"
                            className="grid h-8 w-8 place-items-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Add / Edit Resource Slide-Over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs">
          <div className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col border-l border-[#E5EBE7]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5EBE7] bg-[#F7FAF8]">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#2F8052]">
                  {editingResource ? 'Edit Resource' : 'New Resource'}
                </span>
                <h2 className="font-['Manrope'] text-lg font-extrabold text-[#172B24]">
                  {editingResource ? 'Update Resource Details' : 'Add Resource'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-lg border border-[#E5EBE7] bg-white text-[#64756B] hover:text-[#172B24]"
                aria-label="Close drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveResource} className="flex-1 overflow-y-auto p-6 space-y-6">
              {!editingResource && (
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAddMode('upload');
                      setFormState((p) => ({
                        ...p,
                        resource_type: p.resource_type === 'link' ? 'document' : p.resource_type,
                      }));
                    }}
                    className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-bold transition-colors ${
                      addMode === 'upload'
                        ? 'bg-[#2F8052] text-white shadow-xs'
                        : 'text-[#52635A] hover:text-[#172B24]'
                    }`}
                  >
                    <UploadCloud className="w-4 h-4" /> Upload File
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddMode('link');
                      setFormState((p) => ({ ...p, resource_type: 'link' }));
                    }}
                    className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-bold transition-colors ${
                      addMode === 'link'
                        ? 'bg-[#2F8052] text-white shadow-xs'
                        : 'text-[#52635A] hover:text-[#172B24]'
                    }`}
                  >
                    <Link2 className="w-4 h-4" /> External Link
                  </button>
                </div>
              )}

              {/* Section 1: Details */}
              <div className="space-y-4">
                <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[#64756B]">
                  1. Resource Details
                </h3>

                <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                  Title *
                  <input
                    type="text"
                    required
                    value={formState.title}
                    onChange={(e) => setFormState((p) => ({ ...p, title: e.target.value }))}
                    placeholder="e.g. Git Reference Manual"
                    className="h-10 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 text-xs font-medium text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                  />
                </label>

                <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                  Description
                  <textarea
                    rows={3}
                    value={formState.description}
                    onChange={(e) => setFormState((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Short summary explaining what learners should take from this resource..."
                    className="rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 py-2 text-xs font-medium text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  {(!editingResource || editingResource.source === 'curriculum') && (
                    <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                      Category
                      <select
                        value={formState.resource_type}
                        onChange={(e) => setFormState((p) => ({ ...p, resource_type: e.target.value }))}
                        className="h-10 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                      >
                        <option value="document">Document / Guide</option>
                        <option value="slide">Slide Deck</option>
                        <option value="code">Code / Config / Data</option>
                        <option value="link">External Link</option>
                        <option value="video">Video Reference</option>
                      </select>
                    </label>
                  )}

                  <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                    Visibility Status
                    <select
                      value={formState.is_published ? 'published' : 'draft'}
                      onChange={(e) =>
                        setFormState((p) => ({ ...p, is_published: e.target.value === 'published' }))
                      }
                      className="h-10 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                    >
                      <option value="published">Published (Visible to Students)</option>
                      <option value="draft">Draft (Admin Only)</option>
                    </select>
                  </label>
                </div>

                <label className="flex items-center gap-2.5 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 py-2.5 text-xs font-semibold text-[#172B24] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.is_mandatory}
                    onChange={(e) => setFormState((p) => ({ ...p, is_mandatory: e.target.checked }))}
                    className="rounded border-[#C6E2D1] text-[#2F8052] focus:ring-[#2F8052]"
                  />
                  <span>Mark as mandatory learning material</span>
                </label>
              </div>

              {/* Section 2: Upload File OR External Link */}
              {!editingResource && addMode === 'upload' && (
                <div className="space-y-3 pt-2 border-t border-[#EDF1EE]">
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[#64756B]">
                    2. Upload File
                  </h3>

                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleFilePick(file, false);
                    }}
                    className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                      isDragging
                        ? 'border-[#2F8052] bg-[#E2F2E8]/60'
                        : 'border-[#D7E2DB] bg-[#F7FAF8]'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={uploadConfig.allowed_extensions.join(',')}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleFilePick(file, false);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />

                    {selectedFile ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-center gap-2 text-xs font-bold text-[#172B24]">
                          <FileIcon className="w-4 h-4 text-[#2F8052]" />
                          <span className="truncate max-w-xs">{selectedFile.name}</span>
                          <span className="text-[11px] font-normal text-[#64756B]">
                            ({formatBytes(selectedFile.size)})
                          </span>
                        </div>
                        <div className="flex items-center justify-center gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => fileInputRef.current?.click()}
                          >
                            Replace File
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setSelectedFile(null)}
                          >
                            Remove
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-[#E2F2E8] text-[#2F8052]">
                          <UploadCloud className="w-5 h-5" />
                        </div>
                        <p className="text-xs font-bold text-[#172B24]">
                          Drag and drop your file here, or{' '}
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="text-[#2F8052] underline"
                          >
                            browse files
                          </button>
                        </p>
                        <p className="text-[11px] text-[#64756B]">
                          Maximum file size: <strong>{uploadConfig.max_file_size_mb} MB</strong>
                        </p>
                        <p className="text-[10px] text-[#7A8B82] leading-4">
                          Accepted: {uploadConfig.allowed_extensions.join(', ')}
                        </p>
                      </div>
                    )}
                  </div>

                  {submitting && uploadProgress > 0 && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-bold text-[#276B45]">
                        <span>Uploading...</span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#E2F2E8] overflow-hidden">
                        <div
                          className="h-full bg-[#2F8052] transition-all"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {((!editingResource && addMode === 'link') || (editingResource && !editingResource.hasFile)) && (
                <div className="space-y-3 pt-2 border-t border-[#EDF1EE]">
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[#64756B]">
                    2. External Resource Link
                  </h3>
                  <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                    URL (HTTP / HTTPS only) *
                    <input
                      type="url"
                      required
                      value={formState.external_url}
                      onChange={(e) => setFormState((p) => ({ ...p, external_url: e.target.value }))}
                      placeholder="https://docs.aws.amazon.com/..."
                      className="h-10 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 text-xs font-medium text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                    />
                  </label>
                </div>
              )}

              {/* Section 3: Domain & Optional Associations */}
              <div className="space-y-4 pt-2 border-t border-[#EDF1EE]">
                <div>
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[#64756B]">
                    3. Domain &amp; Optional Learning Association
                  </h3>
                  <p className="mt-0.5 text-[11px] text-[#7A8B82]">
                    Leave phase, week, and session empty to keep this as a standalone domain resource.
                  </p>
                </div>

                {(!editingResource || editingResource.source === 'curriculum') && (
                  <>
                    <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                      Domain *
                      <select
                        required
                        value={formState.domain_id}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            domain_id: e.target.value,
                            phase_number: '',
                            week_number: '',
                            session_id: '',
                          }))
                        }
                        className="h-10 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                      >
                        <option value="">Select domain...</option>
                        {authorizedDomains.map((d) => (
                          <option key={d.id} value={String(d.id)}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                        Phase (Optional)
                        <select
                          value={formState.phase_number}
                          onChange={(e) =>
                            setFormState((p) => ({
                              ...p,
                              phase_number: e.target.value,
                              week_number: '',
                            }))
                          }
                          className="h-10 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                        >
                          <option value="">None (Standalone)</option>
                          {domainPhases.map((ph) => (
                            <option key={ph.id} value={String(ph.phase_number)}>
                              Phase {ph.phase_number}: {ph.title}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                        Week (Optional)
                        <select
                          value={formState.week_number}
                          disabled={!formState.phase_number}
                          onChange={(e) => setFormState((p) => ({ ...p, week_number: e.target.value }))}
                          className="h-10 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white disabled:opacity-50"
                        >
                          <option value="">None</option>
                          {domainWeeks.map((wk) => (
                            <option key={wk.id} value={String(wk.week_number)}>
                              Week {wk.week_number}: {wk.title}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </>
                )}

                <label className="grid gap-1.5 text-xs font-bold text-[#172B24]">
                  Session (Optional)
                  <select
                    value={formState.session_id}
                    onChange={(e) => setFormState((p) => ({ ...p, session_id: e.target.value }))}
                    disabled={editingResource?.source === 'session' && editingResource?.taskReferences?.length > 0}
                    className="h-10 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 text-xs font-semibold text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white disabled:opacity-60"
                  >
                    {(!editingResource || editingResource.source === 'curriculum') && (
                      <option value="">None (Not tied to a session)</option>
                    )}
                    {domainSessions.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        Session {s.session_number}: {s.title}
                      </option>
                    ))}
                  </select>
                  {editingResource?.source === 'session' && editingResource?.taskReferences?.length > 0 && (
                    <span className="text-[11px] font-medium text-amber-800">
                      Session assignment is locked while active tasks reference this resource.
                    </span>
                  )}
                </label>
              </div>

              <div className="pt-4 border-t border-[#E5EBE7] flex items-center justify-end gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setDrawerOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" isLoading={submitting}>
                  {editingResource ? 'Save Changes' : addMode === 'upload' ? 'Upload & Save' : 'Create Link Resource'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Replace File Modal */}
      <Modal
        isOpen={Boolean(replaceTarget)}
        onClose={() => !replacing && setReplaceTarget(null)}
        title="Replace Resource File"
        maxWidth="max-w-md"
      >
        {replaceTarget && (
          <form onSubmit={handleReplaceFileSubmit} className="space-y-4">
            <p className="text-xs text-[#64756B]">
              Replacing the file for <strong className="text-[#172B24]">{replaceTarget.title}</strong> preserves its resource ID and all learning associations.
            </p>

            {replaceTarget.taskReferences.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 flex items-start gap-2 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <strong>Active Task Dependency Detected:</strong> Linked to{' '}
                  {replaceTarget.taskReferences.map((t) => `"${t.title}"`).join(', ')}. The previous file version will be preserved on disk for historical integrity.
                </div>
              </div>
            )}

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setReplaceDragging(true);
              }}
              onDragLeave={() => setReplaceDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setReplaceDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleFilePick(f, true);
              }}
              className={`rounded-xl border-2 border-dashed p-5 text-center ${
                replaceDragging ? 'border-[#2F8052] bg-[#E2F2E8]/60' : 'border-[#D7E2DB] bg-[#F7FAF8]'
              }`}
            >
              <input
                ref={replaceInputRef}
                type="file"
                accept={uploadConfig.allowed_extensions.join(',')}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFilePick(f, true);
                  e.target.value = '';
                }}
                className="hidden"
              />
              {replaceFile ? (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#172B24] truncate">
                    {replaceFile.name} ({formatBytes(replaceFile.size)})
                  </p>
                  <Button type="button" variant="secondary" size="sm" onClick={() => replaceInputRef.current?.click()}>
                    Choose Another
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <UploadCloud className="w-6 h-6 text-[#2F8052] mx-auto" />
                  <p className="text-xs font-semibold text-[#172B24]">
                    Drop replacement file or{' '}
                    <button
                      type="button"
                      onClick={() => replaceInputRef.current?.click()}
                      className="text-[#2F8052] underline font-bold"
                    >
                      browse
                    </button>
                  </p>
                  <p className="text-[11px] text-[#64756B]">Max {uploadConfig.max_file_size_mb} MB</p>
                </div>
              )}
            </div>

            {replacing && replaceProgress > 0 && (
              <div className="h-2 w-full rounded-full bg-[#E2F2E8] overflow-hidden">
                <div className="h-full bg-[#2F8052]" style={{ width: `${replaceProgress}%` }} />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => setReplaceTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" isLoading={replacing} disabled={!replaceFile}>
                Replace File
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Permanent Delete Confirmation Modal (unused drafts only) */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Permanently Delete Unused Draft"
        maxWidth="max-w-sm"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-xs text-[#64756B] leading-5">
              Are you sure you want to permanently remove the unpublished draft{' '}
              <strong className="text-[#172B24]">{deleteTarget.title}</strong>? This resource has no active task references and cannot be recovered after deletion.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                icon={Trash2}
                isLoading={deleting}
                onClick={handlePermanentDelete}
              >
                Delete Permanently
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* In-App Resource Preview Modal */}
      {previewResource && (
        <ResourcePreviewModal
          resource={previewResource}
          onClose={() => setPreviewResource(null)}
          onDownload={handleDownload}
        />
      )}
    </div>
  );
};

export default ResourcesPage;
