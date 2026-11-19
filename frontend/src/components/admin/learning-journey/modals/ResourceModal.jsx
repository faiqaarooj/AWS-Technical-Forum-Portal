import React, { useState, useEffect } from 'react';
import { Button } from '../../../common/Button';
import { ModalShell } from './ModalShell';
import toast from 'react-hot-toast';

/**
 * ResourceModal - Attach external links or upload files to a Week
 */
export const ResourceModal = ({
  isOpen,
  onClose,
  activeWeekTab,
  currentWeekSessions = [],
  onSave,
}) => {
  const [tab, setTab] = useState('link'); // 'link' | 'file'
  const [form, setForm] = useState({
    title: '',
    external_url: '',
    resource_type: 'document',
    session_id: '',
  });
  const [uploadFile, setUploadFile] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTab('link');
      setForm({
        title: '',
        external_url: '',
        resource_type: 'document',
        session_id: '',
      });
      setUploadFile(null);
    }
  }, [isOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error('Resource title is required.');
      return;
    }

    if (tab === 'link' && !form.external_url.trim()) {
      toast.error('External URL is required.');
      return;
    }

    if (tab === 'file' && !uploadFile) {
      toast.error('Please select a file to upload.');
      return;
    }

    try {
      setIsSaving(true);
      await onSave({
        tab,
        title: form.title.trim(),
        external_url: form.external_url.trim(),
        resource_type: form.resource_type,
        session_id: form.session_id ? parseInt(form.session_id, 10) : null,
        uploadFile,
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
        Add Resource to Week {activeWeekTab}
      </h3>

      {/* Type selector tabs */}
      <div className="flex items-center gap-2 p-1 rounded-xl bg-[#F7FAF8] border border-[#E5EBE7]">
        <button
          type="button"
          onClick={() => setTab('link')}
          className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all ${
            tab === 'link' ? 'bg-[#2F8052] text-white' : 'text-[#64756B] hover:text-[#172B24]'
          }`}
        >
          External Link / Repo
        </button>
        <button
          type="button"
          onClick={() => setTab('file')}
          className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all ${
            tab === 'file' ? 'bg-[#2F8052] text-white' : 'text-[#64756B] hover:text-[#172B24]'
          }`}
        >
          Upload File (PDF/PPT/Code)
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="text-xs font-bold text-[#172B24] block mb-1">Resource Title *</label>
          <input
            type="text"
            required
            placeholder="e.g. AWS VPC Peering & Gateway Configuration Manual"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
          />
        </div>

        {tab === 'link' ? (
          <div>
            <label className="text-xs font-bold text-[#172B24] block mb-1">External URL *</label>
            <input
              type="url"
              required
              placeholder="https://docs.aws.amazon.com/..."
              value={form.external_url}
              onChange={(e) => setForm({ ...form, external_url: e.target.value })}
              className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
            />
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="text-xs font-bold text-[#172B24] block mb-1">
                Select File (Max 50MB) *
              </label>
              <input
                type="file"
                required
                onChange={(e) => setUploadFile(e.target.files[0])}
                className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8]"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-[#172B24] block mb-1">
                Resource Classification
              </label>
              <select
                value={form.resource_type}
                onChange={(e) => setForm({ ...form, resource_type: e.target.value })}
                className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
              >
                <option value="document">Document / PDF</option>
                <option value="slide">Presentation Slides</option>
                <option value="code">Source Code / Archive</option>
              </select>
            </div>
          </div>
        )}

        <div>
          <label className="text-xs font-bold text-[#172B24] block mb-1">
            Associate with Session (Optional)
          </label>
          <select
            value={form.session_id}
            onChange={(e) => setForm({ ...form, session_id: e.target.value })}
            className="w-full text-xs px-3 py-2 rounded-xl border border-[#E5EBE7] bg-[#F7FAF8] focus:bg-white focus:border-[#2F8052] outline-hidden"
          >
            <option value="">General Week Resource</option>
            {currentWeekSessions.map((s) => (
              <option key={s.id} value={s.id}>
                Session {s.session_number}: {s.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E5EBE7]">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" isLoading={isSaving}>
            Save Resource
          </Button>
        </div>
      </form>
    </ModalShell>
  );
};

export default ResourceModal;

