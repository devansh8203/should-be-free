import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { ArrowLeft, Mic, RefreshCw, Type } from 'lucide-react-native';

import {
  parseCaptureDeepLink,
  type WidgetSnapshot,
} from '../../src/services/appController';
import { getAppRuntime, hasAppRuntime } from '../../src/state';
import {
  formatAmount,
  getLocalDateIso,
  TYPOGRAPHY,
  useAppTheme,
} from '../../src/theme';

export default function WidgetsSettingsScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();

  const [snapshot, setSnapshot] = useState<WidgetSnapshot | null>(null);
  const [testUrl, setTestUrl] = useState('shouldbefree://capture?mode=voice');
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    if (!hasAppRuntime()) return;
    const snap = await getAppRuntime().controller.widget.getWidgetSnapshot(
      getLocalDateIso(),
    );
    setSnapshot(snap);
  }, []);

  useEffect(() => {
    if (!hasAppRuntime()) return;
    let active = true;
    void getAppRuntime()
      .controller.widget.getWidgetSnapshot(getLocalDateIso())
      .then((snap) => {
        if (active) {
          setSnapshot(snap);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const launchDeepLink = async (url: string) => {
    const parsed = parseCaptureDeepLink(url);
    if (!parsed) {
      setValidationMsg('Invalid deep link. Expected shouldbefree://capture?mode=voice|text');
      return;
    }
    setValidationMsg(`Valid deep link → /capture?mode=${parsed.mode}`);
    try {
      const canOpen = await Linking.canOpenURL(url);
      if (canOpen) {
        await Linking.openURL(url);
        return;
      }
    } catch {
      // Fallback to direct Expo Router push in dev / tests
    }
    router.push(`/capture?mode=${parsed.mode}`);
  };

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
          style={[
            TYPOGRAPHY.heading,
            { color: theme.colors.text.primary, flex: 1 },
          ]}
        >
          Widgets & Shortcuts
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View
          testID="widget-snapshot-card"
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <View style={styles.rowBetween}>
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.text.primary },
              ]}
            >
              Live Widget Snapshot
            </Text>
            <Pressable
              testID="widget-refresh-btn"
              onPress={() => {
                void loadSnapshot();
              }}
            >
              <RefreshCw size={16} color={theme.colors.accent.primary} />
            </Pressable>
          </View>

          {snapshot ? (
            <View style={styles.snapGrid}>
              <View style={styles.snapCell}>
                <Text
                  style={[
                    TYPOGRAPHY.micro,
                    { color: theme.colors.text.secondary },
                  ]}
                >
                  Today Spend
                </Text>
                <Text
                  testID="widget-today-spend"
                  style={[
                    TYPOGRAPHY.amountMd,
                    { color: theme.colors.semantic.expense },
                  ]}
                >
                  {formatAmount(snapshot.todaySpendMinor, snapshot.currency)}
                </Text>
              </View>
              <View style={styles.snapCell}>
                <Text
                  style={[
                    TYPOGRAPHY.micro,
                    { color: theme.colors.text.secondary },
                  ]}
                >
                  Month Spend
                </Text>
                <Text
                  style={[
                    TYPOGRAPHY.amountMd,
                    { color: theme.colors.text.primary },
                  ]}
                >
                  {formatAmount(snapshot.monthSpendMinor, snapshot.currency)}
                </Text>
              </View>
              <View style={styles.snapCell}>
                <Text
                  style={[
                    TYPOGRAPHY.micro,
                    { color: theme.colors.text.secondary },
                  ]}
                >
                  Month Income
                </Text>
                <Text
                  style={[
                    TYPOGRAPHY.amountMd,
                    { color: theme.colors.semantic.income },
                  ]}
                >
                  {formatAmount(snapshot.monthIncomeMinor, snapshot.currency)}
                </Text>
              </View>
              <View style={styles.snapCell}>
                <Text
                  style={[
                    TYPOGRAPHY.micro,
                    { color: theme.colors.text.secondary },
                  ]}
                >
                  Budget Used
                </Text>
                <Text
                  style={[
                    TYPOGRAPHY.amountMd,
                    { color: theme.colors.accent.primary },
                  ]}
                >
                  {snapshot.overallBudgetPct !== null
                    ? `${snapshot.overallBudgetPct}%`
                    : 'Not set'}
                </Text>
              </View>
            </View>
          ) : (
            <Text
              style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
            >
              Loading snapshot...
            </Text>
          )}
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
            Deep-Link Tester
          </Text>
          <View style={styles.rowGap}>
            <Pressable
              testID="widget-launch-voice"
              onPress={() => {
                void launchDeepLink('shouldbefree://capture?mode=voice');
              }}
              style={[
                styles.quickBtn,
                { backgroundColor: theme.colors.accent.primary },
              ]}
            >
              <Mic size={16} color={theme.colors.accent.onPrimary} />
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.accent.onPrimary, fontWeight: '700' },
                ]}
              >
                Voice Capture
              </Text>
            </Pressable>
            <Pressable
              testID="widget-launch-text"
              onPress={() => {
                void launchDeepLink('shouldbefree://capture?mode=text');
              }}
              style={[
                styles.quickBtn,
                { backgroundColor: theme.colors.bg.subtle },
              ]}
            >
              <Type size={16} color={theme.colors.text.primary} />
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.primary, fontWeight: '700' },
                ]}
              >
                Text Capture
              </Text>
            </Pressable>
          </View>

          <TextInput
            testID="widget-custom-url-input"
            value={testUrl}
            onChangeText={setTestUrl}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              TYPOGRAPHY.caption,
              styles.input,
              {
                color: theme.colors.text.primary,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          />
          <Pressable
            testID="widget-test-custom-url-btn"
            onPress={() => {
              void launchDeepLink(testUrl).catch((err) => {
                Alert.alert(
                  'Launch failed',
                  err instanceof Error ? err.message : String(err),
                );
              });
            }}
            style={[
              styles.testBtn,
              { backgroundColor: theme.colors.accent.soft },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.accent.primary },
              ]}
            >
              Test & Launch Deep Link
            </Text>
          </Pressable>
          {validationMsg ? (
            <Text
              testID="widget-validation-msg"
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.text.secondary },
              ]}
            >
              {validationMsg}
            </Text>
          ) : null}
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
            Setup Guide (iOS & Android)
          </Text>
          <Text
            style={[
              TYPOGRAPHY.caption,
              { color: theme.colors.text.secondary, lineHeight: 20 },
            ]}
          >
            • iOS Shortcuts / Action Button / Lock Screen: Create a Shortcut
            with &ldquo;Open URL&rdquo; set to{' '}
            <Text style={{ fontWeight: '700' }}>
              shouldbefree://capture?mode=voice
            </Text>
            .{'\n'}• Android Home Screen / Launcher: Pin a shortcut or task
            opening{' '}
            <Text style={{ fontWeight: '700' }}>
              shouldbefree://capture?mode=text
            </Text>
            .
          </Text>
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
    gap: 12,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  snapGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  snapCell: {
    width: '46%',
    gap: 2,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 10,
  },
  quickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  testBtn: {
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
  },
});
