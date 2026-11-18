import React, { useState } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import {
  LayoutDashboard,
  Users,
  Layers,
  CheckSquare,
  FileText,
  Megaphone,
  Calendar,
  LogOut,
  Globe,
  Cloud,
  Terminal,
  X,
  Mail,
  Award,
  Video,
  Shield,
  Sparkles,
  ChevronRight,
  BookOpen,
  User as UserIcon,
  Settings as SettingsIcon,
} from 'lucide-react';
import logoImg from '../../assets/logo.png';
import UserAvatar from '../common/UserAvatar';

export const Sidebar = ({ onCloseMobile }) => {
  const { user, logout, isAdmin, isSuperAdmin, isMainAdmin, isGlobalAdmin } = useAuth();
  const { currentDomain } = useDomain();
  const navigate = useNavigate();
  const location = useLocation();
  const [learningOpen, setLearningOpen] = useState(true);

  const searchParams = new URLSearchParams(location.search);
  const currentTab = searchParams.get('tab') || 'Dashboard';

  const getDomainIcon = (code) => {
    switch (code) {
      case 'web':
        return <Globe className="w-3.5 h-3.5 text-blue-500 shrink-0" />;
      case 'cloud':
        return <Cloud className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
      case 'devops':
        return <Terminal className="w-3.5 h-3.5 text-emerald-500 shrink-0" />;
      default:
        return <Layers className="w-3.5 h-3.5 text-[var(--color-accent-text)] shrink-0" />;
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  // Student Navigation — Collapsible Learning dropdown + dedicated views
  const studentLearningGroup = [
    { name: 'My Learning Journey', tabId: 'Journey', path: '/dashboard?tab=Journey', icon: Sparkles },
    { name: 'Sessions', tabId: 'Sessions', path: '/dashboard?tab=Sessions', icon: Video },
    { name: 'Learning Resources', tabId: 'Resources', path: '/dashboard?tab=Resources', icon: BookOpen },
    { name: 'Challenges & Tasks', tabId: 'Tasks', path: '/tasks', icon: CheckSquare },
  ];

  const studentMainNav = [
    { name: 'My Domains', tabId: 'Domains', path: '/dashboard?tab=Domains', icon: Globe },
    { name: 'My Submissions', tabId: 'Submissions', path: '/submissions', icon: FileText },
    { name: 'My Achievements', tabId: 'Achievements', path: '/dashboard?tab=Achievements', icon: Award },
    { name: 'Announcements', tabId: 'Announcements', path: '/announcements', icon: Megaphone },
    { name: 'Events & Workshops', tabId: 'Events', path: '/events', icon: Calendar },
    { name: 'My Profile', tabId: 'Profile', path: '/dashboard?tab=Profile', icon: UserIcon },
    { name: 'Settings', tabId: 'Settings', path: '/dashboard?tab=Settings', icon: SettingsIcon },
  ];

  // Admin navigation grouped to match AWS Student Learning Dashboard1 design system
  const learningManagementGroup = [
    { name: 'Learning Journey', path: '/learning-journey', icon: Sparkles },
    { name: 'Sessions & Resources', path: '/sessions', icon: Video },
    { name: 'Task Manager', path: '/tasks', icon: CheckSquare },
  ];

  const adminMainNav = [
    { name: 'Badges & Achievements', path: '/badges', icon: Award },
    { name: 'Submissions & Review', path: '/submissions', icon: FileText },
    { name: 'Students Directory', path: '/students', icon: Users },
    { name: 'Teams & Groups', path: '/teams', icon: Layers },
    { name: 'Announcements', path: '/announcements', icon: Megaphone },
    { name: 'Events & Workshops', path: '/events', icon: Calendar },
    ...(isGlobalAdmin
      ? [
          { name: 'Email Logs', path: '/email-logs', icon: Mail },
        ]
      : []),
    ...(isSuperAdmin
      ? [
          { name: 'Admin Team & Roles', path: '/admins', icon: Shield },
        ]
      : []),
  ];

  // -------------------------------------------------------------------------
  // ADMIN SIDEBAR (AWS Student Learning Dashboard1 Aesthetic + Theme Tokens)
  // -------------------------------------------------------------------------
  if (isAdmin) {
    const isOverviewActive = location.pathname === '/dashboard';

    return (
      <aside className="w-[250px] h-full border-r border-[var(--border-color)] bg-[var(--surface-sidebar)] flex flex-col justify-between shrink-0 select-none transition-colors px-4 py-5">
        <div className="flex-1 flex flex-col min-h-0">
          {/* Brand Header */}
          <div className="flex items-center gap-3 px-1.5 pb-6 shrink-0">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--brand-badge-bg)] text-[var(--brand-badge-text)] p-2">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <strong className="block text-sm font-extrabold tracking-tight text-[var(--text-primary)] truncate">
                AWS SBGL
              </strong>
              <span className="block text-[10px] text-[var(--text-secondary)] truncate">
                Admin Community Hub
              </span>
            </div>
            {onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                className="ml-auto grid h-8 w-8 place-items-center rounded-lg border border-[var(--border-color)] text-[var(--text-secondary)] md:hidden"
                aria-label="Close sidebar"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="mb-2.5 px-2.5 text-[9px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)] shrink-0">
            Workspace
          </div>

          {/* Scrollable Navigation */}
          <nav className="space-y-1 overflow-y-auto flex-1 pr-0.5">
            {/* Overview */}
            <NavLink
              to="/dashboard"
              onClick={() => onCloseMobile && onCloseMobile()}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                isOverviewActive
                  ? 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)] font-bold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              <span className="truncate">Overview</span>
            </NavLink>

            {/* Collapsible Learning Management Group */}
            <button
              type="button"
              onClick={() => setLearningOpen((prev) => !prev)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span className="truncate">Learning Management</span>
              <ChevronRight
                className={`ml-auto w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                  learningOpen ? 'rotate-90' : ''
                }`}
              />
            </button>

            {learningOpen && (
              <div className="space-y-0.5">
                {learningManagementGroup.map((item) => {
                  const active = location.pathname === item.path;
                  return (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      onClick={() => onCloseMobile && onCloseMobile()}
                      className={`flex w-full items-center gap-2.5 rounded-lg py-2 pr-3 pl-10 text-left text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)] font-bold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="truncate">{item.name}</span>
                    </NavLink>
                  );
                })}
              </div>
            )}

            {/* Remaining Admin Items */}
            {adminMainNav.map((item) => {
              const Icon = item.icon;
              const active = location.pathname === item.path;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={() => onCloseMobile && onCloseMobile()}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)] font-bold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.name}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Bottom Selected Domain Context Card + Sign Out */}
        <div className="pt-3 mt-3 border-t border-[var(--border-subtle)] space-y-2.5 shrink-0">
          <div className="rounded-xl border border-[var(--border-accent)] bg-[var(--color-accent-light)] p-3.5">
            <span className="text-[9px] font-bold uppercase tracking-wider text-[var(--color-accent-text)] block">
              Selected domain
            </span>
            <strong className="mt-1 block text-xs font-extrabold text-[var(--text-primary)] truncate">
              {currentDomain ? currentDomain.name : 'All Domains'}
            </strong>
            <p className="mb-0 mt-1 text-[10px] leading-4 text-[var(--text-secondary)]">
              Learning views stay scoped to this workspace.
            </p>
          </div>

          <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--surface-subtle)]">
            <UserAvatar
              avatarUrl={user?.avatar_url || user?.profile?.avatar_url}
              name={user?.profile?.full_name || user?.full_name || user?.email?.split('@')[0] || 'Admin'}
              size="sm"
              shape="circle"
              tone="brand"
            />
            <div className="overflow-hidden flex-1">
              <p className="text-xs font-bold truncate text-[var(--text-primary)]">
                {user?.profile?.full_name ||
                  user?.full_name ||
                  (isSuperAdmin ? 'Super Admin' : isMainAdmin ? 'Main Admin' : 'Domain Admin')}
              </p>
              <p className="text-[10px] truncate text-[var(--text-secondary)]">
                {user?.email || 'Admin account'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>
    );
  }

  // -------------------------------------------------------------------------
  // STUDENT SIDEBAR (Routes & Layout Preserved — Tokenized for All 3 Themes)
  // -------------------------------------------------------------------------
  return (
    <aside className="w-64 h-full border-r border-[var(--border-color)] bg-[var(--surface-sidebar)] flex flex-col justify-between shrink-0 select-none transition-colors">
      <div className="flex-1 flex flex-col min-h-0">
        {/* Brand / Logo Header */}
        <div className="h-16 px-6 flex items-center justify-between border-b border-[var(--border-color)] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 p-1.5 border bg-[var(--color-accent-light)] border-[var(--border-color)]">
              <img
                src={logoImg}
                alt="Community Hub Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-xs tracking-tight uppercase text-[var(--text-primary)]">
                  AWS SBGL-LGU
                </span>
              </div>
              <p className="text-[9px] uppercase font-semibold tracking-wider text-[var(--text-secondary)]">
                Community Hub
              </p>
            </div>
          </div>

          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="md:hidden p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Close sidebar"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Active Domain Workspace Badge */}
        <div className="mx-3 mt-3 px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--surface-subtle)] flex items-center gap-2.5 shrink-0">
          {getDomainIcon(currentDomain?.code)}
          <div className="overflow-hidden">
            <p className="text-[9px] uppercase tracking-wider font-semibold text-[var(--text-secondary)]">
              Track
            </p>
            <p className="text-xs font-semibold truncate text-[var(--text-primary)]">
              {currentDomain ? currentDomain.name : 'All Tracks'}
            </p>
          </div>
        </div>

        {/* Navigation list */}
        <div className="px-3 py-4 space-y-1 overflow-y-auto flex-1">
          <div className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Student Workspace
          </div>

          {/* Dashboard Home */}
          <NavLink
            to="/dashboard"
            onClick={() => onCloseMobile && onCloseMobile()}
            className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium transition-all ${
              location.pathname === '/dashboard' && currentTab === 'Dashboard'
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)] font-bold'
                : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <LayoutDashboard className="w-4 h-4 shrink-0" />
            <span className="truncate">Dashboard</span>
          </NavLink>

          {/* Collapsible Learning Dropdown with Separate Dedicated Views */}
          <button
            type="button"
            onClick={() => setLearningOpen((prev) => !prev)}
            className="flex w-full items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] transition-all"
          >
            <Layers className="w-4 h-4 shrink-0" />
            <span className="truncate">Learning</span>
            <ChevronRight
              className={`ml-auto w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                learningOpen ? 'rotate-90' : ''
              }`}
            />
          </button>

          {learningOpen && (
            <div className="space-y-0.5 pl-2">
              {studentLearningGroup.map((item) => {
                const Icon = item.icon;
                const isActive =
                  item.path.includes('?tab=')
                    ? location.pathname === '/dashboard' && currentTab === item.tabId
                    : location.pathname === item.path;

                return (
                  <NavLink
                    key={item.name}
                    to={item.path}
                    onClick={() => onCloseMobile && onCloseMobile()}
                    className={`flex items-center gap-2.5 pl-7 pr-3 py-2 rounded-xl text-xs font-medium transition-all ${
                      isActive
                        ? 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)] font-bold'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{item.name}</span>
                  </NavLink>
                );
              })}
            </div>
          )}

          {/* Dedicated Workspace Sections */}
          {studentMainNav.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.path.includes('?tab=')
                ? location.pathname === '/dashboard' && currentTab === item.tabId
                : location.pathname === item.path;

            return (
              <NavLink
                key={item.name}
                to={item.path}
                onClick={() => onCloseMobile && onCloseMobile()}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium transition-all ${
                  isActive
                    ? 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)] font-bold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.name}</span>
              </NavLink>
            );
          })}
        </div>

        {/* Community Promotion Card */}
        <div className="p-3 mx-3 mb-2 rounded-2xl border border-[var(--border-color)] bg-[var(--color-accent-light)] space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-[var(--color-accent-text)]" />
            <span className="text-[11px] font-bold text-[var(--text-primary)]">
              Build. Learn. Belong.
            </span>
          </div>
          <p className="text-[10px] leading-snug text-[var(--text-secondary)]">
            Grow with your technical community.
          </p>
        </div>
      </div>

      {/* User info & signout footer */}
      <div className="p-4 border-t border-[var(--border-color)] shrink-0">
        <div className="flex items-center gap-3 px-2.5 py-2 mb-2 rounded-xl border border-[var(--border-color)] bg-[var(--surface-subtle)]">
          <UserAvatar
            avatarUrl={user?.avatar_url || user?.profile?.avatar_url}
            name={user?.profile?.full_name || user?.full_name || 'Student'}
            size="sm"
            shape="circle"
            tone="accent"
          />
          <div className="overflow-hidden flex-1">
            <p className="text-xs font-bold truncate text-[var(--text-primary)]">
              {user?.profile?.full_name || user?.full_name || 'Student'}
            </p>
            <div className="text-[10px] truncate text-[var(--text-secondary)]">
              <span>{user?.profile?.student_id || 'Verified Student'}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-rose-500 hover:bg-rose-500/10 rounded-xl transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
