import React from 'react';
import { Sparkles, ArrowRight, Trash2, Award } from 'lucide-react';
import { Button } from '../../../common/Button';

/**
 * CapstoneProjectsSection - Independent module for managing Phase Capstone Projects
 * and side-by-side inspection panel.
 *
 * Has zero dependencies on Sessions, Resources, or Tasks.
 */
export const CapstoneProjectsSection = ({
  projects = [],
  selectedPhase,
  selectedCapstone,
  onSelectCapstone,
  onDeleteProject,
  onNavigateProjects,
}) => {
  if (!selectedPhase) return null;

  return (
    <div className="mt-6 pt-4 border-t border-[#E5EBE7] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-[#172B24] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#2F8052]" />
            Phase Capstone Projects ({projects.length})
          </h4>
          <p className="text-xs text-[#64756B]">
            Projects linked to Phase {selectedPhase.phase_number}. Click a project to inspect beside it, or manage in Projects.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          icon={ArrowRight}
          onClick={onNavigateProjects}
        >
          Open Projects Workspace
        </Button>
      </div>

      {projects.length === 0 ? (
        <div className="p-6 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7] text-center space-y-2">
          <p className="text-xs text-[#64756B]">
            No capstone projects linked to Phase {selectedPhase.phase_number} yet.
          </p>
          <Button
            variant="primary"
            size="sm"
            onClick={onNavigateProjects}
          >
            Go to Projects
          </Button>
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 gap-4 ${
            selectedCapstone && projects.some((p) => p.id === selectedCapstone.id)
              ? 'lg:grid-cols-[1fr_1.1fr]'
              : 'md:grid-cols-2'
          }`}
        >
          <div className="space-y-3">
            {projects.map((proj) => {
              const isActive = selectedCapstone?.id === proj.id;
              return (
                <div
                  key={proj.id}
                  onClick={() => onSelectCapstone(isActive ? null : proj)}
                  className={`p-4 rounded-xl border transition-all cursor-pointer space-y-3 ${
                    isActive
                      ? 'bg-[#E2F2E8]/40 border-[#2F8052] shadow-xs'
                      : 'bg-white border-[#E5EBE7] hover:border-[#BFD9C8]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h5 className="text-sm font-bold text-[#172B24]">{proj.title}</h5>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 uppercase">
                          {proj.difficulty}
                        </span>
                      </div>
                      <p className="text-xs text-[#475569] mt-1 line-clamp-2">
                        {proj.problem_statement || proj.learning_objectives || 'No details provided.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteProject && onDeleteProject(proj.id);
                        if (isActive) onSelectCapstone(null);
                      }}
                      className="text-rose-500 hover:text-rose-700 p-1 shrink-0 cursor-pointer"
                      title="Archive Project"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {proj.required_technologies?.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {proj.required_technologies.map((t, idx) => (
                        <span
                          key={idx}
                          className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#E2F2E8] text-[#2F8052]"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-[#64756B] pt-2 border-t border-[#E5EBE7]">
                    <span>
                      Submissions: <strong>{proj.submissions_count}</strong>
                    </span>
                    {proj.badge_name && (
                      <span className="flex items-center gap-1 text-purple-700 font-semibold">
                        <Award className="w-3.5 h-3.5" />
                        {proj.badge_name}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Side-by-Side Detail Panel (opens right beside the project list, not in a popup) */}
          {selectedCapstone &&
            projects.some((p) => p.id === selectedCapstone.id) && (
              <div className="rounded-xl border border-[#C6E2D1] bg-white p-5 space-y-4 self-start">
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#EDF1EE]">
                  <div>
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#2F8052]">
                      Selected Capstone Project
                    </span>
                    <h5 className="mt-0.5 text-base font-extrabold text-[#172B24]">
                      {selectedCapstone.title}
                    </h5>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectCapstone(null)}
                    className="text-xs font-bold text-[#64756B] hover:text-[#172B24] cursor-pointer"
                  >
                    Close
                  </button>
                </div>

                {selectedCapstone.problem_statement && (
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#64756B]">
                      Problem Statement
                    </span>
                    <p className="mt-1 text-xs leading-5 text-[#172B24]">
                      {selectedCapstone.problem_statement}
                    </p>
                  </div>
                )}

                {selectedCapstone.learning_objectives && (
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#64756B]">
                      Learning Objectives
                    </span>
                    <p className="mt-1 text-xs leading-5 text-[#475569] whitespace-pre-line">
                      {selectedCapstone.learning_objectives}
                    </p>
                  </div>
                )}

                <div className="rounded-xl bg-[#F7FAF8] border border-[#EDF1EE] p-3 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-[#64756B]">Difficulty</span>
                    <span className="font-bold text-[#172B24] capitalize">
                      {selectedCapstone.difficulty}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#64756B]">Milestones</span>
                    <span className="font-bold text-[#172B24]">
                      {selectedCapstone.milestones?.length || 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#64756B]">Submissions</span>
                    <span className="font-bold text-[#172B24]">
                      {selectedCapstone.submissions_count || 0}
                    </span>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <Button
                    variant="primary"
                    size="sm"
                    icon={ArrowRight}
                    onClick={onNavigateProjects}
                  >
                    Manage in Projects
                  </Button>
                </div>
              </div>
            )}
        </div>
      )}
    </div>
  );
};

export default CapstoneProjectsSection;

