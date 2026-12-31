import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { useColorScheme, type ColorSchemeName } from 'react-native';
import * as SystemUI from 'expo-system-ui';

import type { ThemeMode } from '../db/types';

export interface ThemeColors {
  bg: {
    canvas: string;
    surface: string;
    subtle: string;
    elevated: string;
    hero: string;
    heroSurface: string;
  };
  border: {
    hairline: string;
    strong: string;
  };
  text: {
    primary: string;
    secondary: string;
    muted: string;
    inverse: string;
    heroPrimary: string;
    heroSecondary: string;
  };
  accent: {
    primary: string;
    soft: string;
    onPrimary: string;
  };
  semantic: {
    expense: string;
    expenseSoft: string;
    income: string;
    incomeSoft: string;
    transfer: string;
    transferSoft: string;
    warning: string;
    warningSoft: string;
  };
}

export const LIGHT_COLORS: ThemeColors = {
  bg: {
    canvas: '#F4F6FA',
    surface: '#FFFFFF',
    subtle: '#ECEFF5',
    elevated: '#FFFFFF',
    hero: '#0F172A',
    heroSurface: '#1E293B',
  },
  border: {
    hairline: '#E6EAF2',
    strong: '#CBD5E1',
  },
  text: {
    primary: '#0F172A',
    secondary: '#64748B',
    muted: '#94A3B8',
    inverse: '#FFFFFF',
    heroPrimary: '#FFFFFF',
    heroSecondary: '#94A3B8',
  },
  accent: {
    primary: '#10B981',
    soft: '#ECFDF5',
    onPrimary: '#FFFFFF',
  },
  semantic: {
    expense: '#F43F5E',
    expenseSoft: '#FFF1F2',
    income: '#10B981',
    incomeSoft: '#ECFDF5',
    transfer: '#6366F1',
    transferSoft: '#EEF2FF',
    warning: '#F59E0B',
    warningSoft: '#FFFBEB',
  },
};

export const DARK_COLORS: ThemeColors = {
  bg: {
    canvas: '#0B0F17',
    surface: '#141A24',
    subtle: '#1C2432',
    elevated: '#18202C',
    hero: '#162032',
    heroSurface: '#223047',
  },
  border: {
    hairline: '#1F2937',
    strong: '#334155',
  },
  text: {
    primary: '#F8FAFC',
    secondary: '#94A3B8',
    muted: '#64748B',
    inverse: '#0B0F17',
    heroPrimary: '#F8FAFC',
    heroSecondary: '#94A3B8',
  },
  accent: {
    primary: '#34D399',
    soft: '#06281E',
    onPrimary: '#042117',
  },
  semantic: {
    expense: '#FB7185',
    expenseSoft: '#35101A',
    income: '#34D399',
    incomeSoft: '#06281E',
    transfer: '#818CF8',
    transferSoft: '#1B1E3E',
    warning: '#FBBF24',
    warningSoft: '#352208',
  },
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const RADII = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const SHADOWS = {
  card: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  hero: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.18,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  dock: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
} as const;

export interface AppTheme {
  mode: 'light' | 'dark';
  colors: ThemeColors;
  spacing: typeof SPACING;
  radii: typeof RADII;
  shadows: typeof SHADOWS;
}

export function resolveTheme(
  themeMode: ThemeMode,
  systemScheme: ColorSchemeName | null | undefined,
): AppTheme {
  const mode: 'light' | 'dark' =
    themeMode === 'dark'
      ? 'dark'
      : themeMode === 'light'
        ? 'light'
        : systemScheme === 'dark'
          ? 'dark'
          : 'light';

  return {
    mode,
    colors: mode === 'dark' ? DARK_COLORS : LIGHT_COLORS,
    spacing: SPACING,
    radii: RADII,
    shadows: SHADOWS,
  };
}

const DEFAULT_THEME: AppTheme = resolveTheme('light', 'light');
const ThemeContext = createContext<AppTheme>(DEFAULT_THEME);

export interface ThemeProviderProps {
  themeMode?: ThemeMode;
  children: React.ReactNode;
}

export function ThemeProvider({
  themeMode = 'system',
  children,
}: ThemeProviderProps): React.JSX.Element {
  const systemScheme = useColorScheme();
  const theme = useMemo(
    () => resolveTheme(themeMode, systemScheme),
    [themeMode, systemScheme],
  );

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(theme.colors.bg.canvas).catch(
      () => undefined,
    );
  }, [theme.colors.bg.canvas]);

  return React.createElement(ThemeContext.Provider, { value: theme }, children);
}

export function useAppTheme(): AppTheme {
  return useContext(ThemeContext);
}
