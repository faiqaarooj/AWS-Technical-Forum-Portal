import React from 'react';
import { Video, Clock } from 'lucide-react';

/**
 * SessionsColumn - Independent module for displaying scheduled learning sessions
 * for the currently active week.
 *
 * Has zero dependencies on Resources, Tasks, or Projects.
 */
export const SessionsColumn = ({
  sessions = [],
  activeWeekTab,
}) => {
  return (
    <div className="bg-[#F7FAF8] rounded-xl border border-[#E5EBE7] p-4 space-y-3">
      <div className="flex items-center justify-between border-b border-[#E5EBE7] pb-2">
        <div className="flex items-center gap-2">
          <Video className="w-4 h-4 text-[#2F8052]" />
          <h4 className="text-xs font-bold text-[#172B24] uppercase tracking-wider">
            Sessions ({sessions.length})
          </h4>
        </div>
        <a
          href="/sessions"
          className="text-[11px] font-bold text-[#2F8052] hover:underline"
        >
          Manage Sessions →
        </a>
      </div>

      {sessions.length === 0 ? (
        <p className="text-xs text-[#64756B] italic py-3 text-center">
          No sessions scheduled for Week {activeWeekTab} yet.
        </p>
      ) : (
        <div className="space-y-2.5">
          {sessions.map((sess) => (
            <div
              key={sess.id}
              className="p-3 rounded-lg bg-white border border-[#E5EBE7] shadow-2xs space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#172B24]">
                  Session {sess.session_number}: {sess.title}
                </span>
                <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                  {sess.status || 'Scheduled'}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-[#64756B]">
                <Clock className="w-3 h-3 text-[#2F8052]" />
                <span>
                  {sess.start_time || 'TBD'} - {sess.end_time || 'TBD'}
                </span>
              </div>
              {sess.instructor_name && (
                <div className="text-[11px] text-[#475569]">
                  Instructor: <strong>{sess.instructor_name}</strong>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default SessionsColumn;

