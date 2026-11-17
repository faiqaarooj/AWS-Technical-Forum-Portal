import React, { createContext, useContext, useState, useEffect } from 'react';
import { authAPI } from '../services/api';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('hub_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [token, setToken] = useState(() => localStorage.getItem('hub_token'));
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const verifyUser = async () => {
      const storedToken = localStorage.getItem('hub_token');
      if (storedToken) {
        try {
          const res = await authAPI.getMe();
          setUser(res.data);
          localStorage.setItem('hub_user', JSON.stringify(res.data));
        } catch (err) {
          console.error('Session expired or invalid:', err);
          logout();
        }
      }
      setLoading(false);
    };

    verifyUser();
  }, []);

  const login = async (email, password) => {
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

  const logout = () => {
    localStorage.removeItem('hub_token');
    localStorage.removeItem('hub_user');
    setUser(null);
    setToken(null);
  };

  const isSuperAdmin = user?.role === 'super_admin';
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';
  const isStudent = user?.role === 'student';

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
        isStudent,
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

