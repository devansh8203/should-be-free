import React, { useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Download, FileSpreadsheet, Upload } from 'lucide-react-native';

import {
  loadExpoDocumentPicker,
  loadExpoFileSystem,
  loadExpoSharing,
} from '../../src/ai';
import type { BackupCounts } from '../../src/services/portability';
import {
  getAppRuntime,
  useLedgerStore,
  useSettingsStore,
} from '../../src/state';
import { getLocalDateIso, TYPOGRAPHY, useAppTheme } from '../../src/theme';

export default function BackupSettingsScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();

  const filters = useLedgerStore((s) => s.filters);
  const refreshAll = useLedgerStore((s) => s.refreshAll);
  const loadSettings = useSettingsStore((s) => s.load);

  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pendingJson, setPendingJson] = useState<string | null>(null);
  const [previewCounts, setPreviewCounts] = useState<BackupCounts | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const writeAndShare = async (
    filename: string,
    contents: string,
    mimeType: string,
  ) => {
    const fs = await loadExpoFileSystem();
    const sharing = await loadExpoSharing();
    if (!fs) {
      throw new Error('File system is unavailable in this runtime.');
    }
    const file = new fs.File(fs.Paths.cache, filename);
    file.write(contents);
    if (sharing && (await sharing.isAvailableAsync())) {
      await sharing.shareAsync(file.uri, {
        mimeType,
        dialogTitle: `Share ${filename}`,
      });
    }
    setStatusMessage(`Exported ${filename}`);
  };

  const handleExportCsv = async (filteredOnly: boolean) => {
    setBusy(true);
    setStatusMessage(null);
    try {
      const csv = await getAppRuntime().controller.portability.exportCsv(
        filteredOnly ? filters : undefined,
      );
      await writeAndShare(
        `should-be-free-${getLocalDateIso()}.csv`,
        csv,
        'text/csv',
      );
    } catch (err) {
      Alert.alert(
        'CSV Export Failed',
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleExportJson = async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      const json =
        await getAppRuntime().controller.portability.exportJsonBackup();
      await writeAndShare(
        `should-be-free-backup-${getLocalDateIso()}.json`,
        json,
        'application/json',
      );
    } catch (err) {
      Alert.alert(
        'Backup Failed',
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePickRestoreFile = async () => {
    setBusy(true);
    setStatusMessage(null);
    setValidationErrors([]);
    try {
      const picker = await loadExpoDocumentPicker();
      const fs = await loadExpoFileSystem();
      if (!picker || !fs) {
        throw new Error('Document picker is unavailable in this runtime.');
      }
      const picked = await picker.getDocumentAsync({
        type: ['application/json', 'text/plain'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets || picked.assets.length === 0) {
        return;
      }
      const file = new fs.File(picked.assets[0].uri);
      const rawJson = await file.text();
      const validation =
        await getAppRuntime().controller.portability.validateBackup(rawJson);

      if (!validation.valid || !validation.counts) {
        setValidationErrors(validation.errors);
        return;
      }

      setPendingJson(rawJson);
      setPreviewCounts(validation.counts);
    } catch (err) {
      Alert.alert(
        'Restore Read Failed',
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingJson) return;
    setBusy(true);
    try {
      const res =
        await getAppRuntime().controller.portability.restoreJsonBackup(
          pendingJson,
        );
      await loadSettings();
      await refreshAll();
      setPendingJson(null);
      setPreviewCounts(null);
      setStatusMessage(
        `Restored ${res.counts.transactions} transactions & ${res.counts.accounts} accounts.`,
      );
    } catch (err) {
      Alert.alert(
        'Restore Failed',
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setBusy(false);
    }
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
          style={[TYPOGRAPHY.heading, { color: theme.colors.text.primary }]}
        >
          Export, Backup & Restore
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {statusMessage ? (
          <View
            testID="backup-status-banner"
            style={[
              styles.banner,
              {
                backgroundColor: theme.colors.semantic.incomeSoft,
                borderRadius: theme.radii.lg,
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.bodyMedium,
                { color: theme.colors.semantic.income },
              ]}
            >
              {statusMessage}
            </Text>
          </View>
        ) : null}

        {validationErrors.length > 0 ? (
          <View
            testID="backup-error-banner"
            style={[
              styles.banner,
              {
                backgroundColor: theme.colors.semantic.expenseSoft,
                borderRadius: theme.radii.lg,
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.semantic.expense },
              ]}
            >
              Invalid Backup File
            </Text>
            {validationErrors.map((e, i) => (
              <Text
                key={i}
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.semantic.expense },
                ]}
              >
                • {e}
              </Text>
            ))}
          </View>
        ) : null}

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
          <View style={styles.rowTitle}>
            <FileSpreadsheet size={18} color={theme.colors.accent.primary} />
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.text.primary },
              ]}
            >
              CSV Export (RFC-4180 UTF-8)
            </Text>
          </View>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Spreadsheet-ready export with formula-injection protection.
          </Text>
          <View style={styles.rowGap}>
            <Pressable
              testID="export-csv-all-btn"
              disabled={busy}
              onPress={() => {
                void handleExportCsv(false);
              }}
              style={[
                styles.actionBtn,
                { backgroundColor: theme.colors.accent.primary },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.accent.onPrimary, fontWeight: '700' },
                ]}
              >
                Export All CSV
              </Text>
            </Pressable>
            <Pressable
              testID="export-csv-filtered-btn"
              disabled={busy}
              onPress={() => {
                void handleExportCsv(true);
              }}
              style={[
                styles.actionBtn,
                { backgroundColor: theme.colors.bg.subtle },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.primary, fontWeight: '700' },
                ]}
              >
                Export Filtered
              </Text>
            </Pressable>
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
          <View style={styles.rowTitle}>
            <Download size={18} color={theme.colors.accent.primary} />
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.text.primary },
              ]}
            >
              Full JSON Backup
            </Text>
          </View>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Includes accounts, categories, recurring rules, budgets, settings,
            and transactions protected by SHA-256 checksum.
          </Text>
          <Pressable
            testID="export-json-btn"
            disabled={busy}
            onPress={() => {
              void handleExportJson();
            }}
            style={[
              styles.actionBtn,
              { backgroundColor: theme.colors.accent.primary },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.accent.onPrimary },
              ]}
            >
              Export JSON Backup
            </Text>
          </Pressable>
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
          <View style={styles.rowTitle}>
            <Upload size={18} color={theme.colors.semantic.warning} />
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.text.primary },
              ]}
            >
              Restore from JSON Backup
            </Text>
          </View>
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Validates schema, foreign keys, and SHA-256 checksum before atomic
            restore.
          </Text>
          <Pressable
            testID="restore-json-btn"
            disabled={busy}
            onPress={() => {
              void handlePickRestoreFile();
            }}
            style={[
              styles.actionBtn,
              { backgroundColor: theme.colors.bg.subtle },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.subheading,
                { color: theme.colors.text.primary },
              ]}
            >
              Choose Backup File (.json)
            </Text>
          </Pressable>
        </View>
      </ScrollView>

      <Modal
        visible={Boolean(previewCounts)}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setPendingJson(null);
          setPreviewCounts(null);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View
            testID="restore-preview-modal"
            style={[
              styles.modalCard,
              { backgroundColor: theme.colors.bg.surface },
            ]}
          >
            <Text
              style={[TYPOGRAPHY.heading, { color: theme.colors.text.primary }]}
            >
              Confirm Atomic Restore
            </Text>
            <Text
              style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
            >
              Replacing current database with verified backup:
            </Text>
            {previewCounts ? (
              <View style={styles.countsBox}>
                <Text
                  style={[
                    TYPOGRAPHY.body,
                    { color: theme.colors.text.primary },
                  ]}
                >
                  • {previewCounts.accounts} accounts{'\n'}•{' '}
                  {previewCounts.categories} categories{'\n'}•{' '}
                  {previewCounts.transactions} transactions{'\n'}•{' '}
                  {previewCounts.budgets} budgets{'\n'}•{' '}
                  {previewCounts.recurringRules} recurring rules
                </Text>
              </View>
            ) : null}
            <View style={styles.rowGap}>
              <Pressable
                onPress={() => {
                  setPendingJson(null);
                  setPreviewCounts(null);
                }}
                style={[
                  styles.actionBtn,
                  { backgroundColor: theme.colors.bg.subtle },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.subheading,
                    { color: theme.colors.text.primary },
                  ]}
                >
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                testID="restore-confirm-btn"
                onPress={() => {
                  void handleConfirmRestore();
                }}
                style={[
                  styles.actionBtn,
                  { backgroundColor: theme.colors.semantic.warning },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.subheading,
                    { color: theme.colors.text.inverse },
                  ]}
                >
                  Restore Now
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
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
  banner: {
    padding: 14,
    gap: 4,
  },
  card: {
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  rowTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    gap: 12,
  },
  countsBox: {
    paddingVertical: 6,
  },
});
