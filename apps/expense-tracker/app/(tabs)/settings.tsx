import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ChevronRight,
  Cpu,
  Download,
  Palette,
  Repeat,
  ShieldCheck,
  Sparkles,
  Tags,
  Wallet,
} from 'lucide-react-native';

import { useAiStore, useLedgerStore, useSettingsStore } from '../../src/state';
import { formatAmount, formatTierLabel, TYPOGRAPHY, useAppTheme } from '../../src/theme';

export default function SettingsHubScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();

  const accounts = useLedgerStore((s) => s.accounts);
  const netWorthMinor = useLedgerStore((s) => s.netWorthMinor);
  const categories = useLedgerStore((s) => s.categories);
  const recurringRules = useLedgerStore((s) => s.recurringRules);
  const defaultCurrency = useSettingsStore((s) => s.defaultCurrency);
  const appTheme = useSettingsStore((s) => s.theme);
  const activeTier = useAiStore(
    (s) => s.capabilities?.activeTier ?? 'tier2_deterministic',
  );

  const items = [
    {
      title: 'Accounts & Wallets',
      subtitle: `${accounts.length} active · Net worth ${formatAmount(netWorthMinor, defaultCurrency)}`,
      route: '/settings/accounts' as const,
      icon: Wallet,
    },
    {
      title: 'Categories & NL Keywords',
      subtitle: `${categories.length} active categories`,
      route: '/settings/categories' as const,
      icon: Tags,
    },
    {
      title: 'Recurring Transactions',
      subtitle: `${recurringRules.length} schedules configured`,
      route: '/settings/recurring' as const,
      icon: Repeat,
    },
    {
      title: 'AI & Voice Engine',
      subtitle: `Active tier: ${formatTierLabel(activeTier)} · Models & Sandbox`,
      route: '/settings/ai' as const,
      icon: Cpu,
    },
    {
      title: 'Widgets & Shortcuts',
      subtitle: 'Quick capture deep links & home screen snapshot',
      route: '/settings/widgets' as const,
      icon: Sparkles,
    },
    {
      title: 'Currency, Theme & Haptics',
      subtitle: `${defaultCurrency} · ${appTheme} theme`,
      route: '/settings/preferences' as const,
      icon: Palette,
    },
    {
      title: 'Export, Backup & Restore',
      subtitle: 'RFC-4180 CSV export & checksummed JSON backup',
      route: '/settings/backup' as const,
      icon: Download,
    },
  ];

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.safe, { backgroundColor: theme.colors.bg.canvas }]}
    >
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Text style={[TYPOGRAPHY.title, { color: theme.colors.text.primary }]}>
          Settings
        </Text>

        <View
          style={[
            styles.privacyBanner,
            theme.shadows.hero,
            {
              backgroundColor: theme.colors.bg.hero,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <View
            style={[
              styles.privacyIconBox,
              { backgroundColor: theme.colors.bg.heroSurface },
            ]}
          >
            <ShieldCheck size={20} color={theme.colors.accent.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.text.heroPrimary },
              ]}
            >
              100% Local &amp; Private
            </Text>
            <Text
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.text.heroSecondary, marginTop: 2 },
              ]}
            >
              All data lives in on-device SQLite. Zero accounts, zero cloud
              APIs, zero telemetry.
            </Text>
          </View>
        </View>

        <View
          style={[
            styles.groupCard,
            theme.shadows.card,
            {
              backgroundColor: theme.colors.bg.surface,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          {items.map((item, idx) => {
            const IconComp = item.icon;
            return (
              <Pressable
                key={item.route}
                testID={`settings-nav-${item.route.split('/').pop()}`}
                accessibilityRole="button"
                onPress={() => router.push(item.route)}
                style={({ pressed }) => [
                  styles.row,
                  idx < items.length - 1
                    ? {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: theme.colors.border.hairline,
                      }
                    : null,
                  { opacity: pressed ? 0.72 : 1 },
                ]}
              >
                <View
                  style={[
                    styles.iconBox,
                    { backgroundColor: theme.colors.bg.subtle },
                  ]}
                >
                  <IconComp size={18} color={theme.colors.accent.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      TYPOGRAPHY.bodyMedium,
                      { color: theme.colors.text.primary },
                    ]}
                  >
                    {item.title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.text.secondary },
                    ]}
                  >
                    {item.subtitle}
                  </Text>
                </View>
                <ChevronRight size={18} color={theme.colors.text.muted} />
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
    gap: 14,
  },
  privacyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
  },
  privacyIconBox: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupCard: {
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 15,
    gap: 12,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
