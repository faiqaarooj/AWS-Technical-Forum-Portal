import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';

export const AppLayout = () => {
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);

  return (
    <div className="flex h-screen w-screen overflow-hidden transition-colors bg-[#F7FAF8] text-[#172B24]">
      {/* Mobile Backdrop Overlay */}
      {isMobileNavOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 md:hidden transition-opacity"
          onClick={() => setIsMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Responsive Sidebar */}
      <div
        className={`fixed inset-y-0 left-0 z-50 md:static md:translate-x-0 transition-transform duration-300 ease-in-out h-full shrink-0 flex flex-col ${
          isMobileNavOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        }`}
      >
        <Sidebar onCloseMobile={() => setIsMobileNavOpen(false)} />
      </div>

      {/* Main Content Container with Outlet */}
      <main className="flex-1 flex flex-col h-full min-w-0 overflow-y-auto overflow-x-hidden bg-[#F7FAF8]">
        <Outlet context={{ onOpenMobileNav: () => setIsMobileNavOpen(true) }} />
      </main>
    </div>
  );
};

export default AppLayout;
