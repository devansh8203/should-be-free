import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';

import type { ThemeMode } from '../../src/db/types';
import {
  CURRENCY_META,
  SUPPORTED_CURRENCY_CODES,
} from '../../src/domain/currency';
import { useSettingsStore } from '../../src/state';
import { TYPOGRAPHY, useAppTheme } from '../../src/theme';

const THEMES: readonly { value: ThemeMode; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export default function PreferencesSettingsScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();

  const defaultCurrency = useSettingsStore((s) => s.defaultCurrency);
  const appTheme = useSettingsStore((s) => s.theme);
  const hapticsEnabled = useSettingsStore((s) => s.hapticsEnabled);
  const setDefaultCurrency = useSettingsStore((s) => s.setDefaultCurrency);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const setHapticsEnabled = useSettingsStore((s) => s.setHapticsEnabled);

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.safe, { backgroundColor: theme.colors.bg.canvas }]}
    >
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={[
            styles.backBtn,
            { backgroundColor: theme.colors.bg.surface },
          ]}
        >
          <ArrowLeft size={20} color={theme.colors.text.primary} />
        </Pressable>
        <Text
          style={[TYPOGRAPHY.heading, { color: theme.colors.text.primary }]}
        >
          Preferences
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.subheading,
              { color: theme.colors.text.primary },
            ]}
          >
            Default Currency
          </Text>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Used for totals, budgets, and default entry parsing.
          </Text>
          <View style={styles.wrapRow}>
            {SUPPORTED_CURRENCY_CODES.map((code) => {
              const meta = CURRENCY_META[code];
              const active = defaultCurrency === code;
              return (
                <Pressable
                  key={code}
                  testID={`pref-currency-${code}`}
                  onPress={() => {
                    void setDefaultCurrency(code);
                  }}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: active
                        ? theme.colors.accent.primary
                        : theme.colors.bg.subtle,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      {
                        color: active
                          ? theme.colors.accent.onPrimary
                          : theme.colors.text.primary,
                        fontWeight: '600',
                      },
                    ]}
                  >
                    {meta?.symbol ?? ''} {code}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.subheading,
              { color: theme.colors.text.primary },
            ]}
          >
            Appearance
          </Text>
          <View style={styles.rowGap}>
            {THEMES.map((t) => {
              const active = appTheme === t.value;
              return (
                <Pressable
                  key={t.value}
                  testID={`pref-theme-${t.value}`}
                  onPress={() => {
                    void setTheme(t.value);
                  }}
                  style={[
                    styles.themeBtn,
                    {
                      backgroundColor: active
                        ? theme.colors.accent.primary
                        : theme.colors.bg.subtle,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.subheading,
                      {
                        color: active
                          ? theme.colors.accent.onPrimary
                          : theme.colors.text.primary,
                      },
                    ]}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  TYPOGRAPHY.subheading,
                  { color: theme.colors.text.primary },
                ]}
              >
                Haptic Feedback
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Tactile confirmation on mic, chip taps, and saves.
              </Text>
            </View>
            <Switch
              testID="pref-haptics-switch"
              value={hapticsEnabled}
              onValueChange={(v) => {
                void setHapticsEnabled(v);
              }}
            />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 28,
    gap: 14,
  },
  card: {
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 8,
  },
  themeBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
