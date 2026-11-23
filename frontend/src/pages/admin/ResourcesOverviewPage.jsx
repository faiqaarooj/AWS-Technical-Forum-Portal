import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { sessionsAPI, sessionResourcesAPI, curriculumAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import { LoadingSpinner } from '../../components/common/StatCard';
import {
  AdminPageHeading,
  AdminMetricCard,
  AdminStatusPill,
  AdminSectionCard,
  AdminEmptyState,
} from '../../components/admin/AdminUI';
import {
  BookOpen,
  FileText,
  ExternalLink,
  Download,
  Search,
  Video,
  Sparkles,
  Lock,
} from 'lucide-react';
import toast from 'react-hot-toast';

export const ResourcesOverviewPage = () => {
  const { isDomainAdmin, isGlobalAdmin } = useAuth();
  const { currentDomain, domains, allDomains } = useDomain();
  const navigate = useNavigate();

  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');

  const authorizedDomains = isGlobalAdmin && allDomains.length > 0 ? allDomains : domains;
  const hasNoAssignedDomains = isDomainAdmin && authorizedDomains.length === 0;

  useEffect(() => {
    const loadResources = async () => {
      if (hasNoAssignedDomains) {
        setResources([]);
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const targetDomains = currentDomain ? [currentDomain] : authorizedDomains;
        if (targetDomains.length === 0) {
          setResources([]);
          return;
        }

        const [sessionsRes, curriculumResponses] = await Promise.all([
          sessionsAPI.list(currentDomain ? { domain_id: currentDomain.id } : {}),
          Promise.all(
            targetDomains.map((dom) =>
              curriculumAPI
                .listResources({ domain_id: dom.id })
                .then((r) => ({ domain: dom, items: r.data || [] }))
                .catch(() => ({ domain: dom, items: [] }))
            )
          ),
        ]);

        const combined = [];

        // Flatten session-attached resources
        const sessionsList = sessionsRes.data || [];
        sessionsList.forEach((sess) => {
          (sess.resources || []).forEach((r) => {
            combined.push({
              key: `session-${sess.id}-${r.id || r.title}`,
              source: 'session',
              id: r.id,
              sessionId: sess.id,
              title: r.title || r.original_name || r.filename || 'Session Resource',
              description: r.description || '',
              type: r.type === 'document' || r.stored_path ? 'document' : 'link',
              domainId: sess.domain_id,
              domainName: sess.domain_name || currentDomain?.name || 'Domain',
              contextLabel: `Phase ${sess.phase_number || 1} · Week ${sess.week_number || 1} · ${sess.title}`,
              isPublished: r.is_published !== false && r.status !== 'draft',
              isMandatory: Boolean(r.is_mandatory),
              fileName: r.original_name || r.filename || null,
              externalUrl: r.url || null,
            });
          });
        });

        // Append curriculum-level resources
        curriculumResponses.forEach(({ domain, items }) => {
          items.forEach((r) => {
            combined.push({
              key: `curriculum-${r.id}`,
              source: 'curriculum',
              id: r.id,
              sessionId: r.session_id,
              title: r.title,
              description: r.description || '',
              type: r.has_file ? 'document' : 'link',
              domainId: r.domain_id,
              domainName: domain.name,
              contextLabel: `Phase ${r.phase_number || 1}${r.week_number ? ` · Week ${r.week_number}` : ''}${r.session_title ? ` · ${r.session_title}` : ''}`,
              isPublished: Boolean(r.is_published),
              isMandatory: Boolean(r.is_mandatory),
              fileName: r.file_name || null,
              externalUrl: r.external_url || null,
            });
          });
        });

        setResources(combined);
      } catch (err) {
        toast.error(err.response?.data?.detail || 'Failed to load learning resources');
      } finally {
        setLoading(false);
      }
    };

    loadResources();
  }, [currentDomain, authorizedDomains.length, hasNoAssignedDomains]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return resources.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.contextLabel.toLowerCase().includes(q) ||
        item.domainName.toLowerCase().includes(q)
      );
    });
  }, [resources, search, typeFilter]);

  const docCount = resources.filter((r) => r.type === 'document').length;
  const linkCount = resources.filter((r) => r.type === 'link').length;
  const publishedCount = resources.filter((r) => r.isPublished).length;

  const handleOpenResource = (item) => {
    if (item.type === 'link' && item.externalUrl) {
      window.open(item.externalUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    if (item.source === 'session') {
      sessionResourcesAPI
        .downloadFile(item.sessionId, item.id, item.fileName || item.title)
        .catch(() => toast.error('Unable to download session resource'));
      return;
    }
    if (item.source === 'curriculum') {
      curriculumAPI
        .downloadResourceFile(item.id, item.fileName || item.title)
        .catch(() => toast.error('Unable to download resource file'));
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title="Resources"
        subtitle={
          currentDomain
            ? `Learning documents, slides, and links for ${currentDomain.name}`
            : 'Learning materials across all authorized domains'
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full space-y-6">
        <AdminPageHeading
          eyebrow={currentDomain ? `${currentDomain.name} Library` : 'Resource Library'}
          title="Learning Resources"
          description="Unified directory of all published and draft documents, slides, and external study links attached to sessions and curriculum weeks."
          actions={
            !hasNoAssignedDomains && (
              <>
                <Button variant="secondary" size="sm" icon={Video} onClick={() => navigate('/sessions')}>
                  Manage Session Files
                </Button>
                <Button variant="primary" size="sm" icon={Sparkles} onClick={() => navigate('/learning-journey')}>
                  Open Learning Journey
                </Button>
              </>
            )
          }
        />

        {hasNoAssignedDomains ? (
          <AdminEmptyState
            icon={Lock}
            title="No Domain Workspace Assigned"
            description="Your Domain Admin account has no assigned technical domains yet. Ask a Super Admin to assign a domain before managing resources."
          />
        ) : loading ? (
          <LoadingSpinner text="Loading learning resources..." />
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <AdminMetricCard
                label="Total Resources"
                value={resources.length}
                note={currentDomain ? `In ${currentDomain.name}` : 'Across authorized domains'}
                icon={BookOpen}
              />
              <AdminMetricCard
                label="Published"
                value={publishedCount}
                note={`${resources.length - publishedCount} draft`}
                icon={Sparkles}
              />
              <AdminMetricCard
                label="Uploaded Documents"
                value={docCount}
                note="PDFs, slides, and guides"
                icon={FileText}
                accent="sky"
              />
              <AdminMetricCard
                label="External Links"
                value={linkCount}
                note="Documentation & references"
                icon={ExternalLink}
                accent="amber"
              />
            </div>

            <AdminSectionCard
              eyebrow="Resource Catalog"
              title={`Materials (${filtered.length})`}
              subtitle="Open or download verified learning materials, or manage attachments inside Sessions and Learning Journey."
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#7A8B82] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search resources..."
                      className="h-9 w-48 sm:w-56 rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] pl-8 pr-3 text-xs text-[#172B24] outline-none focus:border-[#2F8052] focus:bg-white"
                    />
                  </div>
                  <div className="inline-flex rounded-lg border border-[#E5EBE7] bg-[#F7FAF8] p-0.5">
                    {['all', 'document', 'link'].map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTypeFilter(t)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-bold capitalize transition-colors ${
                          typeFilter === t
                            ? 'bg-[#2F8052] text-white'
                            : 'text-[#52635A] hover:text-[#172B24]'
                        }`}
                      >
                        {t === 'all' ? 'All' : t === 'document' ? 'Docs' : 'Links'}
                      </button>
                    ))}
                  </div>
                </div>
              }
            >
              {filtered.length === 0 ? (
                <AdminEmptyState
                  icon={BookOpen}
                  title="No resources found"
                  description={
                    search || typeFilter !== 'all'
                      ? 'Try clearing your search or filter to view all resources.'
                      : 'Attach slides, PDFs, or reference links from Sessions or Learning Journey.'
                  }
                  action={
                    <Button variant="primary" size="sm" onClick={() => navigate('/sessions')}>
                      Go to Sessions
                    </Button>
                  }
                />
              ) : (
                <div className="divide-y divide-[#EDF1EE]">
                  {filtered.map((item) => (
                    <div
                      key={item.key}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${
                            item.type === 'document'
                              ? 'bg-[#E2F2E8] text-[#2F8052]'
                              : 'bg-sky-50 text-sky-700'
                          }`}
                        >
                          {item.type === 'document' ? (
                            <FileText className="h-4 w-4" />
                          ) : (
                            <ExternalLink className="h-4 w-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-xs font-bold text-[#172B24] truncate">{item.title}</p>
                            <AdminStatusPill>{item.isPublished ? 'Published' : 'Draft'}</AdminStatusPill>
                            <span className="rounded-md bg-[#F7FAF8] border border-[#E5EBE7] px-2 py-0.5 text-[10px] font-semibold text-[#52635A]">
                              {item.domainName}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#64756B] truncate">{item.contextLabel}</p>
                          {item.description && (
                            <p className="mt-0.5 text-[11px] text-[#7A8B82] line-clamp-1">
                              {item.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={item.type === 'document' ? Download : ExternalLink}
                          onClick={() => handleOpenResource(item)}
                        >
                          {item.type === 'document' ? 'Download' : 'Open Link'}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </AdminSectionCard>
          </>
        )}
      </div>
    </div>
  );
};

export default ResourcesOverviewPage;

