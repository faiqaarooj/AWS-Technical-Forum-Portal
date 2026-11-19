import React, { useState, useEffect, useMemo, useRef } from 'react';
import { badgesAPI, studentsAPI, resolveBadgeArtworkUrl } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import Input, { Textarea, Select } from '../../components/common/Input';
import { Modal, LoadingSpinner } from '../../components/common/StatCard';
import {
  AdminPageHeading,
  AdminMetricCard,
  AdminStatusPill,
  AdminSectionCard,
  AdminEmptyState,
} from '../../components/admin/AdminUI';
import {
  Award,
  Plus,
  Search,
  Upload,
  Image as ImageIcon,
  Eye,
  Edit3,
  Archive,
  CheckCircle2,
  Clock,
  FileText,
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  RotateCcw,
  RefreshCw,
  Trash2,
  X,
  History,
  Send,
  Lock,
  Sparkles,
  Layers,
  Target,
  ShieldCheck,
} from 'lucide-react';
import toast from 'react-hot-toast';

const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const ALLOWED_IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp'];
const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const DIFFICULTY_OPTIONS = [
  { value: 'Beginner', label: 'Beginner' },
  { value: 'Intermediate', label: 'Intermediate' },
  { value: 'Advanced', label: 'Advanced' },
];

const formatDate = (iso) => {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const formatFileSize = (bytes) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const validateImageFile = (file) => {
  if (!file) return 'Please select an image file.';
  const lowerName = (file.name || '').toLowerCase();
  const hasValidExt = ALLOWED_IMAGE_EXTS.some((ext) => lowerName.endsWith(ext));
  const hasValidMime = !file.type || ALLOWED_IMAGE_TYPES.includes(file.type.toLowerCase());
  if (!hasValidExt || !hasValidMime) {
    return 'Only PNG, JPG/JPEG, and WebP images are supported.';
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return 'Image exceeds the 10 MB maximum file size limit.';
  }
  return null;
};

/**
 * Reusable artwork frame that always renders the actual uploaded badge artwork cleanly
 * without distortion or icon replacement.
 */
const BadgeArtworkFrame = ({ src, alt, size = 'md', className = '' }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const sizeMap = {
    xs: 'h-10 w-10 rounded-lg p-1',
    sm: 'h-14 w-14 rounded-xl p-1.5',
    md: 'h-24 w-24 rounded-2xl p-2',
    lg: 'h-44 w-44 rounded-2xl p-3',
    xl: 'h-56 w-56 rounded-3xl p-4',
  };

  const resolved = resolveBadgeArtworkUrl(src);

  return (
    <div
      className={`flex items-center justify-center overflow-hidden border border-[#E5EBE7] bg-[#F7FAF8] shrink-0 ${
        sizeMap[size] || sizeMap.md
      } ${className}`}
    >
      {resolved && !failed ? (
        <img
          src={resolved}
          alt={alt || 'Badge artwork'}
          onError={() => setFailed(true)}
          className="h-full w-full object-contain"
        />
      ) : (
        <div className="flex flex-col items-center justify-center text-center text-[#94A39B] px-1">
          <ImageIcon className={size === 'xs' || size === 'sm' ? 'h-4 w-4' : 'h-7 w-7 mb-1'} />
          {size !== 'xs' && size !== 'sm' && (
            <span className="text-[10px] font-medium leading-tight">No artwork</span>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Student-facing live preview card matching StudentWorkspaceViews.jsx
 */
const StudentBadgePreviewCard = ({
  artworkSrc,
  title,
  description,
  category,
  skillCompetency,
  criteria,
  difficultyLevel,
  domainName,
  mode = 'earned',
}) => {
  const displayTitle = title?.trim() || 'Untitled Badge';
  const displayDesc =
    description?.trim() || 'Badge description will appear here for students.';

  return (
    <div className="rounded-2xl border border-[#E5EBE7] bg-white p-5 shadow-[0_5px_18px_rgba(32,70,49,0.04)] flex flex-col justify-between gap-4">
      <div className="space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <BadgeArtworkFrame
            src={artworkSrc}
            alt={displayTitle}
            size="md"
            className={mode === 'locked' ? 'opacity-80 grayscale-[20%]' : ''}
          />
          <div className="flex flex-col items-end gap-1.5">
            {mode === 'earned' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E2F2E8] px-2.5 py-0.5 text-[10px] font-bold text-[#276B45]">
                <CheckCircle2 className="h-3 w-3" />
                Earned
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                <Lock className="h-3 w-3" />
                Available
              </span>
            )}
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#2F8052]">
              {category || 'Technical Milestone'}
            </span>
            {difficultyLevel && (
              <span className="rounded-full bg-[#F7FAF8] border border-[#E5EBE7] px-2 py-0.5 text-[10px] font-semibold text-[#64756B]">
                {difficultyLevel}
              </span>
            )}
          </div>
        </div>

        <div>
          <h4 className="font-['Manrope'] text-base font-extrabold text-[#172B24] leading-snug">
            {displayTitle}
          </h4>
          <p className="mt-1 text-xs text-[#64756B] leading-relaxed">{displayDesc}</p>
        </div>

        {(skillCompetency || criteria) && (
          <div className="rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] p-3 space-y-2 text-[11px]">
            {skillCompetency && (
              <div>
                <span className="font-bold text-[#172B24]">Skill / Competency: </span>
                <span className="text-[#64756B]">{skillCompetency}</span>
              </div>
            )}
            {criteria && (
              <div>
                <span className="font-bold text-[#172B24]">Criteria: </span>
                <span className="text-[#64756B]">{criteria}</span>
              </div>
            )}
          </div>
        )}

        {mode === 'earned' && (
          <div className="rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] px-3 py-2 text-[11px] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[#64756B]">Domain</span>
              <span className="font-semibold text-[#172B24]">{domainName || 'All Domains'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#64756B]">Awarded</span>
              <span className="font-semibold text-[#172B24]">
                {new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
            </div>
          </div>
        )}
      </div>

      {mode === 'earned' && (
        <div className="pt-2.5 border-t border-[#E5EBE7] flex justify-end">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#2F8052]">
            Verify Credential <ExternalLink className="w-3.5 h-3.5" />
          </span>
        </div>
      )}
    </div>
  );
};

export const BadgesManagementPage = () => {
  const { currentDomain, domains } = useDomain();
  const { isGlobalAdmin } = useAuth();

  // Workspace view state: 'list' | 'create' | 'detail'
  const [viewMode, setViewMode] = useState('list');
  const [badges, setBadges] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    published: 0,
    draft: 0,
    archived: 0,
    total_awards: 0,
    unique_recipients: 0,
  });
  const [categories, setCategories] = useState([
    'Technical Milestone',
    'Completion',
    'Excellence',
    'Skill Mastery',
    'Community Impact',
    'Capstone',
  ]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Selected badge for Detail View
  const [selectedBadge, setSelectedBadge] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailAwards, setDetailAwards] = useState([]);
  const [statusUpdating, setStatusUpdating] = useState(false);

  // Create form state
  const [createForm, setCreateForm] = useState({
    title: '',
    description: '',
    category: 'Technical Milestone',
    customCategory: '',
    useCustomCategory: false,
    skill_competency: '',
    criteria: '',
    difficulty_level: 'Beginner',
    status: 'draft',
    domain_id: '',
  });
  const [createFile, setCreateFile] = useState(null);
  const [createPreviewUrl, setCreatePreviewUrl] = useState(null);
  const [createDragActive, setCreateDragActive] = useState(false);
  const [createPreviewMode, setCreatePreviewMode] = useState('earned');
  const [creating, setCreating] = useState(false);
  const createFileInputRef = useRef(null);

  // Edit Badge Modal state
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    title: '',
    description: '',
    category: 'Technical Milestone',
    customCategory: '',
    useCustomCategory: false,
    skill_competency: '',
    criteria: '',
    difficulty_level: 'Beginner',
    domain_id: '',
  });
  const [editSaving, setEditSaving] = useState(false);

  // Replace Artwork Modal state
  const [isReplaceArtworkOpen, setIsReplaceArtworkOpen] = useState(false);
  const [replaceFile, setReplaceFile] = useState(null);
  const [replacePreviewUrl, setReplacePreviewUrl] = useState(null);
  const [replaceDragActive, setReplaceDragActive] = useState(false);
  const [replacingArtwork, setReplacingArtwork] = useState(false);
  const replaceFileInputRef = useRef(null);

  // Student Preview Modal state (from Detail View)
  const [isStudentPreviewOpen, setIsStudentPreviewOpen] = useState(false);
  const [studentPreviewTab, setStudentPreviewTab] = useState('earned');

  // Archive & Delete Confirmation Modals
  const [isArchiveConfirmOpen, setIsArchiveConfirmOpen] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [deletingBadge, setDeletingBadge] = useState(false);

  // Award Badge Modal state
  const [isAwardModalOpen, setIsAwardModalOpen] = useState(false);
  const [awardDomainId, setAwardDomainId] = useState('');
  const [awardBadgeId, setAwardBadgeId] = useState('');
  const [awardStudentId, setAwardStudentId] = useState('');
  const [awardCanvaUrl, setAwardCanvaUrl] = useState('');
  const [awardStudents, setAwardStudents] = useState([]);
  const [awardStudentsLoading, setAwardStudentsLoading] = useState(false);
  const [awarding, setAwarding] = useState(false);

  // Award History Modal state
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [awardHistory, setAwardHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Revoke Award Modal
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);

  // Cleanup object URLs on unmount / replacement
  useEffect(() => {
    return () => {
      if (createPreviewUrl) URL.revokeObjectURL(createPreviewUrl);
    };
  }, [createPreviewUrl]);

  useEffect(() => {
    return () => {
      if (replacePreviewUrl) URL.revokeObjectURL(replacePreviewUrl);
    };
  }, [replacePreviewUrl]);

  const fetchBadges = async () => {
    setLoading(true);
    try {
      const res = await badgesAPI.list({
        domain_id: currentDomain?.id || undefined,
        status: statusFilter || undefined,
        category: categoryFilter || undefined,
        search: search.trim() || undefined,
      });
      setBadges(res.data?.items || []);
      if (res.data?.stats) setStats(res.data.stats);
      if (res.data?.categories?.length) setCategories(res.data.categories);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load badges');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBadges();
  }, [currentDomain?.id, statusFilter, categoryFilter]);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchBadges();
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const openDetailView = async (badge) => {
    setSelectedBadge(badge);
    setViewMode('detail');
    setDetailLoading(true);
    try {
      const [detailRes, awardsRes] = await Promise.all([
        badgesAPI.get(badge.id),
        badgesAPI.getAwards({ badge_id: badge.id }),
      ]);
      setSelectedBadge(detailRes.data);
      setDetailAwards(awardsRes.data?.items || []);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load badge details');
    } finally {
      setDetailLoading(false);
    }
  };

  const openCreateView = () => {
    const defaultDomId = currentDomain?.id
      ? String(currentDomain.id)
      : !isGlobalAdmin && domains.length > 0
      ? String(domains[0].id)
      : '';
    setCreateForm({
      title: '',
      description: '',
      category: 'Technical Milestone',
      customCategory: '',
      useCustomCategory: false,
      skill_competency: '',
      criteria: '',
      difficulty_level: 'Beginner',
      status: 'draft',
      domain_id: defaultDomId,
    });
    if (createPreviewUrl) URL.revokeObjectURL(createPreviewUrl);
    setCreateFile(null);
    setCreatePreviewUrl(null);
    setCreatePreviewMode('earned');
    setViewMode('create');
  };

  const handleSelectCreateFile = (file) => {
    if (!file) return;
    const error = validateImageFile(file);
    if (error) {
      toast.error(error);
      return;
    }
    if (createPreviewUrl) URL.revokeObjectURL(createPreviewUrl);
    setCreateFile(file);
    setCreatePreviewUrl(URL.createObjectURL(file));
  };

  const handleClearCreateFile = () => {
    if (createPreviewUrl) URL.revokeObjectURL(createPreviewUrl);
    setCreateFile(null);
    setCreatePreviewUrl(null);
    if (createFileInputRef.current) createFileInputRef.current.value = '';
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!createForm.title.trim()) {
      toast.error('Badge name is required.');
      return;
    }
    if (!createForm.description.trim()) {
      toast.error('Badge description is required.');
      return;
    }
    if (!createFile) {
      toast.error('Please upload your badge artwork image (PNG, JPG/JPEG, or WebP).');
      return;
    }
    if (!isGlobalAdmin && !createForm.domain_id) {
      toast.error('Please select an authorized domain for this badge.');
      return;
    }

    const finalCategory = createForm.useCustomCategory
      ? createForm.customCategory.trim() || 'Technical Milestone'
      : createForm.category;

    const fd = new FormData();
    fd.append('title', createForm.title.trim());
    fd.append('description', createForm.description.trim());
    fd.append('category', finalCategory);
    fd.append('skill_competency', createForm.skill_competency.trim());
    fd.append('criteria', createForm.criteria.trim());
    fd.append('difficulty_level', createForm.difficulty_level);
    fd.append('status', createForm.status);
    if (createForm.domain_id) {
      fd.append('domain_id', createForm.domain_id);
    }
    fd.append('artwork', createFile);

    setCreating(true);
    try {
      const res = await badgesAPI.create(fd);
      toast.success(
        createForm.status === 'published'
          ? `Badge "${res.data.title}" created and published!`
          : `Badge "${res.data.title}" saved as Draft.`
      );
      await fetchBadges();
      openDetailView(res.data);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to create badge');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = () => {
    if (!selectedBadge) return;
    const isKnownCat = categories.includes(selectedBadge.category);
    setEditForm({
      title: selectedBadge.title || '',
      description: selectedBadge.description || '',
      category: isKnownCat ? selectedBadge.category : 'Technical Milestone',
      customCategory: isKnownCat ? '' : selectedBadge.category || '',
      useCustomCategory: !isKnownCat && Boolean(selectedBadge.category),
      skill_competency: selectedBadge.skill_competency || '',
      criteria: selectedBadge.criteria || '',
      difficulty_level: selectedBadge.difficulty_level || 'Beginner',
      domain_id: selectedBadge.domain_id ? String(selectedBadge.domain_id) : '',
    });
    setIsEditOpen(true);
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!selectedBadge) return;
    if (!editForm.title.trim() || !editForm.description.trim()) {
      toast.error('Badge name and description are required.');
      return;
    }

    const finalCategory = editForm.useCustomCategory
      ? editForm.customCategory.trim() || 'Technical Milestone'
      : editForm.category;

    const payload = {
      title: editForm.title.trim(),
      description: editForm.description.trim(),
      category: finalCategory,
      skill_competency: editForm.skill_competency.trim(),
      criteria: editForm.criteria.trim(),
      difficulty_level: editForm.difficulty_level,
    };

    if (isGlobalAdmin) {
      if (editForm.domain_id) {
        payload.domain_id = Number(editForm.domain_id);
        payload.clear_domain = false;
      } else {
        payload.clear_domain = true;
      }
    } else if (editForm.domain_id) {
      payload.domain_id = Number(editForm.domain_id);
    }

    setEditSaving(true);
    try {
      const res = await badgesAPI.update(selectedBadge.id, payload);
      setSelectedBadge({ ...res.data, can_manage: selectedBadge.can_manage });
      setIsEditOpen(false);
      toast.success('Badge details updated (existing awards preserved).');
      fetchBadges();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update badge');
    } finally {
      setEditSaving(false);
    }
  };

  const openReplaceArtworkModal = () => {
    if (replacePreviewUrl) URL.revokeObjectURL(replacePreviewUrl);
    setReplaceFile(null);
    setReplacePreviewUrl(null);
    setIsReplaceArtworkOpen(true);
  };

  const handleSelectReplaceFile = (file) => {
    if (!file) return;
    const error = validateImageFile(file);
    if (error) {
      toast.error(error);
      return;
    }
    if (replacePreviewUrl) URL.revokeObjectURL(replacePreviewUrl);
    setReplaceFile(file);
    setReplacePreviewUrl(URL.createObjectURL(file));
  };

  const handleReplaceArtworkSubmit = async (e) => {
    e.preventDefault();
    if (!selectedBadge || !replaceFile) {
      toast.error('Please select a new badge image to upload.');
      return;
    }
    const fd = new FormData();
    fd.append('artwork', replaceFile);

    setReplacingArtwork(true);
    try {
      const res = await badgesAPI.uploadArtwork(selectedBadge.id, fd);
      setSelectedBadge({ ...res.data, can_manage: selectedBadge.can_manage });
      setIsReplaceArtworkOpen(false);
      toast.success('Badge artwork updated without altering badge identity or awards.');
      fetchBadges();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update badge artwork');
    } finally {
      setReplacingArtwork(false);
    }
  };

  const handleChangeStatus = async (newStatus) => {
    if (!selectedBadge) return;
    setStatusUpdating(true);
    try {
      const res = await badgesAPI.updateStatus(selectedBadge.id, newStatus);
      setSelectedBadge({ ...res.data, can_manage: selectedBadge.can_manage });
      setIsArchiveConfirmOpen(false);
      const label =
        newStatus === 'published'
          ? 'Badge published to Student Portal'
          : newStatus === 'draft'
          ? 'Badge moved back to Draft'
          : 'Badge archived (historical student awards preserved)';
      toast.success(label);
      fetchBadges();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update badge status');
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleDeleteBadge = async () => {
    if (!selectedBadge) return;
    setDeletingBadge(true);
    try {
      await badgesAPI.delete(selectedBadge.id);
      toast.success(`Badge "${selectedBadge.title}" deleted permanently.`);
      setIsDeleteConfirmOpen(false);
      setSelectedBadge(null);
      setViewMode('list');
      fetchBadges();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Cannot delete badge with existing student awards. Archive it instead.');
    } finally {
      setDeletingBadge(false);
    }
  };

  // Award Badge Modal helpers
  const publishedBadges = useMemo(
    () => badges.filter((b) => (b.status || 'published') === 'published'),
    [badges]
  );

  const loadDomainStudentsForAward = async (domId) => {
    if (!domId) {
      setAwardStudents([]);
      return;
    }
    setAwardStudentsLoading(true);
    try {
      const res = await studentsAPI.list({ domain_id: Number(domId), page: 1, page_size: 100 });
      const rows = Array.isArray(res.data) ? res.data : res.data?.items || [];
      setAwardStudents(rows);
    } catch {
      setAwardStudents([]);
    } finally {
      setAwardStudentsLoading(false);
    }
  };

  const openAwardModal = (preselectedBadge = null) => {
    const targetDomainId =
      preselectedBadge?.domain_id
        ? String(preselectedBadge.domain_id)
        : currentDomain?.id
        ? String(currentDomain.id)
        : domains[0]?.id
        ? String(domains[0].id)
        : '';

    const eligiblePub = publishedBadges.filter(
      (b) => !targetDomainId || !b.domain_id || String(b.domain_id) === targetDomainId
    );
    const chosenBadgeId = preselectedBadge?.id
      ? String(preselectedBadge.id)
      : eligiblePub[0]?.id
      ? String(eligiblePub[0].id)
      : '';

    setAwardDomainId(targetDomainId);
    setAwardBadgeId(chosenBadgeId);
    setAwardStudentId('');
    setAwardCanvaUrl('');
    setIsAwardModalOpen(true);
    if (targetDomainId) {
      loadDomainStudentsForAward(targetDomainId);
    }
  };

  const handleAwardSubmit = async (e) => {
    e.preventDefault();
    if (!awardDomainId || !awardBadgeId || !awardStudentId) {
      toast.error('Please select a domain, a published badge, and a student.');
      return;
    }
    setAwarding(true);
    try {
      await badgesAPI.awardBadge({
        badge_id: Number(awardBadgeId),
        user_id: Number(awardStudentId),
        domain_id: Number(awardDomainId),
        canva_export_url: awardCanvaUrl.trim() || undefined,
      });
      toast.success('Badge awarded to student!');
      setIsAwardModalOpen(false);
      fetchBadges();
      if (viewMode === 'detail' && selectedBadge) {
        openDetailView(selectedBadge);
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to award badge');
    } finally {
      setAwarding(false);
    }
  };

  const openAwardHistoryModal = async () => {
    setIsHistoryOpen(true);
    setHistoryLoading(true);
    try {
      const res = await badgesAPI.getAwards({
        domain_id: currentDomain?.id || undefined,
      });
      setAwardHistory(res.data?.items || []);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to load award history');
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleRevokeSubmit = async (e) => {
    e.preventDefault();
    if (!revokeTarget) return;
    if (!revokeReason.trim()) {
      toast.error('Please provide a reason for revoking this badge.');
      return;
    }
    setRevoking(true);
    try {
      await badgesAPI.revokeBadge(revokeTarget.id, {
        revocation_reason: revokeReason.trim(),
      });
      toast.success('Badge award revoked and recorded in audit log.');
      setRevokeTarget(null);
      setRevokeReason('');
      fetchBadges();
      if (isHistoryOpen) openAwardHistoryModal();
      if (viewMode === 'detail' && selectedBadge) openDetailView(selectedBadge);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to revoke badge award');
    } finally {
      setRevoking(false);
    }
  };

  const domainSelectOptions = useMemo(() => {
    const opts = [];
    if (isGlobalAdmin) {
      opts.push({ value: '', label: 'All Domains (Global)' });
    }
    domains.forEach((d) => {
      opts.push({ value: String(d.id), label: d.name });
    });
    return opts;
  }, [domains, isGlobalAdmin]);

  const createDomainName = useMemo(() => {
    if (!createForm.domain_id) return 'All Domains (Global)';
    return domains.find((d) => String(d.id) === String(createForm.domain_id))?.name || 'Selected Domain';
  }, [createForm.domain_id, domains]);

  const activeCategoryValue = createForm.useCustomCategory
    ? createForm.customCategory.trim() || 'Custom Category'
    : createForm.category;

  const canManageSelected =
    selectedBadge &&
    (isGlobalAdmin ||
      (selectedBadge.can_manage !== false && selectedBadge.domain_id !== null));

  // ============================================================================
  // RENDER: CREATE BADGE WORKSPACE
  // ============================================================================
  if (viewMode === 'create') {
    return (
      <div className="flex-1 flex flex-col min-h-screen">
        <TopBar title="Badge Management" />

        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#64756B] hover:text-[#172B24] mb-2 transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Badge Management
              </button>
              <h1 className="font-['Manrope'] text-2xl md:text-[28px] font-extrabold tracking-[-0.03em] text-[#172B24]">
                Create Badge
              </h1>
              <p className="mt-1 text-xs text-[#64756B]">
                Upload your badge artwork, define earning criteria, and preview how students will see it before saving.
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Structured Creation Form */}
            <div className="lg:col-span-7 space-y-5">
              {/* Section A: Badge Artwork Upload */}
              <AdminSectionCard
                title="Badge Artwork"
                subtitle="Upload your badge design image (PNG, JPG/JPEG, or WebP, max 10 MB). Your exact artwork will be displayed across the portal."
              >
                <input
                  ref={createFileInputRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => handleSelectCreateFile(e.target.files?.[0])}
                />

                {!createPreviewUrl ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setCreateDragActive(true);
                    }}
                    onDragLeave={() => setCreateDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setCreateDragActive(false);
                      handleSelectCreateFile(e.dataTransfer.files?.[0]);
                    }}
                    onClick={() => createFileInputRef.current?.click()}
                    className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
                      createDragActive
                        ? 'border-[#2F8052] bg-[#E2F2E8]/50'
                        : 'border-[#D7E2DB] bg-[#F7FAF8] hover:border-[#2F8052]/60'
                    }`}
                  >
                    <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-[#E2F2E8] text-[#2F8052]">
                      <Upload className="h-5 w-5" />
                    </div>
                    <p className="text-sm font-bold text-[#172B24]">
                      Drag &amp; drop badge artwork here, or click to browse
                    </p>
                    <p className="mt-1 text-xs text-[#64756B]">
                      PNG, JPG / JPEG, or WebP &middot; Up to 10 MB &middot; Original quality preserved
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-[#E5EBE7] bg-[#F7FAF8] p-4 flex flex-col sm:flex-row items-center gap-4">
                    <BadgeArtworkFrame src={createPreviewUrl} alt="Selected badge preview" size="lg" className="bg-white" />
                    <div className="flex-1 min-w-0 text-center sm:text-left">
                      <p className="text-xs font-bold text-[#172B24] truncate">{createFile?.name}</p>
                      <p className="text-[11px] text-[#64756B] mt-0.5">
                        {createFile?.type || 'Image'} &middot; {formatFileSize(createFile?.size)}
                      </p>
                      <div className="mt-3 flex flex-wrap justify-center sm:justify-start gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          icon={RefreshCw}
                          onClick={() => createFileInputRef.current?.click()}
                        >
                          Replace Image
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          icon={X}
                          onClick={handleClearCreateFile}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </AdminSectionCard>

              {/* Section B: Basic Badge Information */}
              <AdminSectionCard
                title="Badge Information"
                subtitle="Core identity, category, domain placement, and difficulty level."
              >
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Input
                      label="Badge Name *"
                      placeholder="e.g., Cloud Architecture Specialist"
                      value={createForm.title}
                      onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
                      required
                    />
                    <Select
                      label="Domain"
                      value={createForm.domain_id}
                      onChange={(e) => setCreateForm({ ...createForm, domain_id: e.target.value })}
                      options={domainSelectOptions}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Select
                        label="Category"
                        value={createForm.useCustomCategory ? '__custom__' : createForm.category}
                        onChange={(e) => {
                          if (e.target.value === '__custom__') {
                            setCreateForm({ ...createForm, useCustomCategory: true });
                          } else {
                            setCreateForm({ ...createForm, useCustomCategory: false, category: e.target.value });
                          }
                        }}
                        options={[
                          ...categories.map((c) => ({ value: c, label: c })),
                          { value: '__custom__', label: '+ Add custom category...' },
                        ]}
                      />
                      {createForm.useCustomCategory && (
                        <div className="mt-2">
                          <Input
                            placeholder="Enter custom category name"
                            value={createForm.customCategory}
                            onChange={(e) =>
                              setCreateForm({ ...createForm, customCategory: e.target.value })
                            }
                            required
                          />
                        </div>
                      )}
                    </div>

                    <Select
                      label="Difficulty Level"
                      value={createForm.difficulty_level}
                      onChange={(e) =>
                        setCreateForm({ ...createForm, difficulty_level: e.target.value })
                      }
                      options={DIFFICULTY_OPTIONS}
                    />
                  </div>

                  <Textarea
                    label="Description *"
                    rows={3}
                    placeholder="Describe what this badge recognizes and why it matters."
                    value={createForm.description}
                    onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                    required
                  />
                </div>
              </AdminSectionCard>

              {/* Section C: Competency, Criteria & Publication Status */}
              <AdminSectionCard
                title="Competency, Criteria & Status"
                subtitle="Define the skill represented and what students must accomplish to earn it."
              >
                <div className="space-y-4">
                  <Input
                    label="Skill / Competency"
                    placeholder="e.g., CI/CD Automation, AWS VPC Networking, React Architecture"
                    value={createForm.skill_competency}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, skill_competency: e.target.value })
                    }
                  />

                  <Textarea
                    label="Badge Criteria"
                    rows={3}
                    placeholder="Describe exactly what a student must accomplish to earn this badge."
                    value={createForm.criteria}
                    onChange={(e) => setCreateForm({ ...createForm, criteria: e.target.value })}
                  />

                  <Select
                    label="Badge Status"
                    value={createForm.status}
                    onChange={(e) => setCreateForm({ ...createForm, status: e.target.value })}
                    options={[
                      { value: 'draft', label: 'Draft — Visible to administrators only' },
                      { value: 'published', label: 'Published — Visible to students & eligible for awarding' },
                    ]}
                  />
                </div>
              </AdminSectionCard>

              <div className="flex items-center justify-end gap-3 pt-1">
                <Button type="button" variant="secondary" onClick={() => setViewMode('list')}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" isLoading={creating} icon={CheckCircle2}>
                  {createForm.status === 'published' ? 'Create & Publish Badge' : 'Save Badge as Draft'}
                </Button>
              </div>
            </div>

            {/* Right Column: Sticky Live Student-Facing Preview */}
            <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
              <AdminSectionCard
                eyebrow="Live Student Preview"
                title="Student Portal Appearance"
                subtitle="Updates in real time as you select artwork and edit details."
              >
                <div className="mb-4 inline-flex rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] p-1">
                  <button
                    type="button"
                    onClick={() => setCreatePreviewMode('earned')}
                    className={`rounded-md px-3 py-1.5 text-[11px] font-bold transition-colors ${
                      createPreviewMode === 'earned'
                        ? 'bg-[#2F8052] text-white'
                        : 'text-[#64756B] hover:text-[#172B24]'
                    }`}
                  >
                    Earned Card
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreatePreviewMode('locked')}
                    className={`rounded-md px-3 py-1.5 text-[11px] font-bold transition-colors ${
                      createPreviewMode === 'locked'
                        ? 'bg-[#2F8052] text-white'
                        : 'text-[#64756B] hover:text-[#172B24]'
                    }`}
                  >
                    Catalog Card
                  </button>
                </div>

                <StudentBadgePreviewCard
                  artworkSrc={createPreviewUrl}
                  title={createForm.title}
                  description={createForm.description}
                  category={activeCategoryValue}
                  skillCompetency={createForm.skill_competency}
                  criteria={createForm.criteria}
                  difficultyLevel={createForm.difficulty_level}
                  domainName={createDomainName}
                  mode={createPreviewMode}
                />

                <div className="mt-3 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] px-3 py-2.5 text-[11px] text-[#64756B]">
                  {createForm.status === 'published' ? (
                    <span className="text-[#276B45] font-semibold">
                      Will be published immediately and visible in the Student Portal catalog.
                    </span>
                  ) : (
                    <span>
                      Saved as <strong className="text-[#172B24]">Draft</strong> — hidden from students until you publish it.
                    </span>
                  )}
                </div>
              </AdminSectionCard>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // ============================================================================
  // RENDER: DEDICATED BADGE DETAIL VIEW
  // ============================================================================
  if (viewMode === 'detail' && selectedBadge) {
    const bStatus = selectedBadge.status || 'published';

    return (
      <div className="flex-1 flex flex-col min-h-screen">
        <TopBar title="Badge Management" />

        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full space-y-6">
          {/* Top Navigation & Action Bar */}
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <button
                type="button"
                onClick={() => {
                  setViewMode('list');
                  setSelectedBadge(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#64756B] hover:text-[#172B24] mb-2 transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Badge Management
              </button>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-['Manrope'] text-2xl md:text-[28px] font-extrabold tracking-[-0.03em] text-[#172B24]">
                  {selectedBadge.title}
                </h1>
                <AdminStatusPill>{bStatus}</AdminStatusPill>
              </div>
              <p className="mt-1 text-xs text-[#64756B]">
                {selectedBadge.category} &middot; {selectedBadge.difficulty_level || 'Beginner'} &middot;{' '}
                {selectedBadge.domain_name || 'All Domains (Global)'}
              </p>
            </div>

            {/* Management Action Bar */}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={Eye}
                onClick={() => {
                  setStudentPreviewTab('earned');
                  setIsStudentPreviewOpen(true);
                }}
              >
                Preview
              </Button>

              {canManageSelected && (
                <>
                  <Button variant="secondary" size="sm" icon={Edit3} onClick={openEditModal}>
                    Edit Badge
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={Upload}
                    onClick={openReplaceArtworkModal}
                  >
                    Replace Artwork
                  </Button>

                  {bStatus !== 'published' && (
                    <Button
                      variant="primary"
                      size="sm"
                      icon={CheckCircle2}
                      isLoading={statusUpdating}
                      onClick={() => handleChangeStatus('published')}
                    >
                      Publish
                    </Button>
                  )}

                  {bStatus === 'published' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={Clock}
                      isLoading={statusUpdating}
                      onClick={() => handleChangeStatus('draft')}
                    >
                      Unpublish
                    </Button>
                  )}

                  {bStatus !== 'archived' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={Archive}
                      className="text-amber-800 hover:bg-amber-50"
                      onClick={() => setIsArchiveConfirmOpen(true)}
                    >
                      Archive
                    </Button>
                  )}

                  {selectedBadge.can_delete ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={Trash2}
                      className="text-rose-700 hover:bg-rose-50"
                      onClick={() => setIsDeleteConfirmOpen(true)}
                      title="Permanently delete this unused badge (0 awards)"
                    >
                      Delete
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={Trash2}
                      disabled
                      className="text-[#94A39B] cursor-not-allowed"
                      title="Cannot permanently delete a badge with student awards. Archive it instead to preserve issued certificates."
                    >
                      Delete
                    </Button>
                  )}
                </>
              )}

              {bStatus === 'published' && (
                <Button
                  variant="primary"
                  size="sm"
                  icon={Send}
                  onClick={() => openAwardModal(selectedBadge)}
                >
                  Award Badge
                </Button>
              )}
            </div>
          </div>

          {detailLoading ? (
            <div className="py-16 flex justify-center">
              <LoadingSpinner text="Loading badge details..." />
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: Large Artwork Showcase */}
              <div className="lg:col-span-4 space-y-4">
                <AdminSectionCard title="Badge Artwork">
                  <div className="flex flex-col items-center text-center">
                    <BadgeArtworkFrame
                      src={selectedBadge.artwork_url}
                      alt={selectedBadge.title}
                      size="xl"
                      className="bg-[#F7FAF8]"
                    />
                    <div className="mt-4 w-full rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] p-3 text-left text-[11px] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#64756B]">File</span>
                        <span className="font-semibold text-[#172B24] truncate max-w-[180px]">
                          {selectedBadge.image_original_name || 'Not uploaded yet'}
                        </span>
                      </div>
                      {selectedBadge.image_size_bytes && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#64756B]">Size</span>
                          <span className="font-semibold text-[#172B24]">
                            {formatFileSize(selectedBadge.image_size_bytes)}
                          </span>
                        </div>
                      )}
                      {selectedBadge.image_mime_type && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#64756B]">Format</span>
                          <span className="font-semibold text-[#172B24] uppercase">
                            {selectedBadge.image_mime_type.replace('image/', '')}
                          </span>
                        </div>
                      )}
                    </div>
                    {canManageSelected && (
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={Upload}
                        className="mt-3 w-full"
                        onClick={openReplaceArtworkModal}
                      >
                        {selectedBadge.has_artwork ? 'Replace Artwork' : 'Upload Artwork'}
                      </Button>
                    )}
                  </div>
                </AdminSectionCard>
              </div>

              {/* Right: Metadata, Criteria & Historical Award Records */}
              <div className="lg:col-span-8 space-y-5">
                <AdminSectionCard title="Badge Details">
                  <div className="space-y-4">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#64756B]">
                        Description
                      </span>
                      <p className="mt-1 text-sm text-[#172B24] leading-relaxed">
                        {selectedBadge.description || 'No description provided.'}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E5EBE7]">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#64756B]">
                          Category
                        </span>
                        <p className="mt-1 text-xs font-semibold text-[#172B24]">
                          {selectedBadge.category || 'Technical Milestone'}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#64756B]">
                          Difficulty Level
                        </span>
                        <p className="mt-1 text-xs font-semibold text-[#172B24]">
                          {selectedBadge.difficulty_level || 'Beginner'}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#64756B]">
                          Skill / Competency
                        </span>
                        <p className="mt-1 text-xs font-semibold text-[#172B24]">
                          {selectedBadge.skill_competency || 'Not specified'}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#64756B]">
                          Domain Scope
                        </span>
                        <p className="mt-1 text-xs font-semibold text-[#172B24]">
                          {selectedBadge.domain_name || 'All Domains (Global)'}
                        </p>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#E5EBE7]">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#64756B]">
                        Earning Criteria
                      </span>
                      <p className="mt-1 text-xs text-[#172B24] leading-relaxed whitespace-pre-line">
                        {selectedBadge.criteria || 'No earning criteria specified yet.'}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[#E5EBE7] text-xs">
                      <div className="rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] p-3">
                        <span className="text-[10px] text-[#64756B] block">Status</span>
                        <span className="font-bold text-[#172B24] capitalize mt-0.5 block">
                          {bStatus}
                        </span>
                      </div>
                      <div className="rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] p-3">
                        <span className="text-[10px] text-[#64756B] block">Active Awards</span>
                        <span className="font-bold text-[#2F8052] mt-0.5 block">
                          {selectedBadge.award_count || 0}
                        </span>
                      </div>
                      <div className="rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] p-3">
                        <span className="text-[10px] text-[#64756B] block">Created</span>
                        <span className="font-bold text-[#172B24] mt-0.5 block">
                          {formatDate(selectedBadge.created_at)}
                        </span>
                      </div>
                      <div className="rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] p-3">
                        <span className="text-[10px] text-[#64756B] block">Last Updated</span>
                        <span className="font-bold text-[#172B24] mt-0.5 block">
                          {formatDate(selectedBadge.updated_at)}
                        </span>
                      </div>
                    </div>
                  </div>
                </AdminSectionCard>

                {/* Historical Award Records for this Badge */}
                <AdminSectionCard
                  title={`Award Records (${detailAwards.length})`}
                  subtitle="Historical student awards remain permanently preserved even if this badge is edited or archived."
                >
                  {detailAwards.length === 0 ? (
                    <div className="py-6 text-center text-xs text-[#64756B]">
                      No students have been awarded this badge yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-[#E5EBE7] bg-[#F7FAF8] text-[#64756B] uppercase tracking-wider font-semibold">
                            <th className="py-2.5 px-3">Student</th>
                            <th className="py-2.5 px-3">Domain</th>
                            <th className="py-2.5 px-3">Awarded</th>
                            <th className="py-2.5 px-3">Status</th>
                            <th className="py-2.5 px-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5EBE7]">
                          {detailAwards.map((aw) => (
                            <tr key={aw.id} className="hover:bg-[#F7FAF8]">
                              <td className="py-2.5 px-3">
                                <div className="font-semibold text-[#172B24]">{aw.student_name}</div>
                                <div className="text-[10px] text-[#64756B]">{aw.student_email}</div>
                              </td>
                              <td className="py-2.5 px-3 text-[#64756B]">{aw.domain_name}</td>
                              <td className="py-2.5 px-3 text-[#64756B]">{formatDate(aw.awarded_at)}</td>
                              <td className="py-2.5 px-3">
                                <AdminStatusPill tone={aw.is_revoked ? 'danger' : 'success'}>
                                  {aw.is_revoked ? 'Revoked' : 'Active'}
                                </AdminStatusPill>
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <div className="inline-flex items-center gap-2">
                                  <a
                                    href={`/verify/${aw.verification_id}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[11px] font-semibold text-[#2F8052] hover:underline inline-flex items-center gap-1"
                                  >
                                    Verify <ExternalLink className="h-3 w-3" />
                                  </a>
                                  {!aw.is_revoked && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRevokeTarget(aw);
                                        setRevokeReason('');
                                      }}
                                      className="text-[11px] font-semibold text-rose-600 hover:underline"
                                    >
                                      Revoke
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </AdminSectionCard>
              </div>
            </div>
          )}
        </div>

        {/* Edit Badge Modal */}
        <Modal
          isOpen={isEditOpen}
          onClose={() => setIsEditOpen(false)}
          title="Edit Badge Details"
          maxWidth="max-w-lg"
        >
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <Input
              label="Badge Name *"
              value={editForm.title}
              onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Select
                  label="Category"
                  value={editForm.useCustomCategory ? '__custom__' : editForm.category}
                  onChange={(e) => {
                    if (e.target.value === '__custom__') {
                      setEditForm({ ...editForm, useCustomCategory: true });
                    } else {
                      setEditForm({ ...editForm, useCustomCategory: false, category: e.target.value });
                    }
                  }}
                  options={[
                    ...categories.map((c) => ({ value: c, label: c })),
                    { value: '__custom__', label: '+ Add custom category...' },
                  ]}
                />
                {editForm.useCustomCategory && (
                  <div className="mt-2">
                    <Input
                      placeholder="Custom category name"
                      value={editForm.customCategory}
                      onChange={(e) => setEditForm({ ...editForm, customCategory: e.target.value })}
                      required
                    />
                  </div>
                )}
              </div>

              <Select
                label="Difficulty Level"
                value={editForm.difficulty_level}
                onChange={(e) => setEditForm({ ...editForm, difficulty_level: e.target.value })}
                options={DIFFICULTY_OPTIONS}
              />
            </div>

            <Select
              label="Domain"
              value={editForm.domain_id}
              onChange={(e) => setEditForm({ ...editForm, domain_id: e.target.value })}
              options={domainSelectOptions}
            />

            <Textarea
              label="Description *"
              rows={3}
              value={editForm.description}
              onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
              required
            />

            <Input
              label="Skill / Competency"
              value={editForm.skill_competency}
              onChange={(e) => setEditForm({ ...editForm, skill_competency: e.target.value })}
            />

            <Textarea
              label="Badge Criteria"
              rows={3}
              value={editForm.criteria}
              onChange={(e) => setEditForm({ ...editForm, criteria: e.target.value })}
            />

            <p className="text-[11px] text-[#64756B]">
              Editing badge metadata updates this badge in place and never resets existing student awards.
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setIsEditOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={editSaving}>
                Save Changes
              </Button>
            </div>
          </form>
        </Modal>

        {/* Replace Artwork Modal */}
        <Modal
          isOpen={isReplaceArtworkOpen}
          onClose={() => setIsReplaceArtworkOpen(false)}
          title="Replace Badge Artwork"
          maxWidth="max-w-md"
        >
          <form onSubmit={handleReplaceArtworkSubmit} className="space-y-4">
            <input
              ref={replaceFileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => handleSelectReplaceFile(e.target.files?.[0])}
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setReplaceDragActive(true);
              }}
              onDragLeave={() => setReplaceDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setReplaceDragActive(false);
                handleSelectReplaceFile(e.dataTransfer.files?.[0]);
              }}
              onClick={() => replaceFileInputRef.current?.click()}
              className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
                replaceDragActive
                  ? 'border-[#2F8052] bg-[#E2F2E8]/50'
                  : 'border-[#D7E2DB] bg-[#F7FAF8] hover:border-[#2F8052]/60'
              }`}
            >
              {replacePreviewUrl ? (
                <div className="flex flex-col items-center">
                  <BadgeArtworkFrame src={replacePreviewUrl} alt="New artwork preview" size="lg" className="bg-white" />
                  <p className="mt-2.5 text-xs font-bold text-[#172B24]">{replaceFile?.name}</p>
                  <p className="text-[11px] text-[#64756B]">
                    {formatFileSize(replaceFile?.size)} &middot; Click to choose another image
                  </p>
                </div>
              ) : (
                <div>
                  <Upload className="mx-auto h-7 w-7 text-[#2F8052] mb-2" />
                  <p className="text-xs font-bold text-[#172B24]">
                    Drop a new badge image here, or click to select
                  </p>
                  <p className="mt-1 text-[11px] text-[#64756B]">PNG, JPG/JPEG, or WebP &middot; Max 10 MB</p>
                </div>
              )}
            </div>

            <p className="text-[11px] text-[#64756B]">
              Replacing artwork updates the visual across the Admin and Student Portals without changing this badge&apos;s ID or existing award history.
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setIsReplaceArtworkOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={replacingArtwork} disabled={!replaceFile}>
                Save Artwork
              </Button>
            </div>
          </form>
        </Modal>

        {/* Student-Facing Preview Modal */}
        <Modal
          isOpen={isStudentPreviewOpen}
          onClose={() => setIsStudentPreviewOpen(false)}
          title="Student Portal Preview"
          maxWidth="max-w-md"
        >
          <div className="space-y-4">
            <div className="inline-flex rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] p-1">
              <button
                type="button"
                onClick={() => setStudentPreviewTab('earned')}
                className={`rounded-md px-3 py-1.5 text-[11px] font-bold transition-colors ${
                  studentPreviewTab === 'earned' ? 'bg-[#2F8052] text-white' : 'text-[#64756B]'
                }`}
              >
                Earned View
              </button>
              <button
                type="button"
                onClick={() => setStudentPreviewTab('locked')}
                className={`rounded-md px-3 py-1.5 text-[11px] font-bold transition-colors ${
                  studentPreviewTab === 'locked' ? 'bg-[#2F8052] text-white' : 'text-[#64756B]'
                }`}
              >
                Catalog View
              </button>
            </div>

            <StudentBadgePreviewCard
              artworkSrc={selectedBadge.artwork_url}
              title={selectedBadge.title}
              description={selectedBadge.description}
              category={selectedBadge.category}
              skillCompetency={selectedBadge.skill_competency}
              criteria={selectedBadge.criteria}
              difficultyLevel={selectedBadge.difficulty_level}
              domainName={selectedBadge.domain_name}
              mode={studentPreviewTab}
            />
          </div>
        </Modal>

        {/* Archive Confirmation Modal */}
        <Modal
          isOpen={isArchiveConfirmOpen}
          onClose={() => setIsArchiveConfirmOpen(false)}
          title="Archive Badge?"
          maxWidth="max-w-md"
        >
          <div className="space-y-4">
            <p className="text-xs text-[#64756B] leading-relaxed">
              Archiving <strong className="text-[#172B24]">{selectedBadge.title}</strong> removes it from the Student Portal catalog and prevents new awards. All{' '}
              <strong className="text-[#172B24]">{selectedBadge.award_count || 0}</strong> existing student awards and verification links will remain permanently intact.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setIsArchiveConfirmOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                isLoading={statusUpdating}
                onClick={() => handleChangeStatus('archived')}
              >
                Archive Badge
              </Button>
            </div>
          </div>
        </Modal>

        {/* Delete Unused Badge Confirmation Modal (Frosted Glass Backdrop) */}
        {isDeleteConfirmOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-white/30 backdrop-blur-md animate-in fade-in duration-150"
            onClick={() => setIsDeleteConfirmOpen(false)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-white/80 bg-white/90 backdrop-blur-xl p-6 shadow-[0_24px_64px_rgba(15,23,42,0.16)] ring-1 ring-slate-900/5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200/70">
                <h3 className="text-base font-extrabold text-[#172B24]">Delete Badge Permanently?</h3>
                <button
                  type="button"
                  onClick={() => setIsDeleteConfirmOpen(false)}
                  className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200/80 text-[#64756B] hover:text-[#172B24] hover:bg-slate-100/70 transition-colors"
                  aria-label="Close modal"
                >
                  ✕
                </button>
              </div>
              <p className="text-xs text-[#52635A] leading-relaxed">
                This will permanently remove <strong className="text-[#172B24]">{selectedBadge.title}</strong> and its uploaded artwork image. This badge currently has <strong className="text-[#172B24]">0 student awards</strong>, so no certificates or verification links will be affected.
              </p>
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="secondary" onClick={() => setIsDeleteConfirmOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  icon={Trash2}
                  isLoading={deletingBadge}
                  onClick={handleDeleteBadge}
                >
                  Delete Permanently
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Award & Revoke Modals shared below */}
        {renderAwardAndRevokeModals()}
      </div>
    );
  }

  // Shared modals renderer so both list & detail views can open Award / History / Revoke cleanly
  function renderAwardAndRevokeModals() {
    const awardableBadgesForDomain = publishedBadges.filter(
      (b) => !awardDomainId || !b.domain_id || String(b.domain_id) === String(awardDomainId)
    );
    const chosenBadgeObj = awardableBadgesForDomain.find((b) => String(b.id) === String(awardBadgeId));

    return (
      <>
        {/* Award Badge Modal */}
        <Modal
          isOpen={isAwardModalOpen}
          onClose={() => setIsAwardModalOpen(false)}
          title="Award Badge to Student"
          maxWidth="max-w-md"
        >
          <form onSubmit={handleAwardSubmit} className="space-y-4">
            <Select
              label="Domain *"
              value={awardDomainId}
              onChange={(e) => {
                const nextDom = e.target.value;
                setAwardDomainId(nextDom);
                setAwardStudentId('');
                loadDomainStudentsForAward(nextDom);
              }}
              options={[
                { value: '', label: 'Select domain...' },
                ...domains.map((d) => ({ value: String(d.id), label: d.name })),
              ]}
            />

            <Select
              label="Published Badge *"
              value={awardBadgeId}
              onChange={(e) => setAwardBadgeId(e.target.value)}
              options={[
                { value: '', label: awardableBadgesForDomain.length ? 'Select badge...' : 'No published badges available' },
                ...awardableBadgesForDomain.map((b) => ({ value: String(b.id), label: b.title })),
              ]}
            />

            {chosenBadgeObj && (
              <div className="flex items-center gap-3 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] p-3">
                <BadgeArtworkFrame src={chosenBadgeObj.artwork_url} alt={chosenBadgeObj.title} size="sm" className="bg-white" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#172B24] truncate">{chosenBadgeObj.title}</div>
                  <div className="text-[11px] text-[#64756B] truncate">{chosenBadgeObj.category}</div>
                </div>
              </div>
            )}

            <Select
              label="Student *"
              value={awardStudentId}
              onChange={(e) => setAwardStudentId(e.target.value)}
              options={[
                {
                  value: '',
                  label: awardStudentsLoading
                    ? 'Loading enrolled students...'
                    : awardStudents.length
                    ? 'Select enrolled student...'
                    : 'No students found in selected domain',
                },
                ...awardStudents.map((s) => ({
                  value: String(s.user_id || s.id),
                  label: `${s.full_name || s.email} (${s.email})`,
                })),
              ]}
            />

            <Input
              label="Canva Export Link (Optional)"
              type="url"
              placeholder="https://www.canva.com/design/..."
              value={awardCanvaUrl}
              onChange={(e) => setAwardCanvaUrl(e.target.value)}
            />

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setIsAwardModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                icon={Send}
                isLoading={awarding}
                disabled={!awardBadgeId || !awardStudentId || !awardDomainId}
              >
                Award Badge
              </Button>
            </div>
          </form>
        </Modal>

        {/* Award History Modal */}
        <Modal
          isOpen={isHistoryOpen}
          onClose={() => setIsHistoryOpen(false)}
          title="Badge Award History"
          maxWidth="max-w-3xl"
        >
          {historyLoading ? (
            <div className="py-10 flex justify-center">
              <LoadingSpinner text="Loading award records..." />
            </div>
          ) : awardHistory.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#64756B]">
              No badge awards have been recorded for the selected scope yet.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[65vh]">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#E5EBE7] bg-[#F7FAF8] text-[#64756B] uppercase tracking-wider font-semibold">
                    <th className="py-2.5 px-3">Badge</th>
                    <th className="py-2.5 px-3">Student</th>
                    <th className="py-2.5 px-3">Domain</th>
                    <th className="py-2.5 px-3">Awarded</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5EBE7]">
                  {awardHistory.map((aw) => (
                    <tr key={aw.id} className="hover:bg-[#F7FAF8]">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5">
                          <BadgeArtworkFrame src={aw.artwork_url} alt={aw.badge_title} size="xs" />
                          <span className="font-semibold text-[#172B24]">{aw.badge_title}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-[#172B24]">{aw.student_name}</div>
                        <div className="text-[10px] text-[#64756B]">{aw.student_email}</div>
                      </td>
                      <td className="py-2.5 px-3 text-[#64756B]">{aw.domain_name}</td>
                      <td className="py-2.5 px-3 text-[#64756B]">{formatDate(aw.awarded_at)}</td>
                      <td className="py-2.5 px-3">
                        <AdminStatusPill tone={aw.is_revoked ? 'danger' : 'success'}>
                          {aw.is_revoked ? 'Revoked' : 'Active'}
                        </AdminStatusPill>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <a
                            href={`/verify/${aw.verification_id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] font-semibold text-[#2F8052] hover:underline"
                          >
                            Verify
                          </a>
                          {!aw.is_revoked && (
                            <button
                              type="button"
                              onClick={() => {
                                setRevokeTarget(aw);
                                setRevokeReason('');
                              }}
                              className="text-[11px] font-semibold text-rose-600 hover:underline"
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>

        {/* Revoke Award Modal */}
        <Modal
          isOpen={Boolean(revokeTarget)}
          onClose={() => setRevokeTarget(null)}
          title="Revoke Awarded Badge"
          maxWidth="max-w-md"
        >
          <form onSubmit={handleRevokeSubmit} className="space-y-4">
            <p className="text-xs text-[#64756B]">
              Revoking <strong className="text-[#172B24]">{revokeTarget?.badge_title}</strong> from{' '}
              <strong className="text-[#172B24]">{revokeTarget?.student_email}</strong> will mark the credential as revoked in the verification registry and log an audit entry.
            </p>
            <Textarea
              label="Revocation Reason *"
              rows={3}
              placeholder="Provide a clear reason for revoking this credential..."
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              required
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setRevokeTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="danger" isLoading={revoking}>
                Confirm Revoke
              </Button>
            </div>
          </form>
        </Modal>
      </>
    );
  }

  // ============================================================================
  // RENDER: MAIN BADGE MANAGEMENT GALLERY VIEW
  // ============================================================================
  return (
    <div className="flex-1 flex flex-col min-h-screen">
      <TopBar title="Badge Management" />

      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full space-y-6">
        <AdminPageHeading
          title="Badge Management"
          description="Upload your badge artwork, configure earning criteria, publish to the Student Portal, and manage awards."
          actions={
            <>
              <Button variant="secondary" size="sm" icon={History} onClick={openAwardHistoryModal}>
                Award History
              </Button>
              <Button variant="secondary" size="sm" icon={Award} onClick={() => openAwardModal()}>
                Award Badge
              </Button>
              <Button variant="primary" size="sm" icon={Plus} onClick={openCreateView}>
                Create Badge
              </Button>
            </>
          }
        />

        {/* Real Database Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <AdminMetricCard
            label="Total Badges"
            value={stats.total}
            note={currentDomain ? currentDomain.name : 'All accessible domains'}
            icon={Award}
            onClick={() => setStatusFilter('')}
          />
          <AdminMetricCard
            label="Published Badges"
            value={stats.published}
            note="Visible & available to award"
            icon={CheckCircle2}
            accent="forest"
            onClick={() => setStatusFilter(statusFilter === 'published' ? '' : 'published')}
          />
          <AdminMetricCard
            label="Draft Badges"
            value={stats.draft}
            note="Administrators only"
            icon={FileText}
            accent="amber"
            onClick={() => setStatusFilter(statusFilter === 'draft' ? '' : 'draft')}
          />
          <AdminMetricCard
            label="Archived Badges"
            value={stats.archived}
            note="History preserved"
            icon={Archive}
            accent="rose"
            onClick={() => setStatusFilter(statusFilter === 'archived' ? '' : 'archived')}
          />
        </div>

        {/* Search & Filters */}
        <div className="rounded-xl border border-[#E5EBE7] bg-white p-4 shadow-[0_5px_18px_rgba(32,70,49,0.03)] flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#64756B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search badges by name, category, skill, or description..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] pl-9 pr-3 py-2 text-xs text-[#172B24] placeholder-[#8A9A91] focus:border-[#2F8052] focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 py-2 text-xs font-medium text-[#172B24] focus:border-[#2F8052] focus:bg-white focus:outline-none"
          >
            <option value="">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] px-3 py-2 text-xs font-medium text-[#172B24] focus:border-[#2F8052] focus:bg-white focus:outline-none"
          >
            <option value="">All Statuses</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </select>

          {(search || categoryFilter || statusFilter) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch('');
                setCategoryFilter('');
                setStatusFilter('');
              }}
            >
              Clear
            </Button>
          )}
        </div>

        {/* Badge Gallery Grid */}
        {loading ? (
          <div className="py-16 flex justify-center">
            <LoadingSpinner text="Loading badge gallery..." />
          </div>
        ) : badges.length === 0 ? (
          <AdminEmptyState
            icon={Award}
            title={
              search || categoryFilter || statusFilter
                ? 'No badges match your current filters'
                : 'No badges created yet'
            }
            description={
              search || categoryFilter || statusFilter
                ? 'Try adjusting your search query, category, or status filter.'
                : 'Upload your first custom badge design to start issuing verified achievements to students.'
            }
            action={
              !(search || categoryFilter || statusFilter) && (
                <Button variant="primary" size="sm" icon={Plus} onClick={openCreateView}>
                  Create Badge
                </Button>
              )
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {badges.map((badge) => {
              const bStatus = badge.status || 'published';
              return (
                <article
                  key={badge.id}
                  onClick={() => openDetailView(badge)}
                  className="group cursor-pointer rounded-2xl border border-[#E5EBE7] bg-white p-5 shadow-[0_5px_18px_rgba(32,70,49,0.03)] hover:border-[#BFD9C8] hover:shadow-[0_10px_24px_rgba(32,70,49,0.07)] transition-all flex flex-col justify-between gap-4"
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <BadgeArtworkFrame src={badge.artwork_url} alt={badge.title} size="md" />
                      <div className="flex flex-col items-end gap-1.5">
                        <AdminStatusPill>{bStatus}</AdminStatusPill>
                        {badge.difficulty_level && (
                          <span className="text-[10px] font-semibold text-[#64756B]">
                            {badge.difficulty_level}
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <span className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#2F8052]">
                        {badge.category || 'Technical Milestone'}
                      </span>
                      <h3 className="mt-1 font-['Manrope'] text-base font-extrabold text-[#172B24] group-hover:text-[#2F8052] transition-colors line-clamp-1">
                        {badge.title}
                      </h3>
                      <p className="mt-1 text-xs text-[#64756B] leading-relaxed line-clamp-2">
                        {badge.description || 'No description provided.'}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#E5EBE7] flex items-center justify-between text-[11px] text-[#64756B]">
                    <span>
                      {badge.award_count || 0} {badge.award_count === 1 ? 'student' : 'students'} awarded &middot;{' '}
                      {formatDate(badge.created_at)}
                    </span>
                    <ChevronRight className="h-4 w-4 text-[#94A39B] group-hover:text-[#2F8052] group-hover:translate-x-0.5 transition-all" />
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {renderAwardAndRevokeModals()}
    </div>
  );
};

export default BadgesManagementPage;
