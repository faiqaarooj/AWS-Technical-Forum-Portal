import React from 'react';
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
  Palette,
  User,
  BookOpen,
  Settings,
} from 'lucide-react';
import logoImg from '../../assets/logo.png';

export const Sidebar = ({ onCloseMobile }) => {
  const { user, logout, isAdmin, isSuperAdmin } = useAuth();
  const { currentDomain } = useDomain();
  const navigate = useNavigate();
  const location = useLocation();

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
        return <Layers className="w-3.5 h-3.5 text-indigo-500 shrink-0" />;
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const adminNav = [
    { name: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
    { name: 'Learning Journey', path: '/learning-journey', icon: Sparkles },
    { name: 'Sessions & Schedule', path: '/sessions', icon: Video },
    { name: 'Badges & Rewards', path: '/badges', icon: Award },
    { name: 'Submissions & Review', path: '/submissions', icon: FileText },
    { name: 'Task Manager', path: '/tasks', icon: CheckSquare },
    { name: 'Students Directory', path: '/students', icon: Users },
    { name: 'Teams & Groups', path: '/teams', icon: Layers },
    ...(isSuperAdmin
      ? [
          { name: 'Admin Team & Roles', path: '/admins', icon: Shield },
          { name: 'Appearance Settings', path: '/settings/appearance', icon: Palette },
        ]
      : []),
    { name: 'Email Logs & Delivery', path: '/email-logs', icon: Mail },
    { name: 'Announcements', path: '/announcements', icon: Megaphone },
    { name: 'Events & Workshops', path: '/events', icon: Calendar },
  ];

  const studentNav = [
    { name: 'Dashboard', tabId: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
    { name: 'My Learning Journey', tabId: 'Journey', path: '/dashboard?tab=Journey', icon: Sparkles },
    { name: 'Challenges & Tasks', tabId: 'Tasks', path: '/tasks', icon: CheckSquare },
    { name: 'My Submissions', tabId: 'Submissions', path: '/submissions', icon: FileText },
    { name: 'Teams & Groups', tabId: 'Teams', path: '/teams', icon: Layers },
    { name: 'Announcements', tabId: 'Announcements', path: '/announcements', icon: Megaphone },
    { name: 'Events & Workshops', tabId: 'Events', path: '/events', icon: Calendar },
  ];

  const navItems = isAdmin ? adminNav : studentNav;

  const styles = {
    aside: 'bg-white border-[#E5EBE7]',
    border: 'border-[#E5EBE7]',
    title: 'text-[#172B24]',
    subtitle: 'text-[#64756B]',
    activeNav: 'bg-[#E2F2E8] text-[#172B24] font-bold border-l-2 border-[#2F8052] shadow-xs',
    inactiveNav: 'text-[#64756B] hover:bg-[#F7FAF8] hover:text-[#172B24]',
    box: 'bg-[#F7FAF8] border-[#E5EBE7]',
  };

  return (
    <aside
      className={`w-64 h-full border-r flex flex-col justify-between shrink-0 select-none transition-colors ${styles.aside}`}
    >
      <div className="flex-1 flex flex-col min-h-0">
        {/* Brand / Logo Header */}
        <div className={`h-16 px-6 flex items-center justify-between border-b shrink-0 ${styles.border}`}>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 p-1.5 border bg-[#E2F2E8] border-[#E5EBE7]">
              <img
                src={logoImg}
                alt="Community Hub Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className={`font-bold text-xs tracking-tight uppercase ${styles.title}`}>
                  AWS SBGL-LGU
                </span>
              </div>
              <p className={`text-[9px] uppercase font-semibold tracking-wider ${styles.subtitle}`}>
                Community Hub
              </p>
            </div>
          </div>

          {onCloseMobile && (
            <button
              onClick={onCloseMobile}
              className={`md:hidden p-1.5 rounded-lg ${styles.subtitle} hover:${styles.title}`}
              aria-label="Close sidebar"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Active Domain Workspace Badge */}
        <div className={`mx-3 mt-3 px-3 py-2 rounded-xl border flex items-center gap-2.5 shrink-0 ${styles.box}`}>
          {getDomainIcon(currentDomain?.code)}
          <div className="overflow-hidden">
            <p className={`text-[9px] uppercase tracking-wider font-semibold ${styles.subtitle}`}>Track</p>
            <p className={`text-xs font-semibold truncate ${styles.title}`}>
              {currentDomain ? currentDomain.name : 'All Tracks'}
            </p>
          </div>
        </div>

        {/* Navigation list */}
        <div className="px-3 py-4 space-y-1 overflow-y-auto flex-1">
          <div className={`px-3 pb-2 text-[10px] font-semibold uppercase tracking-wider ${styles.subtitle}`}>
            {isAdmin ? 'Administration' : 'Menu'}
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = !isAdmin
              ? (item.path === '/dashboard' || item.path.includes('?tab=')
                  ? (location.pathname === '/dashboard' && currentTab === item.tabId)
                  : (location.pathname === item.path))
              : (location.pathname === item.path);

            return (
              <NavLink
                key={item.name}
                to={item.path}
                onClick={() => onCloseMobile && onCloseMobile()}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium transition-all ${
                  isActive ? styles.activeNav : styles.inactiveNav
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.name}</span>
              </NavLink>
            );
          })}
        </div>

        {/* Community Promotion Card */}
        <div className="p-3 mx-3 mb-2 rounded-2xl border border-[#E5EBE7] bg-[#E2F2E8] space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-[#2F8052]" />
            <span className="text-[11px] font-bold text-[#172B24]">
              Build. Learn. Belong.
            </span>
          </div>
          <p className="text-[10px] leading-snug text-[#64756B]">
            Grow with your technical community.
          </p>
        </div>
      </div>

      {/* User info & signout footer */}
      <div className={`p-4 border-t shrink-0 ${styles.border}`}>
        <div className={`flex items-center gap-3 px-2.5 py-2 mb-2 rounded-xl border ${styles.box}`}>
          <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold bg-[#2F8052] text-white">
            {(user?.email?.[0] || 'U').toUpperCase()}
          </div>
          <div className="overflow-hidden flex-1">
            <p className={`text-xs font-bold truncate ${styles.title}`}>
              {isAdmin ? 'Administrator' : 'Student'}
            </p>
            <div className={`text-[10px] truncate ${styles.subtitle}`}>
              <span>{user?.email || 'Logged in'}</span>
            </div>
          </div>
        </div>

        <button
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
