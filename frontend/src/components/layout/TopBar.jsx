import React, { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useDomain } from '../../context/DomainContext';
import {
  ChevronDown,
  Layers,
  Globe,
  Cloud,
  Terminal,
  Check,
  Menu,
} from 'lucide-react';
import logoImg from '../../assets/logo.png';

export const TopBar = ({ title, subtitle, actions }) => {
  const { user, isAdmin } = useAuth();
  const { currentDomain, selectDomain, domains, allDomains } = useDomain();
  const outletContext = useOutletContext();
  const [isDomainOpen, setIsDomainOpen] = useState(false);

  const getDomainIcon = (code) => {
    switch (code) {
      case 'web':
        return <Globe className="w-3.5 h-3.5 text-blue-500" />;
      case 'cloud':
        return <Cloud className="w-3.5 h-3.5 text-amber-500" />;
      case 'devops':
        return <Terminal className="w-3.5 h-3.5 text-emerald-500" />;
      default:
        return <Layers className="w-3.5 h-3.5 text-purple-500" />;
    }
  };

  const domainOptions = isAdmin ? (allDomains.length > 0 ? allDomains : domains) : domains;

  const styles = {
    header: 'bg-white/95 border-[#E5EBE7] text-[#172B24]',
    title: 'text-[#172B24]',
    subtitle: 'text-[#64756B]',
    button: 'bg-[#F7FAF8] hover:bg-[#E2F2E8] border-[#E5EBE7] text-[#172B24]',
  };

  return (
    <header className={`h-16 px-4 sm:px-6 lg:px-8 border-b backdrop-blur-md flex items-center justify-between sticky top-0 z-30 transition-colors ${styles.header}`}>
      <div className="flex items-center gap-2.5 min-w-0">
        {outletContext?.onOpenMobileNav && (
          <div className="flex items-center gap-2 md:hidden">
            <button
              onClick={outletContext.onOpenMobileNav}
              className={`p-2 -ml-1 rounded-lg border transition-colors shrink-0 ${styles.button}`}
              aria-label="Open navigation drawer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <img src={logoImg} alt="Logo" className="w-6 h-6 object-contain" />
          </div>
        )}
        <div className="min-w-0">
          <h1 className={`text-sm sm:text-base font-bold tracking-tight truncate ${styles.title}`}>
            {title}
          </h1>
          {subtitle && (
            <p className={`text-[10px] sm:text-xs truncate ${styles.subtitle}`}>
              {subtitle}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {actions && <div className="flex items-center gap-1.5 sm:gap-2.5">{actions}</div>}

        {/* Domain Workspace Selector */}
        <div className="relative">
          <button
            onClick={() => setIsDomainOpen(!isDomainOpen)}
            className={`flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${styles.button}`}
            title="Switch Track"
          >
            {currentDomain ? (
              <>
                {getDomainIcon(currentDomain.code)}
                <span className="truncate max-w-[90px] sm:max-w-[130px]">{currentDomain.name}</span>
              </>
            ) : (
              <>
                <Layers className="w-3.5 h-3.5 text-indigo-500" />
                <span>All Tracks</span>
              </>
            )}
            <ChevronDown className="w-3.5 h-3.5 opacity-60 ml-0.5" />
          </button>

          {isDomainOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setIsDomainOpen(false)}
              />
              <div
                className="absolute right-0 mt-2 w-56 rounded-2xl border border-[#E5EBE7] bg-white text-[#172B24] shadow-2xl p-1.5 z-50 animate-in fade-in zoom-in-95 duration-100"
              >
                <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#64756B]">
                  Switch Technical Track
                </div>
                {domainOptions.map((dom) => (
                  <button
                    key={dom.id}
                    onClick={() => {
                      selectDomain(dom);
                      setIsDomainOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                      currentDomain?.id === dom.id
                        ? 'bg-[#E2F2E8] text-[#172B24] font-bold'
                        : 'hover:bg-[#F7FAF8] text-[#172B24]'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      {getDomainIcon(dom.code)}
                      <span className="truncate">{dom.name}</span>
                    </div>
                    {currentDomain?.id === dom.id && (
                      <Check className="w-3.5 h-3.5 text-[#2F8052] shrink-0" />
                    )}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
};

export default TopBar;
