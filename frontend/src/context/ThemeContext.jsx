import React, { createContext, useContext, useEffect } from 'react';

const UNIFIED_TOKENS = {
  mode: 'white',
  isOriginal: false,
  isWhite: true,
  isBlack: false,
  isLight: true,
  isDark: false,
  isMono: false,
  accent: '#2F8052',
  accentHover: '#276B45',
  accentLight: '#E2F2E8',
  accentText: '#2F8052',
  accentContrast: '#FFFFFF',
  appBg: '#F7FAF8',
  surface: '#FFFFFF',
  surfaceCard: '#FFFFFF',
  surfaceSidebar: '#FFFFFF',
  surfaceSubtle: '#FAFCFB',
  surfaceSecondary: '#E2F2E8',
  border: '#E5EBE7',
  borderSubtle: '#EDF1EE',
  textPrimary: '#172B24',
  textSecondary: '#64756B',
  textMuted: '#8A9A90',
};

const ThemeContext = createContext(null);

export const ThemeProvider = ({ children }) => {
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'white');
    document.body.setAttribute('data-theme', 'white');
    document.documentElement.setAttribute('data-mode', 'light');
    document.body.setAttribute('data-mode', 'light');
    document.documentElement.style.backgroundColor = '#F7FAF8';
    document.body.style.backgroundColor = '#F7FAF8';
    document.body.style.color = '#172B24';

    try {
      localStorage.removeItem('hub_user_theme');
      localStorage.removeItem('hub_theme_mode');
      localStorage.removeItem('hub_mode');
    } catch {
      // ignore storage errors
    }
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        mode: 'white',
        isLight: true,
        tokens: UNIFIED_TOKENS,
        theme: UNIFIED_TOKENS,
        loading: false,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

export default ThemeContext;
