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
    canvas: '#FAF9F6',
    surface: '#FFFFFF',
    subtle: '#F3F2EE',
    elevated: '#FFFFFF',
  },
  border: {
    hairline: '#E6E4DD',
    strong: '#D1CFC7',
  },
  text: {
    primary: '#18181B',
    secondary: '#64748B',
    muted: '#94A3B8',
    inverse: '#FFFFFF',
  },
  accent: {
    primary: '#0F766E',
    soft: '#CCFBF1',
    onPrimary: '#FFFFFF',
  },
  semantic: {
    expense: '#DC2626',
    expenseSoft: '#FEE2E2',
    income: '#16A34A',
    incomeSoft: '#DCFCE7',
    transfer: '#4F46E5',
    transferSoft: '#E0E7FF',
    warning: '#D97706',
    warningSoft: '#FEF3C7',
  },
};

export const DARK_COLORS: ThemeColors = {
  bg: {
    canvas: '#111315',
    surface: '#1B1E22',
    subtle: '#24282E',
    elevated: '#22262C',
  },
  border: {
    hairline: '#2E333B',
    strong: '#3F4652',
  },
  text: {
    primary: '#F4F4F5',
    secondary: '#94A3B8',
    muted: '#64748B',
    inverse: '#111315',
  },
  accent: {
    primary: '#14B8A6',
    soft: '#134E4A',
    onPrimary: '#042F2E',
  },
  semantic: {
    expense: '#F87171',
    expenseSoft: '#450A0A',
    income: '#4ADE80',
    incomeSoft: '#052E16',
    transfer: '#818CF8',
    transferSoft: '#1E1B4B',
    warning: '#FBBF24',
    warningSoft: '#451A03',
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
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

export interface AppTheme {
  mode: 'light' | 'dark';
  colors: ThemeColors;
  spacing: typeof SPACING;
  radii: typeof RADII;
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
