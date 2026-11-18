import React, { useState, useEffect } from 'react';
import { teamsAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import Input, { Textarea } from '../../components/common/Input';
import { Card, CardHeader } from '../../components/common/Card';
import { Modal, LoadingSpinner, EmptyState } from '../../components/common/StatCard';
import UserAvatar from '../../components/common/UserAvatar';
import {
  Layers,
  PlusCircle,
  Users,
  Shield,
  Trash2,
  UserPlus,
  ArrowRight,
} from 'lucide-react';
import toast from 'react-hot-toast';

export const TeamsListPage = () => {
  const { isAdmin } = useAuth();
  const [teams, setTeams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTeam, setSelectedTeam] = useState(null);
  const [teamDetail, setTeamDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Create Team Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [newTeam, setNewTeam] = useState({ name: '', description: '' });

  const fetchTeams = async () => {
    setLoading(true);
    try {
      const res = await teamsAPI.list();
      setTeams(res.data || []);
    } catch {
      toast.error('Failed to load teams');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTeams();
  }, []);

  const handleSelectTeam = async (team) => {
    setSelectedTeam(team);
    setDetailLoading(true);
    try {
      const res = await teamsAPI.get(team.id);
      setTeamDetail(res.data);
    } catch {
      toast.error('Failed to fetch team details');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCreateTeam = async (e) => {
    e.preventDefault();
    setCreateLoading(true);
    try {
      await teamsAPI.create(newTeam);
      toast.success('Team created successfully');
      setIsCreateOpen(false);
      setNewTeam({ name: '', description: '' });
      fetchTeams();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to create team');
    } finally {
      setCreateLoading(false);
    }
  };

  const handleRemoveMember = async (profileId) => {
    if (!selectedTeam) return;
    try {
      await teamsAPI.removeMember(selectedTeam.id, profileId);
      toast.success('Member removed from team');
      handleSelectTeam(selectedTeam);
      fetchTeams();
    } catch {
      toast.error('Failed to remove member');
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title="Teams & Builder Groups"
        subtitle={
          isAdmin
            ? 'Manage student builder divisions, track leaders, and organize functional units'
            : 'View community builder divisions and your assigned team'
        }
        actions={
          isAdmin ? (
            <Button
              variant="primary"
              size="sm"
              icon={PlusCircle}
              onClick={() => setIsCreateOpen(true)}
            >
              Create Team
            </Button>
          ) : null
        }
      />

      <div className="p-4 sm:p-6 lg:p-8 space-y-8 max-w-7xl">
        {loading ? (
          <LoadingSpinner text="Loading community teams..." />
        ) : teams.length === 0 ? (
          <EmptyState
            title="No teams created yet"
            message={
              isAdmin
                ? 'Create functional groups like Cloud Architecture, DevOps, or Web Development.'
                : 'Teams will appear here once configured by community administrators.'
            }
            icon={Layers}
            action={
              isAdmin ? (
                <Button variant="primary" size="sm" onClick={() => setIsCreateOpen(true)}>
                  Create First Team
                </Button>
              ) : null
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {teams.map((t) => (
              <Card
                key={t.id}
                hover
                onClick={() => handleSelectTeam(t)}
                className="flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="p-2.5 rounded-xl bg-[#E2F2E8] border border-[#2F8052]/30 text-[#2F8052]">
                      <Layers className="w-5 h-5" />
                    </div>
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#F7FAF8] text-[#64756B] border border-[#E5EBE7] flex items-center gap-1">
                      <Users className="w-3 h-3" />
                      {t.member_count} Members
                    </span>
                  </div>

                  <h3 className="text-base font-bold text-[#172B24] mb-1">{t.name}</h3>
                  <p className="text-xs text-[#64756B] line-clamp-2 leading-relaxed">
                    {t.description || 'No description provided.'}
                  </p>
                </div>

                <div className="mt-5 pt-3 border-t border-[#E5EBE7] flex items-center justify-between text-xs text-[#64756B]">
                  <span className="flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-[#2F8052]" />
                    Lead: {t.team_lead_name || 'None'}
                  </span>
                  <span className="text-[#2F8052] font-semibold flex items-center gap-1">
                    Details <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Team Details Modal */}
      <Modal
        isOpen={Boolean(selectedTeam)}
        onClose={() => {
          setSelectedTeam(null);
          setTeamDetail(null);
        }}
        title={selectedTeam?.name || 'Team Details'}
        maxWidth="max-w-2xl"
      >
        {detailLoading ? (
          <LoadingSpinner text="Fetching member list..." />
        ) : teamDetail ? (
          <div className="space-y-5">
            <p className="text-xs text-[#64756B] leading-relaxed">{teamDetail.description}</p>

            <div className="border-t border-[#E5EBE7] pt-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#64756B] mb-3">
                Team Members ({teamDetail.members?.length || 0})
              </h4>

              {teamDetail.members?.length > 0 ? (
                <div className="divide-y divide-[#E5EBE7] max-h-60 overflow-y-auto">
                  {teamDetail.members.map((m) => (
                    <div key={m.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2.5">
                        <UserAvatar
                          avatarUrl={m.avatar_url}
                          name={m.full_name || m.email}
                          size="sm"
                          shape="circle"
                          tone="accent"
                        />
                        <div>
                          <div className="font-semibold text-[#172B24]">{m.full_name}</div>
                          {isAdmin && (
                            <div className="text-[11px] text-[#64756B]">
                              {m.student_id} • {m.email}
                            </div>
                          )}
                        </div>
                      </div>
                      {isAdmin && (
                        <button
                          onClick={() => handleRemoveMember(m.id)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          title="Remove from team"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-[#666666]">
                  No members assigned to this team yet.
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Create Team Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Create New Team"
      >
        <form onSubmit={handleCreateTeam} className="space-y-4">
          <Input
            label="Team Name *"
            placeholder="e.g. Cloud Infrastructure"
            value={newTeam.name}
            onChange={(e) => setNewTeam({ ...newTeam, name: e.target.value })}
            required
          />
          <Textarea
            label="Description *"
            placeholder="Describe the mission and responsibilities of this team..."
            value={newTeam.description}
            onChange={(e) => setNewTeam({ ...newTeam, description: e.target.value })}
            required
          />

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="ghost" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={createLoading}>
              Save Team
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default TeamsListPage;

