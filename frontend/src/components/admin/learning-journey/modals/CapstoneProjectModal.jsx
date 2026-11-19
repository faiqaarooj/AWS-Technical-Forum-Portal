import React, { useState, useEffect } from 'react';
import { Button } from '../../../common/Button';
import { ModalShell } from './ModalShell';
import toast from 'react-hot-toast';

/**
 * CapstoneProjectModal - Add Capstone Project to Learning Phase Dialog
 */
export const CapstoneProjectModal = ({
  isOpen,
  onClose,
  badges = [],
  onSave,
}) => {
  const [form, setForm] = useState({
    title: '',
    problem_statement: '',
    difficulty: 'intermediate',
    associated_badge_id: '',
    required_technologies: '',
  });
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setForm({
        title: '',
        problem_statement: '',
        difficulty: 'intermediate',
        associated_badge_id: '',
        required_technologies: '',
      });
    }
  }, [isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error('Project title is required.');
      return;
    }

    try {
      setIsSaving(true);
      await onSave({
        title: form.title.trim(),
        problem_statement: form.problem_statement,
        difficulty: form.difficulty,
        associated_badge_id: form.associated_badge_id ? parseInt(form.associated_badge_id, 10) : null,
        required_technologies: form.required_technologies
          ? form.required_technologies.split(',').map((t) => t.trim()).filter(Boolean)
          : [],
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
        Add Capstone Project to Phase
      </h3>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="text-xs font-bold text-[#172B24] block mb-1">Project Title *</label>
          <input
            type="text"
            required
            placeholder="e.g. Serverless Event-Driven E-Commerce Processing Engine"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
          />
        </div>

        <div>
          <label className="text-xs font-bold text-[#172B24] block mb-1">Problem Statement</label>
          <textarea
            rows={2}
            placeholder="Describe the real-world technical scenario and problem students must solve..."
            value={form.problem_statement}
            onChange={(e) => setForm({ ...form, problem_statement: e.target.value })}
            className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-bold text-[#172B24] block mb-1">Difficulty</label>
            <select
              value={form.difficulty}
              onChange={(e) => setForm({ ...form, difficulty: e.target.value })}
              className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
            >
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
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
          <label className="text-xs font-bold text-[#172B24] block mb-1">
            Required Technologies (Comma separated)
          </label>
          <input
            type="text"
            placeholder="e.g. AWS Lambda, DynamoDB, API Gateway, Terraform"
            value={form.required_technologies}
            onChange={(e) => setForm({ ...form, required_technologies: e.target.value })}
            className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5EBE7]">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" isLoading={isSaving}>
            Save Project
          </Button>
        </div>
      </form>
    </ModalShell>
  );
};

export default CapstoneProjectModal;

