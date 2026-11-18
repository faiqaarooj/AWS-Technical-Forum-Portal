import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminsAPI, domainsAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import TopBar from '../../components/layout/TopBar';
import Button from '../../components/common/Button';
import Input, { Select } from '../../components/common/Input';
import { Card, CardHeader } from '../../components/common/Card';
import { Modal, LoadingSpinner } from '../../components/common/StatCard';
import UserAvatar from '../../components/common/UserAvatar';
import {
  ShieldCheck,
  UserPlus,
  Copy,
  Check,
  Globe,
  Cloud,
  Terminal,
  Layers,
  AlertTriangle,
  Trash2,
  Power,
  KeyRound,
  ExternalLink,
  Shield,
  Clock,
  Palette,
} from 'lucide-react';
import toast from 'react-hot-toast';

export const AdminManagementPage = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [domainsList, setDomainsList] = useState([]);

  // Create Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState('domain_admin');
  const [selectedDomains, setSelectedDomains] = useState([1]);
  const [customPassword, setCustomPassword] = useState('');

  // Result Modal (Setup credentials)
  const [createdResult, setCreatedResult] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedPass, setCopiedPass] = useState(false);

  // Edit / Status Modal
  const [editAdmin, setEditAdmin] = useState(null);
  const [editRole, setEditRole] = useState('domain_admin');
  const [editDomains, setEditDomains] = useState([]);
  const [editLoading, setEditLoading] = useState(false);

  const fetchAdmins = async () => {
    setLoading(true);
    try {
      const res = await adminsAPI.list();
      setAdmins(res.data.items || []);
    } catch (err) {
      toast.error('Failed to load administrator accounts');
    } finally {
      setLoading(false);
    }
  };

  const fetchDomains = async () => {
    try {
      const res = await domainsAPI.list();
      setDomainsList(res.data.items || res.data || []);
    } catch {
      console.error('Failed to load domains');
    }
  };

  useEffect(() => {
    fetchAdmins();
    fetchDomains();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newEmail) {
      toast.error('Please enter an administrator email address');
      return;
    }

    setCreateLoading(true);
    try {
      const res = await adminsAPI.create({
        email: newEmail,
        role: newRole,
        domain_ids: newRole === 'domain_admin' ? selectedDomains : [],
        initial_password: customPassword || undefined,
      });

      toast.success(`Admin ${res.data.email} provisioned successfully!`);
      setCreatedResult(res.data);
      setIsCreateOpen(false);
      setNewEmail('');
      setCustomPassword('');
      fetchAdmins();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to create administrator');
    } finally {
      setCreateLoading(false);
    }
  };

  const handleToggleStatus = async (admin) => {
    const nextStatus = admin.account_status === 'active' ? 'disabled' : 'active';
    try {
      await adminsAPI.update(admin.id, { account_status: nextStatus });
      toast.success(`Account status updated to ${nextStatus}`);
      fetchAdmins();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update account status');
    }
  };

  const handleDelete = async (admin) => {
    if (!window.confirm(`Are you sure you want to revoke and delete administrator ${admin.email}?`)) {
      return;
    }
    try {
      await adminsAPI.delete(admin.id);
      toast.success(`Administrator ${admin.email} revoked.`);
      fetchAdmins();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to delete administrator');
    }
  };

  const handleOpenEdit = (admin) => {
    setEditAdmin(admin);
    setEditRole(admin.role);
    setEditDomains(admin.domain_ids || []);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editAdmin) return;
    setEditLoading(true);
    try {
      await adminsAPI.update(editAdmin.id, {
        role: editRole,
        domain_ids: editRole === 'domain_admin' ? editDomains : [],
      });
      toast.success('Administrator permissions updated');
      setEditAdmin(null);
      fetchAdmins();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update administrator');
    } finally {
      setEditLoading(false);
    }
  };

  const copyToClipboard = (text, type) => {
    navigator.clipboard.writeText(text);
    if (type === 'link') {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
      toast.success('Setup link copied to clipboard!');
    } else {
      setCopiedPass(true);
      setTimeout(() => setCopiedPass(false), 2000);
      toast.success('Password copied to clipboard!');
    }
  };

  const getDomainIcon = (code) => {
    switch (code) {
      case 'web':
        return <Globe className="w-3.5 h-3.5 text-blue-400" />;
      case 'cloud':
        return <Cloud className="w-3.5 h-3.5 text-amber-400" />;
      case 'devops':
        return <Terminal className="w-3.5 h-3.5 text-emerald-400" />;
      default:
        return <Layers className="w-3.5 h-3.5 text-indigo-400" />;
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-screen">
      <TopBar title="Admin Team & Roles" />

      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl w-full">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-['Manrope'] text-2xl md:text-[30px] font-extrabold tracking-[-0.03em] text-[#172B24] leading-tight">
              Admin Team &amp; Roles
            </h1>
            <p className="mt-1 text-xs text-[#64756B]">
              Manage community administrators, assign technical domains, and provision role-scoped accounts.
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            icon={UserPlus}
            onClick={() => setIsCreateOpen(true)}
          >
            Invite Administrator
          </Button>
        </div>
        {/* Info Banner */}
        <div className="p-4 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-color)] flex items-start gap-3">
          <div className="p-2 rounded-xl bg-[#E2F2E8] border border-[#2F8052]/30 text-[#2F8052] shrink-0 mt-0.5">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Super Admin Authority</h3>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              Super Admins have universal authority over all learning tracks and administrative accounts. Domain Admins only possess management and evaluation authority within their assigned domain (Web Development, Cloud Computing, or DevOps).
            </p>
          </div>
        </div>

        {/* Admins Table */}
        <Card className="overflow-hidden">
          <CardHeader
            title="Administrator Accounts"
            subtitle={`${admins.length} total administrators registered in SBGL-LGU Hub`}
          />

          {loading ? (
            <div className="p-12 flex justify-center">
              <LoadingSpinner text="Loading admin directory..." />
            </div>
          ) : admins.length === 0 ? (
            <div className="p-12 text-center text-[#94a3b8]">No administrators found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#E5EBE7] bg-[#F4F8F5] text-[#64756B] uppercase tracking-wider font-semibold">
                    <th className="py-3 px-4">Administrator</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Assigned Domains</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Last Login</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5EBE7]">
                  {admins.map((adm) => (
                    <tr key={adm.id} className="hover:bg-[#F7FAF8] transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <UserAvatar
                            avatarUrl={adm.avatar_url}
                            name={adm.email}
                            size="sm"
                            shape="rounded"
                            tone="brand"
                          />
                          <div>
                            <div className="font-semibold text-[#172B24] flex items-center gap-2">
                              <span>{adm.email}</span>
                              {adm.is_self && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                                  You
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-[#64756B]">ID: #{adm.id}</span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        {adm.role === 'super_admin' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                            <Shield className="w-3 h-3" />
                            Super Admin
                          </span>
                        ) : adm.role === 'main_admin' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <ShieldCheck className="w-3 h-3" />
                            Main Admin
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                            <ShieldCheck className="w-3 h-3" />
                            Domain Admin
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        {adm.role === 'super_admin' || adm.role === 'main_admin' ? (
                          <span className="text-[11px] font-medium text-[#64756B] italic">
                            All Workspaces (Global)
                          </span>
                        ) : adm.assigned_domains?.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {adm.assigned_domains.map((dom) => (
                              <span
                                key={dom.id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E2F2E8] border border-[#E5EBE7] text-[#172B24] text-[11px] font-semibold"
                              >
                                {getDomainIcon(dom.code)}
                                {dom.name}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#64756B]">Unassigned</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        {adm.account_status === 'active' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            Disabled
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-[#64756B]">
                        {adm.last_login ? (
                          <div className="flex items-center gap-1 text-[11px]">
                            <Clock className="w-3 h-3 text-[#64756B]" />
                            {new Date(adm.last_login).toLocaleDateString()}
                          </div>
                        ) : (
                          <span className="text-[#64756B] text-[11px]">Never logged in</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="!p-1.5 text-[#172B24] hover:bg-[#F4F8F5]"
                            onClick={() => handleOpenEdit(adm)}
                            title="Edit permissions"
                          >
                            Edit
                          </Button>

                          {!adm.is_self && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                className={`!p-1.5 ${
                                  adm.account_status === 'active'
                                    ? 'text-amber-600 hover:bg-amber-50'
                                    : 'text-[#2F8052] hover:bg-[#E2F2E8]'
                                }`}
                                onClick={() => handleToggleStatus(adm)}
                                title={adm.account_status === 'active' ? 'Deactivate Account' : 'Activate Account'}
                              >
                                <Power className="w-3.5 h-3.5" />
                              </Button>

                              <Button
                                variant="ghost"
                                size="sm"
                                className="!p-1.5 text-rose-600 hover:bg-rose-50"
                                onClick={() => handleDelete(adm)}
                                title="Revoke Admin Access"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* Invite Admin Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Invite / Provision Administrator"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Administrator Email *"
            type="email"
            placeholder="admin.name@sbgl.lgu.edu.pk"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            required
          />

          <Select
            label="Administrative Role *"
            value={newRole}
            onChange={(e) => setNewRole(e.target.value)}
            options={[
              { label: 'Domain Administrator (Assigned Track Only)', value: 'domain_admin' },
              { label: 'Main Administrator (Community-Wide Ops)', value: 'main_admin' },
              { label: 'Super Administrator (Universal Authority)', value: 'super_admin' },
            ]}
          />

          {newRole === 'domain_admin' && (
            <div>
              <label className="block text-xs font-semibold text-[#172B24] mb-2">
                Assign Technical Domains *
              </label>
              <div className="space-y-2 bg-[#F7FAF8] p-3 rounded-xl border border-[#E5EBE7]">
                {domainsList.map((dom) => {
                  const checked = selectedDomains.includes(dom.id);
                  return (
                    <label
                      key={dom.id}
                      className="flex items-center gap-2.5 text-xs text-[#172B24] cursor-pointer hover:text-[#2F8052] transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          if (checked) {
                            setSelectedDomains(selectedDomains.filter((id) => id !== dom.id));
                          } else {
                            setSelectedDomains([...selectedDomains, dom.id]);
                          }
                        }}
                        className="rounded border-[#C8D6CD] text-[#2F8052] focus:ring-0"
                      />
                      <span className="flex items-center gap-1.5">
                        {getDomainIcon(dom.code)}
                        {dom.name}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <Input
            label="Initial Password (Optional)"
            type="text"
            placeholder="Auto-generated secure password if blank"
            value={customPassword}
            onChange={(e) => setCustomPassword(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="ghost" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={createLoading}
            >
              Generate Instant Setup Link
            </Button>
          </div>
        </form>
      </Modal>

      {/* Instant Setup Credentials Result Modal */}
      <Modal
        isOpen={Boolean(createdResult)}
        onClose={() => setCreatedResult(null)}
        title="Administrator Provisioned Successfully"
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-[#E2F2E8]/70 border border-[#2F8052]/30 flex items-center gap-3 text-[#2F8052]">
            <ShieldCheck className="w-5 h-5 shrink-0" />
            <div className="text-xs text-[#172B24]">
              <span className="font-semibold text-[#172B24]">{createdResult?.email}</span> has been provisioned as{' '}
              <span className="font-semibold text-[#172B24] capitalize">{createdResult?.role?.replace('_', ' ')}</span>.
            </div>
          </div>

          <div className="space-y-3 bg-[#F7FAF8] p-4 rounded-xl border border-[#E5EBE7]">
            <div>
              <label className="block text-xs font-bold text-[#172B24] mb-1">
                1-Click Account Setup & Activation Link
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={createdResult?.setup_link || ''}
                  className="w-full text-xs bg-[#F7FAF8] border border-[#E5EBE7] rounded-xl px-3 py-2 text-[#172B24] font-mono truncate"
                />
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => copyToClipboard(createdResult?.setup_link || '', 'link')}
                  className="shrink-0"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </Button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#172B24] mb-1">
                Activation Code
              </label>
              <div className="font-mono text-sm font-bold text-[#2F8052] bg-[#E2F2E8] border border-[#2F8052]/30 rounded-xl px-3 py-1.5 inline-block tracking-wider">
                {createdResult?.activation_code}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#172B24] mb-1">
                Temporary Password
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={createdResult?.initial_password || ''}
                  className="w-full text-xs bg-[#F7FAF8] border border-[#E5EBE7] rounded-xl px-3 py-2 text-[#172B24] font-mono"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => copyToClipboard(createdResult?.initial_password || '', 'pass')}
                  className="shrink-0 text-[#172B24]"
                >
                  {copiedPass ? <Check className="w-3.5 h-3.5 text-[#2F8052]" /> : <Copy className="w-3.5 h-3.5" />}
                </Button>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-[#94a3b8] leading-relaxed">
            Copy the 1-click link above and share it with the administrator via WhatsApp, Discord, or Email. They will be directed to set their permanent password and activate their session instantly.
          </p>

          <div className="flex justify-end pt-2">
            <Button
              variant="primary"
              onClick={() => setCreatedResult(null)}
            >
              Done & Close
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit Admin Modal */}
      <Modal
        isOpen={Boolean(editAdmin)}
        onClose={() => setEditAdmin(null)}
        title={`Edit Permissions — ${editAdmin?.email}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <Select
            label="Administrative Role"
            value={editRole}
            onChange={(e) => setEditRole(e.target.value)}
            options={[
              { label: 'Domain Administrator (Assigned Track Only)', value: 'domain_admin' },
              { label: 'Main Administrator (Community-Wide Ops)', value: 'main_admin' },
              { label: 'Super Administrator (Universal Authority)', value: 'super_admin' },
            ]}
          />

          {editRole === 'domain_admin' && (
            <div>
              <label className="block text-xs font-semibold text-[#172B24] mb-2">
                Assigned Technical Domains
              </label>
              <div className="space-y-2 bg-[#F7FAF8] p-3 rounded-xl border border-[#E5EBE7]">
                {domainsList.map((dom) => {
                  const checked = editDomains.includes(dom.id);
                  return (
                    <label
                      key={dom.id}
                      className="flex items-center gap-2.5 text-xs text-[#172B24] cursor-pointer hover:text-[#2F8052] transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          if (checked) {
                            setEditDomains(editDomains.filter((id) => id !== dom.id));
                          } else {
                            setEditDomains([...editDomains, dom.id]);
                          }
                        }}
                        className="rounded border-[#C8D6CD] text-[#2F8052] focus:ring-0"
                      />
                      <span className="flex items-center gap-1.5">
                        {getDomainIcon(dom.code)}
                        {dom.name}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="ghost" onClick={() => setEditAdmin(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={editLoading}
            >
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AdminManagementPage;

