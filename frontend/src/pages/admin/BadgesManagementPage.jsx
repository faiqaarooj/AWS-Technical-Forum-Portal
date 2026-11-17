import React, { useState, useEffect } from 'react';
import { badgesAPI, domainsAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import Input, { Textarea, Select } from '../../components/common/Input';
import { Card, CardHeader } from '../../components/common/Card';
import { Modal, LoadingSpinner } from '../../components/common/StatCard';
import UserAvatar from '../../components/common/UserAvatar';
import {
  Award,
  CheckCircle2,
  Clock,
  Sparkles,
  ExternalLink,
  RotateCcw,
  AlertTriangle,
  Star,
  Users,
  ShieldCheck,
  Palette,
  Send,
  Globe,
  Cloud,
  Terminal,
} from 'lucide-react';
import toast from 'react-hot-toast';

export const BadgesManagementPage = () => {
  const { currentDomain, domains, selectDomain } = useDomain();
  const { isAdmin, isSuperAdmin } = useAuth();

  const [activeTab, setActiveTab] = useState('week1'); // 'week1' | 'outstanding' | 'directory'
  const [eligibilityData, setEligibilityData] = useState(null);
  const [allBadges, setAllBadges] = useState([]);
  const [loading, setLoading] = useState(true);

  // Award Modal
  const [awardModalStudent, setAwardModalStudent] = useState(null);
  const [selectedBadgeCode, setSelectedBadgeCode] = useState('week1_completion');
  const [canvaUrl, setCanvaUrl] = useState('');
  const [awardNotes, setAwardNotes] = useState('');
  const [awardLoading, setAwardLoading] = useState(false);

  // Revoke Modal
  const [revokeModalBadge, setRevokeModalBadge] = useState(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeLoading, setRevokeLoading] = useState(false);

  const fetchEligibility = async () => {
    if (!currentDomain) return;
    setLoading(true);
    try {
      const res = await badgesAPI.getEligible(currentDomain.id);
      setEligibilityData(res.data);
    } catch (err) {
      toast.error('Failed to load student badge eligibility');
    } finally {
      setLoading(false);
    }
  };

  const fetchBadges = async () => {
    try {
      const res = await badgesAPI.list({ domain_id: currentDomain?.id || undefined });
      setAllBadges(res.data.items || []);
    } catch {
      console.error('Failed to load badges catalog');
    }
  };

  useEffect(() => {
    fetchEligibility();
    fetchBadges();
  }, [currentDomain]);

  const handleOpenAward = (student, badgeCode = 'week1_completion') => {
    setAwardModalStudent(student);
    setSelectedBadgeCode(badgeCode);
    setCanvaUrl('');
    setAwardNotes('');
  };

  const handleAwardBadge = async (e) => {
    e.preventDefault();
    if (!awardModalStudent || !currentDomain) return;

    setAwardLoading(true);
    try {
      await badgesAPI.award({
        user_id: awardModalStudent.user_id,
        badge_code: selectedBadgeCode,
        domain_id: currentDomain.id,
        canva_export_url: canvaUrl || undefined,
        notes: awardNotes || undefined,
      });

      toast.success(`Badge awarded to ${awardModalStudent.email}! Email notification dispatched.`);
      setAwardModalStudent(null);
      fetchEligibility();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to award badge');
    } finally {
      setAwardLoading(false);
    }
  };

  const handleRevokeBadge = async (e) => {
    e.preventDefault();
    if (!revokeModalBadge) return;
    if (!revokeReason.trim()) {
      toast.error('Please enter a justification reason for revoking this badge');
      return;
    }

    setRevokeLoading(true);
    try {
      await badgesAPI.revoke(revokeModalBadge.id, { reason: revokeReason });
      toast.success('Badge successfully revoked and audit recorded');
      setRevokeModalBadge(null);
      setRevokeReason('');
      fetchEligibility();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to revoke badge');
    } finally {
      setRevokeLoading(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-screen">
      <TopBar
        title="Week 1 Achievements & Badges Desk"
        subtitle="Evaluate completion criteria, award official community badges, and attach Canva template rewards."
        actions={
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#94a3b8] font-medium hidden sm:inline">Workspace:</span>
            <select
              value={currentDomain?.id || ''}
              onChange={(e) => {
                const dom = domains.find((d) => d.id === Number(e.target.value));
                if (dom) selectDomain(dom);
              }}
              className="bg-white border border-[#E5EBE7] text-xs font-semibold text-[#172B24] rounded-lg px-3 py-1.5 focus:outline-none focus:border-[#2F8052]"
            >
              {domains.map((dom) => (
                <option key={dom.id} value={dom.id}>
                  {dom.name} Track
                </option>
              ))}
            </select>
          </div>
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl">
        {/* Metric Overview Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-color)]">
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Total Enrolled</span>
              <Users className="w-4 h-4 text-blue-400" />
            </div>
            <div className="text-2xl font-bold text-[var(--text-primary)] mt-2">
              {eligibilityData?.total_students || 0}
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] mt-1">Students in {currentDomain?.name}</p>
          </div>

          <div className="p-4 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-color)]">
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Week 1 Eligible</span>
              <Sparkles className="w-4 h-4 text-[#2F8052]" />
            </div>
            <div className="text-2xl font-bold text-[#2F8052] mt-2">
              {eligibilityData?.eligible_count || 0}
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] mt-1">Completed & approved all mandatory work</p>
          </div>

          <div className="p-4 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-color)]">
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>Badges Awarded</span>
              <Award className="w-4 h-4 text-[#2F8052]" />
            </div>
            <div className="text-2xl font-bold text-[#2F8052] mt-2">
              {eligibilityData?.eligible_students?.filter((s) => s.already_awarded)?.length || 0}
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] mt-1">Officially verified on public registry</p>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 border-b border-[#E5EBE7] pb-1">
          <button
            onClick={() => setActiveTab('week1')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center gap-2 ${
              activeTab === 'week1'
                ? 'bg-[#2F8052] text-white shadow-xs font-bold'
                : 'text-[#172B24] hover:bg-[#E2F2E8]'
            }`}
          >
            <Award className="w-3.5 h-3.5" />
            Week 1 Completion Badges
          </button>
          <button
            onClick={() => setActiveTab('outstanding')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center gap-2 ${
              activeTab === 'outstanding'
                ? 'bg-[#2F8052] text-white shadow-xs font-bold'
                : 'text-[#172B24] hover:bg-[#E2F2E8]'
            }`}
          >
            <Star className="w-3.5 h-3.5" />
            Special Recognitions (Five-Star / Outstanding)
          </button>
        </div>

        {/* Tab 1: Week 1 Completion */}
        {activeTab === 'week1' && (
          <Card className="overflow-hidden">
            <CardHeader
              title="Week 1 Completion Eligibility Roster"
              subtitle="Eligibility strictly requires all mandatory Week 1 practical challenges to be approved by a Domain Admin."
            />

            {loading ? (
              <div className="p-12 flex justify-center">
                <LoadingSpinner text="Computing eligibility matrix..." />
              </div>
            ) : !eligibilityData?.eligible_students?.length && !eligibilityData?.ineligible_students?.length ? (
              <div className="p-12 text-center text-[#94a3b8]">
                No students enrolled in this domain yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#E5EBE7] bg-[#F7FAF8] text-[#64756B] uppercase tracking-wider font-semibold">
                      <th className="py-3 px-4">Student</th>
                      <th className="py-3 px-4">Mandatory Challenges</th>
                      <th className="py-3 px-4">Eligibility Status</th>
                      <th className="py-3 px-4">Award Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5EBE7]">
                    {/* Eligible students first */}
                    {eligibilityData?.eligible_students?.map((s) => (
                      <tr key={s.user_id} className="hover:bg-[#F7FAF8] transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <UserAvatar
                              avatarUrl={s.avatar_url}
                              name={s.full_name || s.email}
                              size="sm"
                              shape="rounded"
                              tone="accent"
                            />
                            <div>
                              <div className="font-semibold text-[#172B24]">{s.email}</div>
                              <span className="text-[10px] text-[#64756B]">ID: #{s.user_id}</span>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#2F8052]">
                              {s.mandatory_approved} / {s.mandatory_total} Approved
                            </span>
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#2F8052]" />
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#E2F2E8] text-[#2F8052] border border-[#2F8052]/30">
                            Eligible for Badge
                          </span>
                        </td>

                        <td className="py-3.5 px-4">
                          {s.already_awarded ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2F8052]">
                                <Award className="w-3 h-3" />
                                Awarded
                              </span>
                              {s.existing_badge?.verification_id && (
                                <div className="text-[10px] text-[#64756B] font-mono">
                                  ID: {s.existing_badge.verification_id}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#64756B] italic">Awaiting Award</span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          {s.already_awarded ? (
                            <div className="flex items-center justify-end gap-2">
                              {s.existing_badge?.canva_export_url && (
                                <a
                                  href={s.existing_badge.canva_export_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-xs text-[#2F8052] hover:underline flex items-center gap-1 font-semibold"
                                >
                                  Canva
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setRevokeModalBadge(s.existing_badge)}
                                className="!p-1.5 text-rose-600 hover:text-rose-800 hover:bg-rose-50"
                                title="Revoke Badge with Reason"
                              >
                                Revoke
                              </Button>
                            </div>
                          ) : (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleOpenAward(s, 'week1_completion')}
                            >
                              Award Week 1 Badge
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}

                    {/* Ineligible students */}
                    {eligibilityData?.ineligible_students?.map((s) => (
                      <tr key={s.user_id} className="opacity-60 hover:opacity-90 transition-opacity">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <UserAvatar
                              avatarUrl={s.avatar_url}
                              name={s.full_name || s.email}
                              size="sm"
                              shape="rounded"
                              tone="subtle"
                            />
                            <div>
                              <div className="font-semibold text-[#172B24]">{s.email}</div>
                              <span className="text-[10px] text-[#64756B]">ID: #{s.user_id}</span>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-[#64756B]">
                          {s.mandatory_approved} / {s.mandatory_total} Approved
                        </td>

                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#F7FAF8] text-[#64756B] border border-[#E5EBE7]">
                            Requirements Pending
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-[#64756B] text-[11px]">Not Eligible</td>

                        <td className="py-3.5 px-4 text-right">
                          <span className="text-[11px] text-[#64756B] italic">
                            Requires {s.mandatory_total - s.mandatory_approved} more approval
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        {/* Tab 2: Special Recognitions */}
        {activeTab === 'outstanding' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-5 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-color)] flex flex-col justify-between">
                <div>
                  <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[#f4c453] flex items-center justify-center mb-3">
                    <Star className="w-5 h-5 fill-[#f4c453]" />
                  </div>
                  <h4 className="text-sm font-bold text-[var(--text-primary)]">Five-Star Project</h4>
                  <p className="text-xs text-[var(--text-secondary)] mt-1.5 leading-relaxed">
                    Awarded to students whose deliverables demonstrated flawless code architecture, thorough documentation, and zero technical debt.
                  </p>
                </div>
                <div className="mt-4 pt-3 border-t border-[var(--border-color)]">
                  <span className="text-[11px] text-[#f4c453] font-medium">Domain Track Honor</span>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-color)] flex flex-col justify-between">
                <div>
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-400 flex items-center justify-center mb-3">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <h4 className="text-sm font-bold text-[var(--text-primary)]">Outstanding Week 1</h4>
                  <p className="text-xs text-[var(--text-secondary)] mt-1.5 leading-relaxed">
                    Recognizes outstanding technical leadership, proactive community support, and rapid turnaround on practical activities.
                  </p>
                </div>
                <div className="mt-4 pt-3 border-t border-[var(--border-color)]">
                  <span className="text-[11px] text-purple-400 font-medium">Domain Track Honor</span>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-color)] flex flex-col justify-between">
                <div>
                  <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-400 flex items-center justify-center mb-3">
                    <Award className="w-5 h-5" />
                  </div>
                  <h4 className="text-sm font-bold text-[var(--text-primary)]">Project Showcase</h4>
                  <p className="text-xs text-[var(--text-secondary)] mt-1.5 leading-relaxed">
                    Selected for presentation during the community weekly demo day and featured on the SBGL-LGU public social channels.
                  </p>
                </div>
                <div className="mt-4 pt-3 border-t border-[var(--border-color)]">
                  <span className="text-[11px] text-blue-400 font-medium">Community Spotlight</span>
                </div>
              </div>
            </div>

            <Card className="p-5">
              <h4 className="text-sm font-bold text-[var(--text-primary)] mb-2">Award Special Recognition to Student</h4>
              <p className="text-xs text-[var(--text-secondary)] mb-4">
                Select any enrolled student from {currentDomain?.name} to grant outstanding recognition, feedback, and custom Canva template reward.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {eligibilityData?.eligible_students?.concat(eligibilityData?.ineligible_students || []).map((s) => (
                  <div
                    key={s.user_id}
                    className="p-3 rounded-xl bg-black/20 border border-[#1f2d48] flex items-center justify-between"
                  >
                    <div className="overflow-hidden">
                      <div className="font-semibold text-xs text-white truncate">{s.email}</div>
                      <div className="text-[10px] text-[#64748b]">ID: #{s.user_id}</div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleOpenAward(s, 'five_star_project')}
                      className="text-xs text-[#f4c453] hover:bg-[#f4c453]/10"
                    >
                      Recognize
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </div>

      {/* Award Badge Modal */}
      <Modal
        isOpen={Boolean(awardModalStudent)}
        onClose={() => setAwardModalStudent(null)}
        title={`Award Achievement Badge — ${awardModalStudent?.email}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAwardBadge} className="space-y-4">
          <Select
            label="Achievement Badge Type *"
            value={selectedBadgeCode}
            onChange={(e) => setSelectedBadgeCode(e.target.value)}
            options={[
              { label: 'Week 1 Completion Badge', value: 'week1_completion' },
              { label: 'Five-Star Project Recognition', value: 'five_star_project' },
              { label: 'Outstanding Week 1 Performer', value: 'outstanding_week1' },
              { label: 'Project Showcase Spotlight', value: 'project_showcase' },
            ]}
          />

          <div>
            <label className="block text-xs font-semibold text-[#b5b5b5] mb-1">
              Canva Reward Template Link (Optional)
            </label>
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-[#E2F2E8] border border-[#E5EBE7] text-[#2F8052]">
                <Palette className="w-4 h-4" />
              </div>
              <input
                type="url"
                placeholder="https://www.canva.com/design/.../view"
                value={canvaUrl}
                onChange={(e) => setCanvaUrl(e.target.value)}
                className="w-full text-xs bg-[#F7FAF8] border border-[#E5EBE7] rounded-xl px-3 py-2 text-[#172B24] focus:outline-none focus:border-[#2F8052]"
              />
            </div>
            <p className="text-[10px] text-[#94a3b8] mt-1">
              Students will click this link from their email and dashboard to drop in their photo and download their personalized reward card!
            </p>
          </div>

          <Textarea
            label="Evaluation Feedback / Congratulatory Note"
            placeholder="State specific accomplishments, clean code architecture, or community contributions..."
            rows={3}
            value={awardNotes}
            onChange={(e) => setAwardNotes(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-3">
            <Button variant="ghost" onClick={() => setAwardModalStudent(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={awardLoading}
            >
              Confirm Award & Notify Student
            </Button>
          </div>
        </form>
      </Modal>

      {/* Revoke Badge Confirmation Modal */}
      <Modal
        isOpen={Boolean(revokeModalBadge)}
        onClose={() => setRevokeModalBadge(null)}
        title="Revoke Community Badge"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleRevokeBadge} className="space-y-4">
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-3 text-rose-400">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="text-xs">
              <p className="font-semibold">Caution: Revoking an Awarded Badge</p>
              <p className="text-[#94a3b8] mt-0.5">
                This will immediately invalidate the verification identifier on the public registry. A recorded justification reason is mandatory for audit compliance.
              </p>
            </div>
          </div>

          <Textarea
            label="Revocation Reason *"
            placeholder="e.g. Awarded in error before final review submission was verified..."
            rows={3}
            value={revokeReason}
            onChange={(e) => setRevokeReason(e.target.value)}
            required
          />

          <div className="flex justify-end gap-2 pt-3">
            <Button variant="ghost" onClick={() => setRevokeModalBadge(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={revokeLoading}
              className="!bg-rose-500 !text-white font-semibold hover:!bg-rose-600"
            >
              Revoke Badge
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default BadgesManagementPage;

