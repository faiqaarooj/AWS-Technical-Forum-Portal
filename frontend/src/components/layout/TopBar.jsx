import React, { useState, useEffect } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import { authAPI } from '../../services/api';
import { Menu, Save, Lock, Mail } from 'lucide-react';
import UserAvatar from '../common/UserAvatar';
import ProfileAvatarEditor from '../common/ProfileAvatarEditor';
import Button from '../common/Button';
import { Modal } from '../common/StatCard';
import logoImg from '../../assets/logo.png';
import toast from 'react-hot-toast';

export const TopBar = ({ title, subtitle, actions, breadcrumb }) => {
  const { user, isAdmin, isSuperAdmin, isMainAdmin, isDomainAdmin, isGlobalAdmin, refreshUser } = useAuth();
  const { currentDomain, selectDomain, domains, allDomains } = useDomain();
  const outletContext = useOutletContext();
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [nameInput, setNameInput] = useState(user?.full_name || user?.profile?.full_name || '');
  const [savingName, setSavingName] = useState(false);

  // Super Admin Change Email state
  const [showEmailChange, setShowEmailChange] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);

  useEffect(() => {
    setNameInput(user?.full_name || user?.profile?.full_name || '');
  }, [user]);

  const handleSaveEmail = async (e) => {
    e.preventDefault();
    if (!newEmail.trim() || !currentPassword) {
      toast.error('New email and current password are required.');
      return;
    }
    try {
      setSavingEmail(true);
      const res = await authAPI.changeEmail({
        new_email: newEmail.trim(),
        current_password: currentPassword,
      });
      if (res.data?.access_token) {
        localStorage.setItem('hub_token', res.data.access_token);
      }
      toast.success('Super Admin email updated successfully.');
      setNewEmail('');
      setCurrentPassword('');
      setShowEmailChange(false);
      if (refreshUser) await refreshUser();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update email.');
    } finally {
      setSavingEmail(false);
    }
  };

  const handleSaveDisplayName = async (e) => {
    e.preventDefault();
    if (!nameInput.trim()) {
      toast.error('Display name cannot be empty.');
      return;
    }
    try {
      setSavingName(true);
      await authAPI.updateProfile({ full_name: nameInput.trim() });
      if (refreshUser) await refreshUser();
      toast.success('Display name updated across the portal.');
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update display name.');
    } finally {
      setSavingName(false);
    }
  };

  const domainOptions = isGlobalAdmin ? (allDomains.length > 0 ? allDomains : domains) : domains;

  const handleDomainChange = (e) => {
    const val = e.target.value;
    if (val === 'all') {
      selectDomain(null);
      return;
    }
    const found = domainOptions.find((d) => String(d.id) === String(val));
    if (found) selectDomain(found);
  };

  const displayName =
    user?.full_name ||
    user?.profile?.full_name ||
    user?.display_name ||
    (isAdmin ? 'Community Admin' : 'Student');

  const roleLabel = isSuperAdmin
    ? 'Super Admin'
    : isMainAdmin
      ? 'Main Admin'
      : isDomainAdmin
        ? 'Domain Admin'
        : 'Student';
  const crumbPrefix = isAdmin ? 'Admin Portal' : 'Student Portal';
  const defaultCrumb =
    isAdmin && currentDomain
      ? `${crumbPrefix} / ${currentDomain.name} / ${title || 'Workspace'}`
      : `${crumbPrefix} / ${title || 'Workspace'}`;
  const isUnassignedDomainAdmin = isDomainAdmin && domainOptions.length === 0;

  return (
    <header className="sticky top-0 z-30 flex h-[72px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-color)] bg-[var(--surface-card)]/95 px-4 backdrop-blur md:px-7 transition-colors">
      {/* Left: Mobile drawer + Breadcrumb & Title */}
      <div className="flex items-center gap-3 min-w-0">
        {outletContext?.onOpenMobileNav && (
          <div className="flex items-center gap-2 md:hidden">
            <button
              type="button"
              onClick={outletContext.onOpenMobileNav}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[var(--border-color)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
              aria-label="Open navigation drawer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <img src={logoImg} alt="Logo" className="w-6 h-6 object-contain" />
          </div>
        )}

        {!isAdmin && (
          <div className="min-w-0">
            <p className="mb-0 text-[10px] font-semibold text-[var(--text-muted)] truncate">
              {breadcrumb || defaultCrumb}
            </p>
            <strong className="block truncate font-['Manrope'] text-sm font-extrabold text-[var(--text-primary)]">
              {title}
            </strong>
            {subtitle && (
              <p className="hidden lg:block text-[10px] text-[var(--text-secondary)] truncate">
                {subtitle}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Right: Optional Actions (Student only) + Single Authoritative Domain Selector + User Chip */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        {!isAdmin && actions && <div className="flex items-center gap-1.5 sm:gap-2">{actions}</div>}

        {/* Domain Selector (strictly scoped by role; fail-closed badge for 0-domain Admin) */}
        {isUnassignedDomainAdmin ? (
          <div
            className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] font-bold text-amber-800"
            title="No domain workspace assigned to this Domain Admin account"
          >
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">No Assigned Domain</span>
            <span className="sm:hidden">No Domain</span>
          </div>
        ) : (
          domainOptions.length > 0 && (
            <label className="flex items-center gap-2 rounded-lg border border-[var(--input-border)] bg-[var(--surface-card)] px-2.5 py-2 transition-colors hover:border-[var(--border-accent)]">
              <span className="hidden text-[9px] font-bold uppercase tracking-wider text-[var(--text-muted)] sm:block">
                Domain
              </span>
              <select
                aria-label="Select technical domain"
                value={currentDomain ? String(currentDomain.id) : isGlobalAdmin ? 'all' : String(domainOptions[0].id)}
                onChange={handleDomainChange}
                className="max-w-[130px] sm:max-w-[175px] bg-transparent text-xs font-bold text-[var(--text-primary)] outline-none cursor-pointer"
              >
                {isGlobalAdmin && <option value="all">All Domains</option>}
                {domainOptions.map((dom) => (
                  <option
                    key={dom.id}
                    value={String(dom.id)}
                    className="bg-[var(--surface-card)] text-[var(--text-primary)]"
                  >
                    {dom.name}
                  </option>
                ))}
              </select>
            </label>
          )
        )}

        {/* User Profile Chip — Clickable for Profile & Picture Management */}
        <button
          type="button"
          onClick={() => setAvatarModalOpen(true)}
          title="Update profile & picture"
          className="flex items-center gap-2 border-l border-[var(--border-color)] pl-2.5 sm:pl-3 py-1 rounded-lg hover:bg-[var(--surface-hover)] pr-1.5 sm:pr-2 transition-colors text-left cursor-pointer"
        >
          <UserAvatar
            avatarUrl={user?.avatar_url || user?.profile?.avatar_url}
            name={displayName}
            size="md"
            shape="circle"
            tone="brand"
          />
          <div className="hidden md:block min-w-0">
            <strong className="block max-w-[130px] truncate text-[11px] font-bold text-[var(--text-primary)]">
              {displayName}
            </strong>
            <span className="block text-[9px] text-[var(--text-muted)]">{roleLabel}</span>
          </div>
        </button>
      </div>

      <Modal
        isOpen={avatarModalOpen}
        onClose={() => setAvatarModalOpen(false)}
        title="Profile & Picture"
        maxWidth="max-w-sm"
      >
        <div className="py-2 space-y-5">
          <p className="text-xs text-[var(--text-secondary)] text-center">
            Your display name and profile picture sync automatically across the Student and Admin portals.
          </p>
          <ProfileAvatarEditor
            displayName={displayName}
            size="2xl"
            shape="circle"
          />

          <form onSubmit={handleSaveDisplayName} className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
            <label className="grid gap-1.5 text-xs font-bold text-[var(--text-primary)]">
              Display Name
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Enter your display name"
                className="w-full min-h-10 rounded-xl border border-[var(--input-border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--color-accent)] focus:bg-[var(--surface-card)]"
              />
            </label>
            <div className="flex justify-end">
              <Button type="submit" variant="primary" size="sm" icon={Save} isLoading={savingName}>
                Save Name
              </Button>
            </div>
          </form>

          {isSuperAdmin && (
            <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-700 block">
                    Super Admin Email
                  </span>
                  <span className="text-xs text-[#52635A] truncate block max-w-[200px]" title={user?.email}>
                    {user?.email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEmailChange((p) => !p)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2F8052] hover:underline"
                >
                  <Mail className="w-3 h-3" />
                  {showEmailChange ? 'Close' : 'Change Email'}
                </button>
              </div>

              {showEmailChange && (
                <form onSubmit={handleSaveEmail} className="rounded-xl border border-rose-200 bg-rose-50/40 p-3 space-y-2.5">
                  <label className="grid gap-1 text-[11px] font-bold text-[#172B24]">
                    New Super Admin Email *
                    <input
                      type="email"
                      required
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="e.g. admin@community.org"
                      className="w-full h-8 rounded-lg border border-[#D7E2DB] bg-white px-2.5 text-xs text-[#172B24] outline-none focus:border-rose-500"
                    />
                  </label>
                  <label className="grid gap-1 text-[11px] font-bold text-[#172B24]">
                    Current Password (Confirm Identity) *
                    <input
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      className="w-full h-8 rounded-lg border border-[#D7E2DB] bg-white px-2.5 text-xs text-[#172B24] outline-none focus:border-rose-500"
                    />
                  </label>
                  <div className="flex justify-end gap-1.5 pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setShowEmailChange(false);
                        setNewEmail('');
                        setCurrentPassword('');
                      }}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" variant="primary" size="sm" isLoading={savingEmail}>
                      Update Email
                    </Button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </Modal>
    </header>
  );
};

export default TopBar;
