import React, { useState, useEffect } from 'react';
import { Button } from '../../../common/Button';
import { ModalShell } from './ModalShell';
import { StarAwardConfigField } from '../shared/StarAwardConfigField';
import toast from 'react-hot-toast';

/**
 * WeekModal - Add and Edit Learning Week Dialog
 */
export const WeekModal = ({
  isOpen,
  onClose,
  editingWeek = null,
  onSave,
}) => {
  const [form, setForm] = useState({
    title: '',
    description: '',
    learning_objectives: '',
    expected_outcomes: '',
    completion_criteria: '',
    star_award_enabled: false,
    star_award_scale: 5,
    star_award_criteria: '',
    is_published: true,
  });
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (editingWeek) {
      setForm({
        title: editingWeek.title || '',
        description: editingWeek.description || '',
        learning_objectives: editingWeek.learning_objectives || '',
        expected_outcomes: editingWeek.expected_outcomes || '',
        completion_criteria: Array.isArray(editingWeek.completion_criteria)
          ? editingWeek.completion_criteria.join('\n')
          : '',
        star_award_enabled: Boolean(editingWeek.star_award_enabled),
        star_award_scale: editingWeek.star_award_scale || 5,
        star_award_criteria: editingWeek.star_award_criteria || '',
        is_published: editingWeek.is_published ?? true,
      });
    } else {
      setForm({
        title: '',
        description: '',
        learning_objectives: '',
        expected_outcomes: '',
        completion_criteria: '',
        star_award_enabled: false,
        star_award_scale: 5,
        star_award_criteria: '',
        is_published: true,
      });
    }
  }, [editingWeek, isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error('Week title is required.');
      return;
    }

    try {
      setIsSaving(true);
      await onSave({
        title: form.title.trim(),
        description: form.description,
        learning_objectives: form.learning_objectives,
        expected_outcomes: form.expected_outcomes,
        completion_criteria: form.completion_criteria
          ? form.completion_criteria.split('\n').map((s) => s.trim()).filter(Boolean)
          : [],
        star_award_enabled: Boolean(form.star_award_enabled),
        star_award_scale: Math.min(5, Math.max(1, parseInt(form.star_award_scale, 10) || 5)),
        star_award_criteria: form.star_award_criteria?.trim() || null,
        is_published: form.is_published,
      });
      onClose();
    } catch (err) {
      // Error handled by parent or toast
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalShell isOpen={isOpen} onClose={onClose} maxWidthClass="max-w-lg">
      <h3 className="text-base font-bold text-[#172B24]">
        {editingWeek ? `Edit Week ${editingWeek.week_number}` : 'Add Week to Phase'}
      </h3>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="text-xs font-bold text-[#172B24] block mb-1">Week Title *</label>
          <input
            type="text"
            required
            placeholder="e.g. Container Orchestration with Docker & Kubernetes"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
          />
        </div>

        <div>
          <label className="text-xs font-bold text-[#172B24] block mb-1">Learning Objectives</label>
          <textarea
            rows={2}
            placeholder="Objectives for this specific week..."
            value={form.learning_objectives}
            onChange={(e) => setForm({ ...form, learning_objectives: e.target.value })}
            className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
          />
        </div>

        <div>
          <label className="text-xs font-bold text-[#172B24] block mb-1">
            Completion Criteria (One per line)
          </label>
          <textarea
            rows={3}
            placeholder="Pass Session 1 practical challenge&#10;Deploy container on AWS LocalStack&#10;Submit architecture diagram"
            value={form.completion_criteria}
            onChange={(e) => setForm({ ...form, completion_criteria: e.target.value })}
            className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
          />
        </div>

        {/* Potential Week Star Award Configuration */}
        <StarAwardConfigField
          targetType="Week"
          enabled={form.star_award_enabled}
          scale={form.star_award_scale}
          criteria={form.star_award_criteria}
          onChangeEnabled={(val) => setForm({ ...form, star_award_enabled: val })}
          onChangeScale={(val) => setForm({ ...form, star_award_scale: val })}
          onChangeCriteria={(val) => setForm({ ...form, star_award_criteria: val })}
          helperText="Configured as a potential award. Completing this week never auto-awards stars or badges."
        />

        <div className="flex items-center gap-2 pt-2">
          <input
            type="checkbox"
            id="weekPublished"
            checked={form.is_published}
            onChange={(e) => setForm({ ...form, is_published: e.target.checked })}
            className="rounded text-[#2F8052] focus:ring-[#2F8052]"
          />
          <label htmlFor="weekPublished" className="text-xs font-semibold text-[#172B24]">
            Publish week to students
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5EBE7]">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" isLoading={isSaving}>
            Save Week
          </Button>
        </div>
      </form>
    </ModalShell>
  );
};

export default WeekModal;

