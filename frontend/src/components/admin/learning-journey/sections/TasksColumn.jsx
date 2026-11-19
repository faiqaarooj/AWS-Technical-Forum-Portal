import React from 'react';
import { CheckSquare } from 'lucide-react';

/**
 * TasksColumn - Independent module for managing practical tasks and assignments
 * attached to the active week.
 *
 * Has zero dependencies on Sessions, Resources, or Projects.
 */
export const TasksColumn = ({
  tasks = [],
  activeWeekTab,
}) => {
  return (
    <div className="bg-[#F7FAF8] rounded-xl border border-[#E5EBE7] p-4 space-y-3">
      <div className="flex items-center justify-between border-b border-[#E5EBE7] pb-2">
        <div className="flex items-center gap-2">
          <CheckSquare className="w-4 h-4 text-[#2F8052]" />
          <h4 className="text-xs font-bold text-[#172B24] uppercase tracking-wider">
            Tasks ({tasks.length})
          </h4>
        </div>
        <a
          href="/tasks?openCreate=true"
          className="text-[11px] font-bold text-[#2F8052] hover:underline"
        >
          + Create Task
        </a>
      </div>

      {tasks.length === 0 ? (
        <p className="text-xs text-[#64756B] italic py-3 text-center">
          No tasks assigned for Week {activeWeekTab} yet.
        </p>
      ) : (
        <div className="space-y-2.5">
          {tasks.map((t) => (
            <div
              key={t.id}
              className="p-3 rounded-lg bg-white border border-[#E5EBE7] shadow-2xs space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#172B24]">{t.title}</span>
                <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 uppercase">
                  {t.priority}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#64756B]">
                <span>Format: {t.submission_format || 'GitHub / Link'}</span>
                {t.deadline && <span>Due: {new Date(t.deadline).toLocaleDateString()}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default TasksColumn;

