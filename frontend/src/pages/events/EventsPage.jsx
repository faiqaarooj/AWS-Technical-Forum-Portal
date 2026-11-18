import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { eventsAPI } from '../../services/api';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import Input, { Textarea } from '../../components/common/Input';
import { Card } from '../../components/common/Card';
import { Modal, LoadingSpinner, EmptyState } from '../../components/common/StatCard';
import { Calendar, PlusCircle, Trash2, MapPin, ExternalLink, Clock } from 'lucide-react';
import toast from 'react-hot-toast';

export const EventsPage = () => {
  const { isAdmin } = useAuth();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  // Create Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [eventForm, setEventForm] = useState({
    title: '',
    description: '',
    starts_at: '',
    ends_at: '',
    venue_or_link: '',
    registration_url: '',
  });

  const fetchEvents = async () => {
    setLoading(true);
    try {
      const res = await eventsAPI.list();
      setEvents(res.data || []);
    } catch {
      toast.error('Failed to load events');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEvents();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setCreateLoading(true);
    try {
      const payload = {
        title: eventForm.title,
        description: eventForm.description,
        starts_at: new Date(eventForm.starts_at).toISOString(),
        ends_at: eventForm.ends_at ? new Date(eventForm.ends_at).toISOString() : null,
        venue_or_link: eventForm.venue_or_link,
        registration_url: eventForm.registration_url || null,
      };
      await eventsAPI.create(payload);
      toast.success('Event scheduled successfully');
      setIsCreateOpen(false);
      setEventForm({
        title: '',
        description: '',
        starts_at: '',
        ends_at: '',
        venue_or_link: '',
        registration_url: '',
      });
      fetchEvents();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to schedule event');
    } finally {
      setCreateLoading(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this event?')) return;
    try {
      await eventsAPI.delete(id);
      toast.success('Event deleted');
      fetchEvents();
    } catch {
      toast.error('Failed to delete event');
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title="Events & Builder Workshops"
        subtitle={!isAdmin ? 'Chapter technical forums, hands-on cloud labs, and hackathons' : undefined}
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl w-full">
        {isAdmin && (
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="font-['Manrope'] text-2xl md:text-[30px] font-extrabold tracking-[-0.03em] text-[#172B24] leading-tight">
                Events &amp; Workshops
              </h1>
              <p className="mt-1 text-xs text-[#64756B]">
                Schedule technical forums, hands-on cloud labs, and community workshops.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              icon={PlusCircle}
              onClick={() => setIsCreateOpen(true)}
            >
              Schedule Event
            </Button>
          </div>
        )}
        {loading ? (
          <LoadingSpinner text="Loading events..." />
        ) : events.length === 0 ? (
          <EmptyState
            title="No upcoming events"
            message="No events or workshops have been scheduled yet."
            icon={Calendar}
            action={
              isAdmin ? (
                <Button variant="primary" size="sm" onClick={() => setIsCreateOpen(true)}>
                  Schedule First Workshop
                </Button>
              ) : null
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {events.map((ev) => (
              <Card key={ev.id} className="hover:border-[var(--border-accent)] flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-bold text-[var(--text-primary)]">{ev.title}</h3>
                    {isAdmin && (
                      <button
                        onClick={() => handleDelete(ev.id)}
                        className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded-lg transition-colors"
                        title="Delete event"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{ev.description}</p>

                  <div className="space-y-1.5 text-xs text-[var(--text-secondary)] pt-2 border-t border-[var(--border-subtle)]">
                    <div className="flex items-center gap-2 font-semibold text-[var(--color-accent-text)]">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{new Date(ev.starts_at).toLocaleString()}</span>
                    </div>
                    <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                      <MapPin className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      <span>{ev.venue_or_link}</span>
                    </div>
                  </div>
                </div>

                {ev.registration_url && (
                  <div className="pt-4 mt-4 border-t border-[var(--border-subtle)]">
                    <a
                      href={ev.registration_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--color-accent-text)] hover:text-[var(--color-accent-hover)] hover:underline"
                    >
                      <span>Join or Register for Event</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Schedule Event Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Schedule Builder Event"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Event Title *"
            placeholder="e.g. AWS Generative AI Hackathon"
            value={eventForm.title}
            onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })}
            required
          />
          <Textarea
            label="Description *"
            placeholder="Event objectives, agenda, speakers, prerequisites..."
            rows={4}
            value={eventForm.description}
            onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Start Date & Time *"
              type="datetime-local"
              value={eventForm.starts_at}
              onChange={(e) => setEventForm({ ...eventForm, starts_at: e.target.value })}
              required
            />
            <Input
              label="End Date & Time"
              type="datetime-local"
              value={eventForm.ends_at}
              onChange={(e) => setEventForm({ ...eventForm, ends_at: e.target.value })}
            />
          </div>
          <Input
            label="Venue / Meeting Link *"
            placeholder="e.g. CS Lab 3 or https://meet.google.com/xyz"
            value={eventForm.venue_or_link}
            onChange={(e) => setEventForm({ ...eventForm, venue_or_link: e.target.value })}
            required
          />
          <Input
            label="Registration URL (Optional)"
            type="url"
            placeholder="https://forms.gle/xyz"
            value={eventForm.registration_url}
            onChange={(e) => setEventForm({ ...eventForm, registration_url: e.target.value })}
          />

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="ghost" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={createLoading}>
              Schedule Event
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default EventsPage;

