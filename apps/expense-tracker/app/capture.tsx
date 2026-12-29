import React, { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { X } from 'lucide-react-native';

import { CaptureDock, ConfirmSaveSheet } from '../src/components';
import {
  useCaptureStore,
  useLedgerStore,
  useSettingsStore,
} from '../src/state';
import { getLocalDateIso, TYPOGRAPHY, useAppTheme } from '../src/theme';

export default function CaptureScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string }>();
  const captureModeParam = params.mode === 'text' ? 'text' : 'voice';

  const initialized = useLedgerStore((s) => s.initialized);
  const accounts = useLedgerStore((s) => s.accounts);
  const categories = useLedgerStore((s) => s.categories);
  const commitDrafts = useLedgerStore((s) => s.commitDrafts);
  const applyEdit = useLedgerStore((s) => s.applyEdit);
  const applyDelete = useLedgerStore((s) => s.applyDelete);

  const defaultCurrency = useSettingsStore((s) => s.defaultCurrency);
  const hapticsEnabled = useSettingsStore((s) => s.hapticsEnabled);

  const mode = useCaptureStore((s) => s.mode);
  const inputText = useCaptureStore((s) => s.inputText);
  const partialTranscript = useCaptureStore((s) => s.partialTranscript);
  const audioLevel = useCaptureStore((s) => s.audioLevel);
  const errorMessage = useCaptureStore((s) => s.errorMessage);
  const needsWhisperPrompt = useCaptureStore((s) => s.needsWhisperPrompt);
  const parseResult = useCaptureStore((s) => s.parseResult);
  const editableDrafts = useCaptureStore((s) => s.editableDrafts);
  const activeEditProposal = useCaptureStore((s) => s.activeEditProposal);
  const activeDeleteProposal = useCaptureStore((s) => s.activeDeleteProposal);

  const setInputText = useCaptureStore((s) => s.setInputText);
  const startVoice = useCaptureStore((s) => s.startVoice);
  const stopVoice = useCaptureStore((s) => s.stopVoice);
  const cancelVoice = useCaptureStore((s) => s.cancelVoice);
  const submitText = useCaptureStore((s) => s.submitText);
  const openManualDraft = useCaptureStore((s) => s.openManualDraft);
  const updateDraft = useCaptureStore((s) => s.updateDraft);
  const removeDraft = useCaptureStore((s) => s.removeDraft);
  const resetCapture = useCaptureStore((s) => s.reset);

  const triggeredInitialVoiceRef = useRef(false);

  useEffect(() => {
    if (
      initialized &&
      captureModeParam === 'voice' &&
      !triggeredInitialVoiceRef.current
    ) {
      triggeredInitialVoiceRef.current = true;
      void startVoice(getLocalDateIso());
    }
  }, [initialized, captureModeParam, startVoice]);

  const handleClose = () => {
    void cancelVoice();
    resetCapture();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: theme.colors.bg.canvas }]}
    >
      <View style={styles.header}>
        <Text style={[TYPOGRAPHY.title, { color: theme.colors.text.primary }]}>
          Quick Capture
        </Text>
        <Pressable
          testID="capture-close-btn"
          accessibilityRole="button"
          accessibilityLabel="Close quick capture"
          onPress={handleClose}
          style={[
            styles.closeBtn,
            { backgroundColor: theme.colors.bg.subtle },
          ]}
        >
          <X size={20} color={theme.colors.text.primary} />
        </Pressable>
      </View>

      <View style={styles.body}>
        <View
          style={[
            styles.hintCard,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.lg,
            },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.subheading,
              { color: theme.colors.text.primary, marginBottom: 6 },
            ]}
          >
            Speak or type in plain English
          </Text>
          <Text
            style={[
              TYPOGRAPHY.caption,
              { color: theme.colors.text.secondary, lineHeight: 20 },
            ]}
          >
            • &ldquo;Paid 120 for chai and 350 for lunch via UPI&rdquo;{'\n'}•
            &ldquo;Salary 1.2 lakh credited to HDFC&rdquo;{'\n'}• &ldquo;Withdrew
            2000 ATM from SBI&rdquo;{'\n'}• &ldquo;Change last entry to 200&rdquo;
          </Text>
        </View>
      </View>

      <View style={styles.dockWrap}>
        <CaptureDock
          mode={mode}
          text={inputText}
          partialTranscript={partialTranscript}
          audioLevel={audioLevel}
          errorMessage={errorMessage}
          needsWhisperPrompt={needsWhisperPrompt}
          autoFocus={captureModeParam === 'text'}
          hapticsEnabled={hapticsEnabled}
          onChangeText={setInputText}
          onSubmitText={() => {
            void submitText(undefined, getLocalDateIso());
          }}
          onMicPressIn={() => {
            void startVoice(getLocalDateIso());
          }}
          onMicPressOut={() => {
            void stopVoice(getLocalDateIso());
          }}
          onMicTap={() => {
            if (mode === 'listening') {
              void stopVoice(getLocalDateIso());
            } else {
              void startVoice(getLocalDateIso());
            }
          }}
          onMicCancel={() => {
            void cancelVoice();
          }}
          onManualAdd={() => {
            const defaultAcc =
              accounts.find((a) => a.isDefault) ?? accounts[0];
            const defaultCat = categories.find((c) => c.type === 'expense');
            openManualDraft({
              accountId: defaultAcc?.id ?? 'acc_upi',
              accountName: defaultAcc?.name ?? 'UPI',
              categoryId: defaultCat?.id ?? null,
              categoryName: defaultCat?.name ?? 'Other',
              currency: defaultCurrency,
              occurredDate: getLocalDateIso(),
            });
          }}
          onPromptDownloadWhisper={() => {
            router.push('/settings/ai');
          }}
        />
      </View>

      <ConfirmSaveSheet
        visible={mode === 'reviewing'}
        parseResult={parseResult}
        drafts={editableDrafts}
        editProposal={activeEditProposal}
        deleteProposal={activeDeleteProposal}
        accounts={accounts}
        categories={categories}
        defaultCurrency={defaultCurrency}
        hapticsEnabled={hapticsEnabled}
        onUpdateDraft={updateDraft}
        onRemoveDraft={removeDraft}
        onConfirmSave={() => {
          void commitDrafts(editableDrafts).then(() => {
            resetCapture();
          });
        }}
        onConfirmEdit={() => {
          if (activeEditProposal) {
            void applyEdit(activeEditProposal).then(() => {
              resetCapture();
            });
          }
        }}
        onConfirmDelete={() => {
          if (activeDeleteProposal) {
            void applyDelete(activeDeleteProposal).then(() => {
              resetCapture();
            });
          }
        }}
        onCancel={resetCapture}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  hintCard: {
    borderWidth: 1,
    padding: 18,
  },
  dockWrap: {
    paddingHorizontal: 14,
    paddingBottom: 16,
  },
});
