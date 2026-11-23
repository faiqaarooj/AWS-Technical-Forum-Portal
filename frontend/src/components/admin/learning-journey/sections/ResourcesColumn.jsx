import React from 'react';
import { BookOpen, Eye, Download, ExternalLink, Trash2 } from 'lucide-react';
import { curriculumAPI } from '../../../../services/api';

/**
 * ResourcesColumn - Independent module for managing documents and links
 * attached to the active week.
 *
 * Has zero dependencies on Sessions, Tasks, or Projects.
 */
export const ResourcesColumn = ({
  resources = [],
  activeWeekTab,
  onNavigateResources,
  onOpenCreateResource,
  onPreviewResource,
  onDeleteResource,
  getResourceDownloadUrl,
}) => {
  return (
    <div className="bg-[#F7FAF8] rounded-xl border border-[#E5EBE7] p-4 space-y-3">
      <div className="flex items-center justify-between border-b border-[#E5EBE7] pb-2">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#2F8052]" />
          <h4 className="text-xs font-bold text-[#172B24] uppercase tracking-wider">
            Resources ({resources.length})
          </h4>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onNavigateResources}
            className="text-[11px] font-bold text-[#2F8052] hover:underline flex items-center gap-1 cursor-pointer"
            title="Navigate to Resources Workspace"
          >
            Manage Resources →
          </button>
          <button
            type="button"
            onClick={onOpenCreateResource}
            className="text-[11px] font-bold text-[#2F8052] hover:underline cursor-pointer"
          >
            + Add Resource
          </button>
        </div>
      </div>

      {resources.length === 0 ? (
        <p className="text-xs text-[#64756B] italic py-3 text-center">
          No resources attached to Week {activeWeekTab} yet.
        </p>
      ) : (
        <div className="space-y-2.5">
          {resources.map((res) => (
            <div
              key={res.id}
              className="p-3 rounded-lg bg-white border border-[#E5EBE7] shadow-2xs space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-xs font-bold text-[#172B24] truncate block">
                    {res.title}
                  </span>
                  <span className="text-[10px] text-[#64756B]">
                    {res.resource_type.toUpperCase()} · {res.file_name || 'External Link'}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPreviewResource && onPreviewResource(res)}
                    className="p-1 text-[#2F8052] hover:bg-[#E2F2E8] rounded transition-colors cursor-pointer"
                    title="Preview Resource"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  {res.has_file && (
                    <button
                      type="button"
                      onClick={() => curriculumAPI.downloadResourceFile(res.id, res.file_name || res.title)}
                      className="p-1 text-[#2F8052] hover:bg-[#E2F2E8] rounded transition-colors cursor-pointer"
                      title="Download File"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {res.external_url && (
                    <a
                      href={res.external_url}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1 text-[#2F8052] hover:bg-[#E2F2E8] rounded transition-colors"
                      title="Open Link"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteResource && onDeleteResource(res.id)}
                    className="p-1 text-rose-500 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                    title="Remove"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ResourcesColumn;

