import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Cpu,
  Download,
  Lock,
  Pause,
  Play,
  ShieldCheck,
  Trash2,
} from 'lucide-react-native';

import type {
  AiProfileSetting,
  PreferredEngineSetting,
  PreferredSttEngineSetting,
} from '../../src/db/types';
import { useAiStore, useSettingsStore } from '../../src/state';
import {
  formatAmount,
  formatByteSize,
  formatTierLabel,
  getLocalDateIso,
  TYPOGRAPHY,
  useAppTheme,
} from '../../src/theme';

const PREFERRED_STT_ENGINES: readonly {
  value: PreferredSttEngineSetting;
  label: string;
  desc: string;
}[] = [
  {
    value: 'auto',
    label: 'Auto (Device Speech → Whisper)',
    desc: 'Uses built-in offline speech first, falls back to Whisper',
  },
  {
    value: 'os_stt',
    label: 'Device Speech Only',
    desc: 'Built-in Apple / Google offline dictation (0 MB)',
  },
  {
    value: 'whisper',
    label: 'Whisper (On-Device)',
    desc: 'Forces your active Whisper model (better for accents)',
  },
];

const DEFAULT_VOICE_LOCALES: readonly { code: string; label: string }[] = [
  { code: 'en-IN', label: 'India (en-IN)' },
  { code: 'en-GB', label: 'UK (en-GB)' },
  { code: 'en-US', label: 'US (en-US)' },
  { code: 'en-AU', label: 'Australia (en-AU)' },
];

const PREFERRED_ENGINES: readonly {
  value: PreferredEngineSetting;
  label: string;
  desc: string;
}[] = [
  {
    value: 'auto',
    label: 'Auto (Best Available)',
    desc: 'Apple FM → Local LLM → Rule Parser',
  },
  {
    value: 'apple_fm',
    label: 'Apple FM (On-Device)',
    desc: 'Built-in iOS system model (0 MB download)',
  },
  {
    value: 'local_llm',
    label: 'Local LLM (Qwen)',
    desc: 'Use your downloaded Light or Smart GGUF model',
  },
  {
    value: 'rule_only',
    label: 'Rule-Only (<10 ms)',
    desc: 'Instant zero-LLM keyword parser',
  },
];

const AI_PROFILES: readonly {
  value: AiProfileSetting;
  label: string;
  desc: string;
}[] = [
  {
    value: 'tier2_only',
    label: 'Rule-Only (<10 ms)',
    desc: 'Instant zero-LLM parser',
  },
  {
    value: 'light',
    label: 'Light (4 GB+)',
    desc: 'Qwen3.5-0.8B · ~533 MB',
  },
  {
    value: 'smart',
    label: 'Smart (6 GB+)',
    desc: 'Qwen3.5-2B · ~1.28 GB',
  },
];

