import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authAPI } from '../services/api';
import { supabase } from '../services/supabase';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('hub_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [token, setToken] = useState(() => localStorage.getItem('hub_token'));
  const [loading, setLoading] = useState(true);

  const logout = useCallback(async () => {
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('Supabase signOut error:', err);
    }
    localStorage.removeItem('hub_token');
    localStorage.removeItem('hub_user');
    setUser(null);
    setToken(null);
  }, []);

  const fetchUserProfile = useCallback(async () => {
    try {
      const res = await authAPI.getMe();
      setUser(res.data);
      localStorage.setItem('hub_user', JSON.stringify(res.data));
      return res.data;
    } catch (err) {
      console.error('Session expired or invalid:', err);
      logout();
      return null;
    }
  }, [logout]);

  useEffect(() => {
    let isMounted = true;

    const initAuth = async () => {
      // 1. Check Supabase session first
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.access_token) {
          localStorage.setItem('hub_token', session.access_token);
          if (isMounted) setToken(session.access_token);
          if (isMounted) {
            await fetchUserProfile();
          }
          if (isMounted) setLoading(false);
          return;
        }
      } catch (err) {
        console.warn('Error reading Supabase session:', err);
      }

      // 2. Check local stored token
      const storedToken = localStorage.getItem('hub_token');
      if (storedToken) {
        if (isMounted) {
          await fetchUserProfile();
        }
      }
      if (isMounted) setLoading(false);
    };

    initAuth();

    // Listen to Supabase auth state changes
    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_IN' && session?.access_token) {
        localStorage.setItem('hub_token', session.access_token);
        setToken(session.access_token);
        await fetchUserProfile();
      } else if (event === 'SIGNED_OUT') {
        localStorage.removeItem('hub_token');
        localStorage.removeItem('hub_user');
        setUser(null);
        setToken(null);
      }
    });

    return () => {
      isMounted = false;
      if (authListener?.subscription?.unsubscribe) {
        authListener.subscription.unsubscribe();
      }
    };
  }, [fetchUserProfile]);

  // Synchronize authentication status across multiple browser tabs
  useEffect(() => {
    const handleStorageChange = (e) => {
      if (e.key === 'hub_token') {
        if (!e.newValue) {
          // Token was cleared in another tab: log out immediately in this tab
          setUser(null);
          setToken(null);
        } else if (e.newValue !== token) {
          // Token changed in another tab (e.g. login as different user)
          setToken(e.newValue);
          authAPI.getMe().then((res) => {
            setUser(res.data);
            localStorage.setItem('hub_user', JSON.stringify(res.data));
          }).catch(() => {
            setUser(null);
            setToken(null);
          });
        }
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [token]);

  const login = async (email, password) => {
    // 1. Try Supabase Auth first
    try {
      const { data: sbData, error: sbError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (!sbError && sbData?.session?.access_token) {
        const accessToken = sbData.session.access_token;
        localStorage.setItem('hub_token', accessToken);
        setToken(accessToken);

        // Fetch full profile info from backend using Supabase token
        try {
          const meRes = await authAPI.getMe();
          setUser(meRes.data);
          localStorage.setItem('hub_user', JSON.stringify(meRes.data));
          return meRes.data;
        } catch {
          const fallbackUser = {
            id: sbData.user?.id,
            email: sbData.user?.email,
            role: sbData.user?.user_metadata?.role || 'student',
            full_name: sbData.user?.user_metadata?.full_name || sbData.user?.email,
          };
          setUser(fallbackUser);
          localStorage.setItem('hub_user', JSON.stringify(fallbackUser));
          return fallbackUser;
        }
      }
    } catch (sbErr) {
      console.warn('Supabase direct login attempt encountered error, trying backend:', sbErr);
    }

    // 2. Fall back to backend authentication
    const res = await authAPI.login({ email, password });
    const { access_token, user: loggedUser } = res.data;
    localStorage.setItem('hub_token', access_token);
    setToken(access_token);

    // Fetch full profile info
    try {
      const meRes = await authAPI.getMe();
      setUser(meRes.data);
      localStorage.setItem('hub_user', JSON.stringify(meRes.data));
      return meRes.data;
    } catch {
      setUser(loggedUser);
      localStorage.setItem('hub_user', JSON.stringify(loggedUser));
      return loggedUser;
    }
  };

  const isSuperAdmin = user?.role === 'super_admin';
  const isMainAdmin = user?.role === 'main_admin';
  const isDomainAdmin = user?.role === 'domain_admin';
  const isGlobalAdmin = isSuperAdmin || isMainAdmin;
  const isAdmin = isSuperAdmin || isMainAdmin || isDomainAdmin;
  const isStudent = user?.role === 'student';
  const assignedDomains = user?.assigned_domains || [];

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        login,
        logout,
        isAdmin,
        isSuperAdmin,
        isMainAdmin,
        isDomainAdmin,
        isGlobalAdmin,
        isStudent,
        assignedDomains,
        refreshUser: async () => {
          const res = await authAPI.getMe();
          setUser(res.data);
          localStorage.setItem('hub_user', JSON.stringify(res.data));
          return res.data;
        },
        updateUserAvatar: (avatarUrl) => {
          setUser((prev) => {
            if (!prev) return prev;
            const next = {
              ...prev,
              avatar_url: avatarUrl,
              profile: prev.profile ? { ...prev.profile, avatar_url: avatarUrl } : prev.profile,
            };
            localStorage.setItem('hub_user', JSON.stringify(next));
            return next;
          });
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
