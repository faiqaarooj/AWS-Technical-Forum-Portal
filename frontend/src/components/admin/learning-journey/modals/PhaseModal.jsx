import React, { useState, useEffect } from 'react';
import { Button } from '../../../common/Button';
import { ModalShell } from './ModalShell';
import { StarAwardConfigField } from '../shared/StarAwardConfigField';
import toast from 'react-hot-toast';

/**
 * PhaseModal - Create and Edit Learning Phase Dialog
 */
export const PhaseModal = ({
  isOpen,
  onClose,
  editingPhase = null,
  badges = [],
  onSave,
}) => {
  const [form, setForm] = useState({
    title: '',
    description: '',
    learning_objectives: '',
    duration_weeks: 1,
    prerequisites: '',
    associated_badge_id: '',
    star_award_enabled: false,
    star_award_scale: 5,
    star_award_criteria: '',
    is_published: true,
  });
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (editingPhase) {
      setForm({
        title: editingPhase.title || '',
        description: editingPhase.description || '',
        learning_objectives: editingPhase.learning_objectives || '',
        duration_weeks: editingPhase.duration_weeks || 1,
        prerequisites: editingPhase.prerequisites || '',
        associated_badge_id: editingPhase.associated_badge_id ? String(editingPhase.associated_badge_id) : '',
        star_award_enabled: Boolean(editingPhase.star_award_enabled),
        star_award_scale: editingPhase.star_award_scale || 5,
        star_award_criteria: editingPhase.star_award_criteria || '',
        is_published: editingPhase.is_published ?? true,
      });
    } else {
      setForm({
        title: '',
        description: '',
        learning_objectives: '',
        duration_weeks: 1,
        prerequisites: '',
        associated_badge_id: '',
        star_award_enabled: false,
        star_award_scale: 5,
        star_award_criteria: '',
        is_published: true,
      });
    }
  }, [editingPhase, isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error('Phase title is required.');
      return;
    }

    try {
      setIsSaving(true);
      await onSave({
        title: form.title.trim(),
        description: form.description,
        learning_objectives: form.learning_objectives,
        duration_weeks: parseInt(form.duration_weeks, 10) || 1,
        prerequisites: form.prerequisites,
        associated_badge_id: form.associated_badge_id ? parseInt(form.associated_badge_id, 10) : null,
        star_award_enabled: Boolean(form.star_award_enabled),
        star_award_scale: Math.min(5, Math.max(1, parseInt(form.star_award_scale, 10) || 5)),
        star_award_criteria: form.star_award_criteria?.trim() || null,
        is_published: form.is_published,
      });
      onClose();
    } catch (err) {
      // Error handling managed by caller or toast
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalShell isOpen={isOpen} onClose={onClose} maxWidthClass="max-w-lg">
      <h3 className="text-base font-bold text-[#172B24]">
        {editingPhase ? `Edit Phase ${editingPhase.phase_number}` : 'Create New Learning Phase'}
      </h3>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="text-xs font-bold text-[#172B24] block mb-1">Phase Title *</label>
          <input
            type="text"
            required
            placeholder="e.g. Advanced Cloud Architecture & Security"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
          />
        </div>

        <div>
          <label className="text-xs font-bold text-[#172B24] block mb-1">Description</label>
          <textarea
            rows={2}
            placeholder="Overview of this learning phase..."
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
          />
        </div>

        <div>
          <label className="text-xs font-bold text-[#172B24] block mb-1">Learning Objectives</label>
          <textarea
            rows={2}
            placeholder="Key concepts, architecture patterns, hands-on goals..."
            value={form.learning_objectives}
            onChange={(e) => setForm({ ...form, learning_objectives: e.target.value })}
            className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-bold text-[#172B24] block mb-1">Estimated Duration (Weeks)</label>
            <input
              type="number"
              min={1}
              max={52}
              value={form.duration_weeks}
              onChange={(e) => setForm({ ...form, duration_weeks: e.target.value })}
              className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-[#172B24] block mb-1">Associated Badge</label>
            <select
              value={form.associated_badge_id}
              onChange={(e) => setForm({ ...form, associated_badge_id: e.target.value })}
              className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
            >
              <option value="">None</option>
              {badges.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-[#172B24] block mb-1">Prerequisites (Optional)</label>
          <input
            type="text"
            placeholder="e.g. Completion of Phase 1 or basic Linux knowledge"
            value={form.prerequisites}
            onChange={(e) => setForm({ ...form, prerequisites: e.target.value })}
            className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
          />
        </div>

        {/* Potential Star Award Configuration */}
        <StarAwardConfigField
          targetType="Phase"
          enabled={form.star_award_enabled}
          scale={form.star_award_scale}
          criteria={form.star_award_criteria}
          onChangeEnabled={(val) => setForm({ ...form, star_award_enabled: val })}
          onChangeScale={(val) => setForm({ ...form, star_award_scale: val })}
          onChangeCriteria={(val) => setForm({ ...form, star_award_criteria: val })}
          helperText="Configured as a potential award. Creating, publishing, or completing this phase never awards stars automatically."
        />

        <div className="flex items-center gap-2 pt-2">
          <input
            type="checkbox"
            id="phasePublished"
            checked={form.is_published}
            onChange={(e) => setForm({ ...form, is_published: e.target.checked })}
            className="rounded text-[#2F8052] focus:ring-[#2F8052]"
          />
          <label htmlFor="phasePublished" className="text-xs font-semibold text-[#172B24]">
            Publish immediately (visible to students)
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5EBE7]">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" isLoading={isSaving}>
            Save Phase
          </Button>
        </div>
      </form>
    </ModalShell>
  );
};

export default PhaseModal;

