import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { announcementsAPI } from '../../services/api';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import Input, { Textarea } from '../../components/common/Input';
import { Card } from '../../components/common/Card';
import { Modal, LoadingSpinner, EmptyState } from '../../components/common/StatCard';
import UserAvatar from '../../components/common/UserAvatar';
import { Megaphone, PlusCircle, Trash2, Clock, ExternalLink } from 'lucide-react';
import toast from 'react-hot-toast';

export const AnnouncementsPage = () => {
  const { isAdmin } = useAuth();
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);

  // Create Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [newAnn, setNewAnn] = useState({ title: '', body: '', audience: 'all', link_url: '', link_text: '' });

  const fetchAnnouncements = async () => {
    setLoading(true);
    try {
      const res = await announcementsAPI.list();
      setAnnouncements(res.data || []);
    } catch {
      toast.error('Failed to load announcements');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnnouncements();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setCreateLoading(true);
    try {
      await announcementsAPI.create(newAnn);
      toast.success('Announcement published');
      setIsCreateOpen(false);
      setNewAnn({ title: '', body: '', audience: 'all', link_url: '', link_text: '' });
      fetchAnnouncements();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to publish announcement');
    } finally {
      setCreateLoading(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this announcement?')) return;
    try {
      await announcementsAPI.delete(id);
      toast.success('Announcement removed');
      fetchAnnouncements();
    } catch {
      toast.error('Failed to delete announcement');
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title="Announcements & Bulletins"
        subtitle={!isAdmin ? 'Official communications, study jam updates, and technical guidelines' : undefined}
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-5xl w-full">
        {isAdmin && (
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="font-['Manrope'] text-2xl md:text-[30px] font-extrabold tracking-[-0.03em] text-[#172B24] leading-tight">
                Announcements
              </h1>
              <p className="mt-1 text-xs text-[#64756B]">
                Publish official communications, study jam updates, and technical guidelines.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              icon={PlusCircle}
              onClick={() => setIsCreateOpen(true)}
            >
              Post Announcement
            </Button>
          </div>
        )}
        {loading ? (
          <LoadingSpinner text="Loading announcements..." />
        ) : announcements.length === 0 ? (
          <EmptyState
            title="No announcements yet"
            message="No bulletins have been published to the student portal yet."
            icon={Megaphone}
            action={
              isAdmin ? (
                <Button variant="primary" size="sm" onClick={() => setIsCreateOpen(true)}>
                  Post First Announcement
                </Button>
              ) : null
            }
          />
        ) : (
          <div className="space-y-4">
            {announcements.map((ann) => (
              <Card key={ann.id} className="hover:border-[var(--border-accent)]">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-2 flex-1">
                    <h3 className="text-base font-bold text-[var(--text-primary)]">{ann.title}</h3>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-line">
                      {ann.body}
                    </p>
                    {ann.link_url && (
                      <div className="pt-1">
                        <a
                          href={ann.link_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#E2F2E8] text-[#276B45] hover:bg-[#d0ead8] transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          {ann.link_text || 'Open Link'}
                        </a>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)] pt-2">
                      <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                        <UserAvatar
                          avatarUrl={ann.author_avatar_url}
                          name={ann.author_name || 'Community Admin'}
                          size="xs"
                          shape="circle"
                          tone="brand"
                        />
                        <span>Posted by: {ann.author_name || 'Community Admin'}</span>
                      </span>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(ann.published_at).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {isAdmin && (
                    <button
                      onClick={() => handleDelete(ann.id)}
                      className="p-1.5 text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors"
                      title="Delete announcement"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Create Announcement Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Publish Community Announcement"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Title *"
            placeholder="e.g. AWS Certification Voucher Distribution Update"
            value={newAnn.title}
            onChange={(e) => setNewAnn({ ...newAnn, title: e.target.value })}
            required
          />
          <Textarea
            label="Message Body *"
            placeholder="Write announcement details..."
            rows={5}
            value={newAnn.body}
            onChange={(e) => setNewAnn({ ...newAnn, body: e.target.value })}
            required
          />
          <Input
            label="Link / Resource URL (Optional)"
            placeholder="https://..."
            type="url"
            value={newAnn.link_url}
            onChange={(e) => setNewAnn({ ...newAnn, link_url: e.target.value })}
          />
          <Input
            label="Link Button Text (Optional)"
            placeholder="e.g. View Guidelines / Register Now"
            value={newAnn.link_text}
            onChange={(e) => setNewAnn({ ...newAnn, link_text: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-4">
            <Button variant="ghost" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={createLoading}>
              Publish Now
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AnnouncementsPage;

