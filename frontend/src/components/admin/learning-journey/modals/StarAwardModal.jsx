import React, { useState, useEffect } from 'react';
import { Star, CheckCircle2 } from 'lucide-react';
import { Button } from '../../../common/Button';
import { ModalShell } from './ModalShell';
import toast from 'react-hot-toast';

/**
 * StarAwardModal - Admin Star Recognition Workflow Modal
 * Features:
 * 1. Student selection & Star evaluation (1 to maxScale)
 * 2. 2-step explicit confirmation screen
 * 3. Award history audit log with inline correction capability
 */
export const StarAwardModal = ({
  isOpen,
  onClose,
  starTarget,
  domainStudents = [],
  starHistory = [],
  starHistoryLoading = false,
  savingStarAward = false,
  onConfirmStarAward,
}) => {
  const [starForm, setStarForm] = useState({
    student_id: '',
    stars: 5,
    reason: '',
  });
  const [editingStarAward, setEditingStarAward] = useState(null);
  const [confirmingStarAward, setConfirmingStarAward] = useState(false);

  useEffect(() => {
    if (isOpen && starTarget) {
      setStarForm({
        student_id: '',
        stars: Math.min(starTarget.maxScale || 5, 5),
        reason: '',
      });
      setEditingStarAward(null);
      setConfirmingStarAward(false);
    }
  }, [isOpen, starTarget]);

  if (!starTarget) return null;

  const handleStartReview = () => {
    if (!editingStarAward && !starForm.student_id) {
      toast.error('Please select a student first.');
      return;
    }
    setConfirmingStarAward(true);
  };

  const handleExecuteSave = async () => {
    await onConfirmStarAward({
      student_id: starForm.student_id,
      stars: starForm.stars,
      reason: starForm.reason,
      editingStarAwardId: editingStarAward?.id || null,
    });
    setConfirmingStarAward(false);
    setEditingStarAward(null);
  };

  return (
    <ModalShell isOpen={isOpen} onClose={onClose} maxWidthClass="max-w-2xl">
      <div className="flex items-start justify-between gap-3 border-b border-[#E5EBE7] pb-3.5">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700">
            Manual Star Recognition · Separate from Completion & Badges
          </span>
          <h3 className="text-base font-extrabold text-[#172B24] mt-0.5">
            Award Stars — {starTarget.title}
          </h3>
          {starTarget.criteria && (
            <p className="text-xs text-[#52635A] mt-1">
              <strong>Criteria:</strong> {starTarget.criteria}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-2 py-1 text-xs font-bold text-[#64756B] hover:bg-[#F3F7F4] hover:text-[#172B24]"
        >
          ✕
        </button>
      </div>

      {!confirmingStarAward ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="text-xs font-bold text-[#172B24] block mb-1">
                {editingStarAward ? 'Student (Correcting Award)' : 'Select Enrolled Student *'}
              </label>
              {editingStarAward ? (
                <div className="text-xs font-bold text-[#172B24] px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8]">
                  {editingStarAward.student_name} ({editingStarAward.student_reg_id || editingStarAward.student_email})
                </div>
              ) : (
                <select
                  value={starForm.student_id}
                  onChange={(e) => setStarForm({ ...starForm, student_id: e.target.value })}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-[#D7E2DB] bg-white focus:border-[#2F8052] outline-hidden"
                >
                  <option value="">Choose a student...</option>
                  {domainStudents.map((st) => (
                    <option key={st.user_id || st.id} value={st.user_id || st.id}>
                      {st.full_name} {st.student_id ? `(${st.student_id})` : `(${st.email})`}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="text-xs font-bold text-[#172B24] block mb-1">
                Stars to Award (1–{starTarget.maxScale || 5}) *
              </label>
              <div className="flex items-center gap-1.5 pt-0.5">
                {Array.from({ length: starTarget.maxScale || 5 }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setStarForm({ ...starForm, stars: n })}
                    className={`p-1.5 rounded-lg border transition-colors ${
                      n <= Number(starForm.stars)
                        ? 'border-amber-300 bg-amber-50 text-amber-500'
                        : 'border-[#E5EBE7] bg-white text-slate-300 hover:text-amber-400'
                    }`}
                    title={`${n} Star${n > 1 ? 's' : ''}`}
                  >
                    <Star
                      className={`w-5 h-5 ${
                        n <= Number(starForm.stars) ? 'fill-amber-400 text-amber-500' : ''
                      }`}
                    />
                  </button>
                ))}
                <span className="ml-1.5 text-xs font-extrabold text-[#172B24]">
                  {starForm.stars} / {starTarget.maxScale || 5}★
                </span>
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-[#172B24] block mb-1">
              Award Reason / Feedback (Optional)
            </label>
            <textarea
              rows={2}
              placeholder="Share why the student earned these stars (visible in their Student Portal achievement history)..."
              value={starForm.reason}
              onChange={(e) => setStarForm({ ...starForm, reason: e.target.value })}
              className="w-full text-xs px-3 py-2 rounded-xl border border-[#D7E2DB] bg-white focus:border-[#2F8052] outline-hidden"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {editingStarAward ? (
              <button
                type="button"
                onClick={() => {
                  setEditingStarAward(null);
                  setStarForm({
                    student_id: '',
                    stars: Math.min(starTarget.maxScale || 5, 5),
                    reason: '',
                  });
                }}
                className="text-xs font-semibold text-[#64756B] hover:text-[#172B24]"
              >
                Cancel correction
              </button>
            ) : (
              <span className="text-[11px] text-[#64756B]">
                Does not alter task approval, progress %, or badges.
              </span>
            )}
            <Button
              variant="primary"
              size="sm"
              icon={Star}
              onClick={handleStartReview}
            >
              {editingStarAward ? 'Review Correction' : 'Review & Confirm Award'}
            </Button>
          </div>
        </div>
      ) : (
        /* Explicit Confirmation Step Before Saving */
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
          <h4 className="text-xs font-extrabold text-[#172B24]">Confirm Star Award</h4>
          <div className="text-xs text-[#3F5247] space-y-1">
            <p>
              <strong>Student:</strong>{' '}
              {editingStarAward
                ? editingStarAward.student_name
                : (() => {
                    const found = domainStudents.find(
                      (s) => String(s.user_id || s.id) === String(starForm.student_id)
                    );
                    return found
                      ? `${found.full_name} (${found.student_id || found.email})`
                      : `User #${starForm.student_id}`;
                  })()}
            </p>
            <p>
              <strong>Target:</strong> {starTarget.title}
            </p>
            <p>
              <strong>Stars:</strong> {starForm.stars} / {starTarget.maxScale || 5} ★
            </p>
            {starForm.reason.trim() && (
              <p>
                <strong>Feedback:</strong> {starForm.reason.trim()}
              </p>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirmingStarAward(false)}
            >
              Back
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={CheckCircle2}
              isLoading={savingStarAward}
              onClick={handleExecuteSave}
            >
              {editingStarAward ? 'Confirm Correction' : 'Confirm & Award Stars'}
            </Button>
          </div>
        </div>
      )}

      {/* Awarded Star History for this Phase / Week */}
      <div className="border-t border-[#E5EBE7] pt-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#52635A]">
            Awarded History ({starHistory.length})
          </h4>
        </div>
        {starHistoryLoading ? (
          <p className="text-xs text-[#64756B]">Loading award history...</p>
        ) : starHistory.length === 0 ? (
          <p className="text-xs text-[#64756B] bg-[#F7FAF8] rounded-xl p-3 border border-[#E5EBE7]">
            No stars have been awarded for this {starTarget.type} yet.
          </p>
        ) : (
          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {starHistory.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] px-3.5 py-2.5 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-extrabold text-[#172B24]">
                      {item.student_name}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-amber-600 font-extrabold text-xs">
                      {Array.from({ length: item.stars }).map((_, idx) => (
                        <Star key={idx} className="w-3 h-3 fill-amber-400 text-amber-500" />
                      ))}
                      <span className="ml-1">{item.stars}★</span>
                    </span>
                  </div>
                  {item.reason && <p className="text-xs text-[#3F5247]">{item.reason}</p>}
                  <p className="text-[11px] text-[#64756B]">
                    Awarded by {item.awarded_by_name || 'Admin'} on{' '}
                    {item.awarded_at ? new Date(item.awarded_at).toLocaleDateString() : '—'}
                    {item.updated_at ? ` · Corrected ${new Date(item.updated_at).toLocaleDateString()}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingStarAward(item);
                    setConfirmingStarAward(false);
                    setStarForm({
                      student_id: String(item.student_id),
                      stars: item.stars,
                      reason: item.reason || '',
                    });
                  }}
                  className="shrink-0 rounded-lg border border-[#D7E2DB] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2F8052] hover:border-[#2F8052]"
                >
                  Edit
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

export default StarAwardModal;