export default function AiSettingsScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();

  const capabilities = useAiStore((s) => s.capabilities);
  const deviceProfile = useAiStore((s) => s.deviceProfile);
  const appleFM = useAiStore((s) => s.appleFMAvailability);
  const osSttLocales = useAiStore((s) => s.osSttLocales);
  const catalog = useAiStore((s) => s.catalog);
  const installedModels = useAiStore((s) => s.installedModels);
  const registryRecords = useAiStore((s) => s.registryRecords);
  const downloadProgressById = useAiStore((s) => s.downloadProgressById);
  const downloadErrorById = useAiStore((s) => s.downloadErrorById);
  const isTestingSandbox = useAiStore((s) => s.isTestingSandbox);
  const sandboxResult = useAiStore((s) => s.sandboxResult);
  const lastSandboxTrace = useAiStore((s) => s.lastSandboxTrace);
  const sandboxError = useAiStore((s) => s.sandboxError);

  const refreshCapabilities = useAiStore((s) => s.refreshCapabilities);
  const downloadModel = useAiStore((s) => s.downloadModel);
  const pauseDownload = useAiStore((s) => s.pauseDownload);
  const resumeDownload = useAiStore((s) => s.resumeDownload);
  const cancelDownload = useAiStore((s) => s.cancelDownload);
  const deleteModel = useAiStore((s) => s.deleteModel);
  const runSandboxTest = useAiStore((s) => s.runSandboxTest);

  const aiProfile = useSettingsStore((s) => s.aiProfile);
  const preferredEngine = useSettingsStore((s) => s.preferredEngine);
  const locale = useSettingsStore((s) => s.locale);
  const activeLlmModelId = useSettingsStore((s) => s.activeLlmModelId);
  const whisperEnabled = useSettingsStore((s) => s.whisperEnabled);
  const preferredSttEngine = useSettingsStore((s) => s.preferredSttEngine);
  const activeWhisperModelId = useSettingsStore((s) => s.activeWhisperModelId);
  const wifiOnlyDownloads = useSettingsStore((s) => s.wifiOnlyDownloads);
  const gpuDisabled = useSettingsStore((s) => s.gpuDisabled);

  const setAiProfile = useSettingsStore((s) => s.setAiProfile);
  const setPreferredEngine = useSettingsStore((s) => s.setPreferredEngine);
  const setLocale = useSettingsStore((s) => s.setLocale);
  const setActiveLlmModelId = useSettingsStore((s) => s.setActiveLlmModelId);
  const setWhisperEnabled = useSettingsStore((s) => s.setWhisperEnabled);
  const setPreferredSttEngine = useSettingsStore(
    (s) => s.setPreferredSttEngine,
  );
  const setActiveWhisperModelId = useSettingsStore(
    (s) => s.setActiveWhisperModelId,
  );
  const setWifiOnlyDownloads = useSettingsStore(
    (s) => s.setWifiOnlyDownloads,
  );
  const setGpuDisabled = useSettingsStore((s) => s.setGpuDisabled);

  const [sandboxInput, setSandboxInput] = useState(
    'Paid 120 for chai and 350 for lunch via UPI',
  );

  const installedIds = useMemo(
    () => new Set(installedModels.map((m) => m.id)),
    [installedModels],
  );
  const registryById = useMemo(
    () => new Map(registryRecords.map((r) => [r.modelId, r])),
    [registryRecords],
  );
  const voiceLocaleOptions = useMemo(() => {
    const seen = new Set(DEFAULT_VOICE_LOCALES.map((l) => l.code.toLowerCase()));
    const extras = osSttLocales
      .filter((code) => code.toLowerCase().startsWith('en-'))
      .filter((code) => {
        const lower = code.toLowerCase();
        if (seen.has(lower)) {
          return false;
        }
        seen.add(lower);
        return true;
      })
      .slice(0, 6)
      .map((code) => ({ code, label: code }));
    return [...DEFAULT_VOICE_LOCALES, ...extras];
  }, [osSttLocales]);
  const hasInstalledWhisper = useMemo(
    () =>
      installedModels.some((m) =>
        catalog.some((c) => c.id === m.id && c.kind === 'whisper_ggml'),
      ),
    [catalog, installedModels],
  );
  const isSelectedLocaleInstalledOffline = useMemo(() => {
    if (osSttLocales.length === 0) {
      return true;
    }
    const target = locale.toLowerCase().replace('_', '-');
    return osSttLocales.some(
      (c) => c.toLowerCase().replace('_', '-') === target,
    );
  }, [locale, osSttLocales]);

  const activeTier = capabilities?.activeTier ?? 'tier2_deterministic';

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
          AI & Voice Engine
        </Text>
        <View
          testID="ai-active-tier-badge"
          style={[
            styles.tierBadge,
            { backgroundColor: theme.colors.accent.soft },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.micro,
              { color: theme.colors.accent.primary, fontWeight: '700' },
            ]}
          >
            {formatTierLabel(activeTier)}
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View
          testID="ai-hardware-card"
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <View style={styles.rowIconTitle}>
            <Cpu size={18} color={theme.colors.accent.primary} />
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.text.primary },
              ]}
            >
              Device Hardware & Speech
            </Text>
          </View>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            RAM:{' '}
            {deviceProfile?.totalRamBytes
              ? formatByteSize(deviceProfile.totalRamBytes)
              : 'Unknown'}{' '}
            · Recommended: {deviceProfile?.recommendedProfile ?? 'light'}
          </Text>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Apple FM: {appleFM?.status ?? 'os_unsupported'} · Speech:{' '}
            {capabilities?.speechProvider ?? 'None detected'}
          </Text>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Offline STT Locales:{' '}
            {osSttLocales.length > 0 ? osSttLocales.join(', ') : 'None installed'}
          </Text>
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
            Preferred Engine
          </Text>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Choose which model parses your entries — even when Apple FM is
            available.
          </Text>
          <View style={styles.profileCol}>
            {PREFERRED_ENGINES.map((eng) => {
              const active = preferredEngine === eng.value;
              return (
                <Pressable
                  key={eng.value}
                  testID={`preferred-engine-${eng.value}`}
                  onPress={() => {
                    void setPreferredEngine(eng.value).then(() =>
                      refreshCapabilities(),
                    );
                  }}
                  style={[
                    styles.profileOption,
                    {
                      backgroundColor: active
                        ? theme.colors.accent.soft
                        : theme.colors.bg.subtle,
                      borderColor: active
                        ? theme.colors.accent.primary
                        : theme.colors.border.hairline,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.bodyMedium,
                      {
                        color: active
                          ? theme.colors.accent.primary
                          : theme.colors.text.primary,
                      },
                    ]}
                  >
                    {eng.label}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.text.secondary },
                    ]}
                  >
                    {eng.desc}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {preferredEngine === 'local_llm' &&
          !installedModels.some((m) =>
            catalog.some((c) => c.id === m.id && c.kind === 'llm_gguf'),
          ) ? (
            <Text
              testID="preferred-engine-local-hint"
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.semantic.expense },
              ]}
            >
              Download a Qwen model below to use Local LLM (falls back to Rule
              Parser until then).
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
            Local LLM Profile
          </Text>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Selects which Qwen GGUF model Local LLM uses when running (or use
            Rule-Only in Auto mode).
          </Text>
          <View style={styles.profileCol}>
            {AI_PROFILES.map((p) => {
              const active = aiProfile === p.value;
              return (
                <Pressable
                  key={p.value}
                  testID={`ai-profile-${p.value}`}
                  onPress={() => {
                    void setAiProfile(p.value).then(() =>
                      refreshCapabilities(),
                    );
                  }}
                  style={[
                    styles.profileOption,
                    {
                      backgroundColor: active
                        ? theme.colors.accent.soft
                        : theme.colors.bg.subtle,
                      borderColor: active
                        ? theme.colors.accent.primary
                        : theme.colors.border.hairline,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.bodyMedium,
                      {
                        color: active
                          ? theme.colors.accent.primary
                          : theme.colors.text.primary,
                      },
                    ]}
                  >
                    {p.label}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.text.secondary },
                    ]}
                  >
                    {p.desc}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  TYPOGRAPHY.bodyMedium,
                  { color: theme.colors.text.primary },
                ]}
              >
                Whisper Offline Speech Fallback
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Used when OS offline speech packs are missing.
              </Text>
            </View>
            <Switch
              testID="ai-whisper-switch"
              value={whisperEnabled}
              onValueChange={(v) => {
                void setWhisperEnabled(v).then(() => refreshCapabilities());
              }}
            />
          </View>

          <View style={styles.switchRow}>
            <Text
              style={[
                TYPOGRAPHY.body,
                { color: theme.colors.text.primary, flex: 1 },
              ]}
            >
              Wi-Fi Only Model Downloads
            </Text>
            <Switch
              testID="ai-wifi-switch"
              value={wifiOnlyDownloads}
              onValueChange={(v) => {
                void setWifiOnlyDownloads(v);
              }}
            />
          </View>

          <View style={styles.switchRow}>
            <Text
              style={[
                TYPOGRAPHY.body,
                { color: theme.colors.text.primary, flex: 1 },
              ]}
            >
              Force CPU Mode (Disable GPU)
            </Text>
            <Switch
              testID="ai-gpu-switch"
              value={gpuDisabled}
              onValueChange={(v) => {
                void setGpuDisabled(v);
              }}
            />
          </View>
        </View>

        <View
          testID="ai-stt-card"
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
            Voice Recognition (STT)
          </Text>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Choose which speech-to-text engine and accent locale listens to your
            voice.
          </Text>
          <View style={styles.profileCol}>
            {PREFERRED_STT_ENGINES.map((stt) => {
              const active = preferredSttEngine === stt.value;
              return (
                <Pressable
                  key={stt.value}
                  testID={`preferred-stt-${stt.value}`}
                  onPress={() => {
                    void setPreferredSttEngine(stt.value).then(() =>
                      refreshCapabilities(),
                    );
                  }}
                  style={[
                    styles.profileOption,
                    {
                      backgroundColor: active
                        ? theme.colors.accent.soft
                        : theme.colors.bg.subtle,
                      borderColor: active
                        ? theme.colors.accent.primary
                        : theme.colors.border.hairline,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.bodyMedium,
                      {
                        color: active
                          ? theme.colors.accent.primary
                          : theme.colors.text.primary,
                      },
                    ]}
                  >
                    {stt.label}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.text.secondary },
                    ]}
                  >
                    {stt.desc}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {preferredSttEngine === 'whisper' && !hasInstalledWhisper ? (
            <Text
              testID="preferred-stt-whisper-hint"
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.semantic.expense },
              ]}
            >
              Download a Whisper model below to use it (falls back to Device
              Speech until then). For Indian & regional accents, try Whisper
              Small Q5_1 (190 MB).
            </Text>
          ) : null}

          <Text
            style={[
              TYPOGRAPHY.caption,
              {
                color: theme.colors.text.secondary,
                fontWeight: '600',
                paddingTop: 4,
              },
            ]}
          >
            Voice Accent / Locale
          </Text>
          <View style={styles.localeWrap}>
            {voiceLocaleOptions.map((opt) => {
              const active =
                locale.toLowerCase().replace('_', '-') ===
                opt.code.toLowerCase().replace('_', '-');
              return (
                <Pressable
                  key={opt.code}
                  testID={`voice-locale-${opt.code}`}
                  onPress={() => {
                    void setLocale(opt.code).then(() => refreshCapabilities());
                  }}
                  style={[
                    styles.localeChip,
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
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {!isSelectedLocaleInstalledOffline &&
          preferredSttEngine !== 'whisper' ? (
            <Text
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.text.secondary },
              ]}
            >
              {locale} isn&apos;t installed offline on this device — Device
              Speech falls back to en-US. Switch to Whisper or download an
              offline pack in system settings.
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
            On-Device Models
          </Text>
          {catalog.map((entry) => {
            const isInstalled = installedIds.has(entry.id);
            const progress = downloadProgressById[entry.id];
            const reg = registryById.get(entry.id);
            const errMsg = downloadErrorById[entry.id];
            const isDownloading = progress?.state === 'downloading';
            const isPaused = progress?.state === 'paused';
            const isActive =
              entry.kind === 'llm_gguf'
                ? activeLlmModelId === entry.id
                : activeWhisperModelId === entry.id;

            return (
              <View
                key={entry.id}
                testID={`model-card-${entry.id}`}
                style={[
                  styles.modelCard,
                  {
                    backgroundColor: theme.colors.bg.canvas,
                    borderColor: isActive
                      ? theme.colors.accent.primary
                      : theme.colors.border.hairline,
                    borderRadius: theme.radii.lg,
                  },
                ]}
              >
                <View style={styles.modelTop}>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        TYPOGRAPHY.bodyMedium,
                        { color: theme.colors.text.primary },
                      ]}
                    >
                      {entry.displayName}
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        { color: theme.colors.text.secondary },
                      ]}
                    >
                      {entry.profile.toUpperCase()} ·{' '}
                      {formatByteSize(entry.sizeBytes)} · Min RAM{' '}
                      {formatByteSize(entry.minRamBytes)}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      {
                        backgroundColor: isInstalled
                          ? theme.colors.semantic.incomeSoft
                          : theme.colors.bg.subtle,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.micro,
                        {
                          color: isInstalled
                            ? theme.colors.semantic.income
                            : theme.colors.text.secondary,
                          fontWeight: '700',
                        },
                      ]}
                    >
                      {isDownloading
                        ? `${Math.round((progress?.progress ?? 0) * 100)}%`
                        : isPaused
                          ? 'Paused'
                          : isInstalled
                            ? isActive
                              ? 'Active'
                              : 'Ready'
                            : reg?.status === 'corrupted'
                              ? 'Corrupted'
                              : 'Not Downloaded'}
                    </Text>
                  </View>
                </View>

                {isDownloading && progress ? (
                  <View
                    style={[
                      styles.progressTrack,
                      { backgroundColor: theme.colors.bg.subtle },
                    ]}
                  >
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${Math.round(progress.progress * 100)}%`,
                          backgroundColor: theme.colors.accent.primary,
                        },
                      ]}
                    />
                  </View>
                ) : null}

                {errMsg ? (
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.semantic.expense },
                    ]}
                  >
                    {errMsg}
                  </Text>
                ) : null}

                <View style={styles.modelActions}>
                  {isDownloading ? (
                    <>
                      <Pressable
                        testID={`model-pause-${entry.id}`}
                        onPress={() => {
                          void pauseDownload(entry.id);
                        }}
                        style={[
                          styles.smallBtn,
                          { backgroundColor: theme.colors.bg.subtle },
                        ]}
                      >
                        <Pause size={14} color={theme.colors.text.primary} />
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            { color: theme.colors.text.primary },
                          ]}
                        >
                          Pause
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          void cancelDownload(entry.id);
                        }}
                        style={[
                          styles.smallBtn,
                          { backgroundColor: theme.colors.semantic.expenseSoft },
                        ]}
                      >
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            { color: theme.colors.semantic.expense },
                          ]}
                        >
                          Cancel
                        </Text>
                      </Pressable>
                    </>
                  ) : isPaused ? (
                    <Pressable
                      testID={`model-resume-${entry.id}`}
                      onPress={() => {
                        void resumeDownload(entry.id);
                      }}
                      style={[
                        styles.smallBtn,
                        { backgroundColor: theme.colors.accent.primary },
                      ]}
                    >
                      <Play size={14} color={theme.colors.accent.onPrimary} />
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          { color: theme.colors.accent.onPrimary },
                        ]}
                      >
                        Resume
                      </Text>
                    </Pressable>
                  ) : isInstalled ? (
                    <>
                      {!isActive ? (
                        <Pressable
                          testID={`model-activate-${entry.id}`}
                          onPress={() => {
                            if (entry.kind === 'llm_gguf') {
                              void setActiveLlmModelId(entry.id);
                            } else {
                              void setActiveWhisperModelId(entry.id);
                            }
                          }}
                          style={[
                            styles.smallBtn,
                            { backgroundColor: theme.colors.accent.soft },
                          ]}
                        >
                          <Text
                            style={[
                              TYPOGRAPHY.caption,
                              {
                                color: theme.colors.accent.primary,
                                fontWeight: '700',
                              },
                            ]}
                          >
                            Set Active
                          </Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        testID={`model-delete-${entry.id}`}
                        onPress={() => {
                          void deleteModel(entry.id);
                        }}
                        style={[
                          styles.smallBtn,
                          { backgroundColor: theme.colors.semantic.expenseSoft },
                        ]}
                      >
                        <Trash2
                          size={14}
                          color={theme.colors.semantic.expense}
                        />
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            { color: theme.colors.semantic.expense },
                          ]}
                        >
                          Delete
                        </Text>
                      </Pressable>
                    </>
                  ) : (
                    <Pressable
                      testID={`model-download-${entry.id}`}
                      onPress={() => {
                        void downloadModel(entry.id);
                      }}
                      style={[
                        styles.smallBtn,
                        { backgroundColor: theme.colors.accent.primary },
                      ]}
                    >
                      <Download
                        size={14}
                        color={theme.colors.accent.onPrimary}
                      />
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          {
                            color: theme.colors.accent.onPrimary,
                            fontWeight: '700',
                          },
                        ]}
                      >
                        Download
                      </Text>
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}
        </View>

        <View
          testID="ai-privacy-panel"
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.accent.soft,
              borderColor: theme.colors.accent.primary,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <View style={styles.rowIconTitle}>
            <Lock size={16} color={theme.colors.accent.primary} />
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.accent.primary },
              ]}
            >
              Privacy Guarantee
            </Text>
          </View>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.primary }]}
          >
            • Apple Private Cloud Compute: disabled (`privateCloudCompute:
            false`){'\n'}• Speech Recognition: `requiresOnDeviceRecognition:
            true`{'\n'}• Local Inference: `llama.rn` & `whisper.rn` run 100%
            offline{'\n'}• Zero telemetry, analytics, or background network calls
          </Text>
        </View>

        <View
          testID="ai-sandbox-card"
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <View style={styles.rowIconTitle}>
            <ShieldCheck size={18} color={theme.colors.accent.primary} />
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.text.primary },
              ]}
            >
              Live Test Parser Sandbox
            </Text>
          </View>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Tests the active 3-tier pipeline without saving any transactions to
            your ledger.
          </Text>

          <TextInput
            testID="sandbox-input"
            value={sandboxInput}
            onChangeText={setSandboxInput}
            placeholder="Enter a test sentence..."
            placeholderTextColor={theme.colors.text.muted}
            multiline
            style={[
              TYPOGRAPHY.body,
              styles.sandboxInput,
              {
                color: theme.colors.text.primary,
                borderColor: theme.colors.border.hairline,
              },
            ]}
          />

          <Pressable
            testID="sandbox-run-btn"
            disabled={isTestingSandbox}
            onPress={() => {
              void runSandboxTest(sandboxInput, getLocalDateIso());
            }}
            style={[
              styles.runBtn,
              { backgroundColor: theme.colors.accent.primary },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.accent.onPrimary },
              ]}
            >
              {isTestingSandbox ? 'Running...' : 'Run Parser Test'}
            </Text>
          </Pressable>

          {sandboxError ? (
            <Text
              style={[
                TYPOGRAPHY.caption,
                { color: theme.colors.semantic.expense },
              ]}
            >
              {sandboxError}
            </Text>
          ) : null}

          {sandboxResult ? (
            <View
              testID="sandbox-result-box"
              style={[
                styles.sandboxOutput,
                { backgroundColor: theme.colors.bg.subtle },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.accent.primary, fontWeight: '700' },
                ]}
              >
                Tier Used: {formatTierLabel(sandboxResult.tierUsed)} ·{' '}
                {sandboxResult.totalLatencyMs} ms
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.primary },
                ]}
              >
                Drafts: {sandboxResult.drafts.length} · Edits:{' '}
                {sandboxResult.editProposals.length} · Deletes:{' '}
                {sandboxResult.deleteProposals.length}
              </Text>
              {sandboxResult.drafts.map((d) => (
                <Text
                  key={d.id}
                  style={[
                    TYPOGRAPHY.micro,
                    { color: theme.colors.text.primary },
                  ]}
                >
                  • [{d.type}] {d.description} —{' '}
                  {formatAmount(d.amountMinor, d.currency)} ({d.accountName} /{' '}
                  {d.categoryName ?? 'Transfer'} · {d.occurredDate})
                </Text>
              ))}
              {lastSandboxTrace.map((t, idx) => (
                <Text
                  key={`${t.tier}-${idx}`}
                  style={[
                    TYPOGRAPHY.micro,
                    { color: theme.colors.text.secondary },
                  ]}
                >
                  Trace: {t.tier} → {t.status} ({t.latencyMs} ms
                  {t.reason ? `, ${t.reason}` : ''})
                </Text>
              ))}
            </View>
          ) : null}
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
  tierBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 32,
    gap: 14,
  },
  card: {
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  rowIconTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  profileCol: {
    gap: 8,
  },
  profileOption: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 2,
  },
  localeWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  localeChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 4,
  },
  modelCard: {
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  modelTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  modelActions: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'flex-end',
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  sandboxInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    minHeight: 60,
  },
  runBtn: {
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  sandboxOutput: {
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
});
