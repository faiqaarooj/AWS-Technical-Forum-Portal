import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

const AuthLoader = ({ text }) => (
  <div className="h-screen w-screen flex flex-col items-center justify-center bg-[#1a1a1a] text-white gap-4">
    <div className="relative flex items-center justify-center">
      <div className="w-12 h-12 rounded-full border-2 border-[#333333] border-t-[#f4c453] animate-spin" />
      <div className="absolute w-3 h-3 bg-[#f4c453] rounded-full animate-ping opacity-75" />
    </div>
    <span className="text-xs font-semibold tracking-wider uppercase text-zinc-400">
      {text}
    </span>
  </div>
);

export const ProtectedRoute = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return <AuthLoader text="Authenticating session..." />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return children;
};

export const AdminRoute = ({ children }) => {
  const { user, loading, isAdmin } = useAuth();

  if (loading) {
    return <AuthLoader text="Verifying admin credentials..." />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

export const MainAdminRoute = ({ children }) => {
  const { user, loading, isGlobalAdmin } = useAuth();

  if (loading) {
    return <AuthLoader text="Verifying administrative privileges..." />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!isGlobalAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

export const SuperAdminRoute = ({ children }) => {
  const { user, loading, isSuperAdmin } = useAuth();

  if (loading) {
    return <AuthLoader text="Verifying super administrator privileges..." />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!isSuperAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};
