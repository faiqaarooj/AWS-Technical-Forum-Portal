import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

export const THEME_MODES = {
  WHITE: 'white',
};

const ThemeContext = createContext(null);

export const ThemeProvider = ({ children }) => {
  // Always enforce the single standardized White + Light Green theme
  const [mode] = useState('white');
  const [loading] = useState(false);

  const applyGlobalTheme = useCallback(() => {
    // Enforce data-theme="white" and data-mode="light"
    document.documentElement.setAttribute('data-theme', 'white');
    document.body.setAttribute('data-theme', 'white');
    document.documentElement.setAttribute('data-mode', 'light');
    document.body.setAttribute('data-mode', 'light');

    // Standardized background and text
    document.documentElement.style.backgroundColor = '#F7FAF8';
    document.body.style.backgroundColor = '#F7FAF8';
    document.body.style.color = '#172B24';

    // Clear stale theme preferences so old dark/mono themes can never reappear
    try {
      localStorage.removeItem('hub_user_theme');
      localStorage.removeItem('hub_theme_mode');
      localStorage.removeItem('hub_mode');
      localStorage.setItem('hub_theme_mode', 'white');
      localStorage.setItem('hub_mode', 'light');
    } catch {
      // LocalStorage access fallback
    }
  }, []);

  useEffect(() => {
    applyGlobalTheme();
  }, [applyGlobalTheme]);

  // Backward-compatible tokens adhering to the standardized White + Light Green palette
  const tokens = {
    mode: 'white',
    isOriginal: false,
    isWhite: true,
    isBlack: false,
    isLight: true,
    isDark: false,
    isMono: false,
    accent: '#2F8052',            // Primary green
    accentHover: '#276B45',       // Hover green
    accentLight: '#E2F2E8',       // Light green background
    accentContrast: '#FFFFFF',    // White contrast text
    appBg: '#F7FAF8',             // Main page background
    surface: '#FFFFFF',           // Panels & surfaces
    surfaceCard: '#FFFFFF',       // Cards and panels
    surfaceSidebar: '#FFFFFF',    // Sidebar
    surfaceSecondary: '#E2F2E8',  // Light green background
    border: '#E5EBE7',            // Borders and dividers
    textPrimary: '#172B24',       // Main text
    textSecondary: '#64756B',     // Secondary text
    textMuted: '#A7B2AA',         // Disabled elements
  };

  // Safe no-op helpers to preserve full API compatibility
  const setUserTheme = () => {
    applyGlobalTheme();
  };

  const setGlobalAppearance = async () => {
    applyGlobalTheme();
    return { success: true };
  };

  const previewTheme = () => {
    applyGlobalTheme();
  };

  return (
    <ThemeContext.Provider
      value={{
        mode: 'white',
        isOriginal: false,
        isWhite: true,
        isBlack: false,
        isLight: true,
        isDark: false,
        isMono: false,
        setUserTheme,
        setGlobalAppearance,
        previewTheme,
        tokens,
        theme: tokens,
        loading,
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
