import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ArrowUp, Mic, Plus, Square, X } from 'lucide-react-native';

import type { CaptureMode } from '../state/useCaptureStore';
import {
  hapticMicStart,
  hapticMicStop,
  TYPOGRAPHY,
  useAppTheme,
} from '../theme';

export interface CaptureDockProps {
  mode: CaptureMode;
  text: string;
  partialTranscript: string;
  audioLevel: number;
  errorMessage?: string | null;
  needsWhisperPrompt?: boolean;
  autoFocus?: boolean;
  hapticsEnabled?: boolean;
  onChangeText: (text: string) => void;
  onSubmitText: () => void;
  onMicPressIn?: () => void;
  onMicPressOut?: () => void;
  onMicTap: () => void;
  onMicCancel?: () => void;
  onManualAdd: () => void;
  onPromptDownloadWhisper?: () => void;
}

const WAVE_WEIGHTS = [0.4, 0.7, 0.95, 0.6, 1.0, 0.75, 0.9, 0.55, 0.35];

function normalizeAudioLevel(level: number): number {
  if (!Number.isFinite(level)) {
    return 0.15;
  }
  // Supports both ExpoSpeech [-2, 10] scale and normalized [0, 1] scale
  if (level >= 0 && level <= 1) {
    return Math.max(0.15, Math.min(1, level));
  }
  const normalized = (level + 2) / 12;
  return Math.max(0.15, Math.min(1, normalized));
}

export function CaptureDock({
  mode,
  text,
  partialTranscript,
  audioLevel,
  errorMessage,
  needsWhisperPrompt = false,
  autoFocus = false,
  hapticsEnabled = true,
  onChangeText,
  onSubmitText,
  onMicPressIn,
  onMicPressOut,
  onMicTap,
  onMicCancel,
  onManualAdd,
  onPromptDownloadWhisper,
}: CaptureDockProps): React.JSX.Element {
  const theme = useAppTheme();
  const isListening = mode === 'listening';
  const isParsing = mode === 'parsing';
  const canSend = text.trim().length > 0 && !isParsing && !isListening;
  const isHoldingMic = useRef(false);

  const [barAnims] = useState(() =>
    WAVE_WEIGHTS.map((w) => new Animated.Value(0.2 * w)),
  );

  useEffect(() => {
    const level = isListening ? normalizeAudioLevel(audioLevel) : 0.15;
    const animations = barAnims.map((anim, idx) =>
      Animated.timing(anim, {
        toValue: Math.max(0.18, level * WAVE_WEIGHTS[idx]),
        duration: 110,
        useNativeDriver: true,
      }),
    );
    const parallel = Animated.parallel(animations);
    parallel.start();
    return () => {
      parallel.stop();
    };
  }, [audioLevel, barAnims, isListening]);

  const handleMicPress = () => {
    if (isHoldingMic.current) {
      return;
    }
    if (isListening) {
      void hapticMicStop(hapticsEnabled);
    } else {
      void hapticMicStart(hapticsEnabled);
    }
    onMicTap();
  };

  const handleMicLongPress = () => {
    if (isListening || isParsing) {
      return;
    }
    isHoldingMic.current = true;
    void hapticMicStart(hapticsEnabled);
    onMicPressIn?.();
  };

  const handleMicPressOut = () => {
    if (!isHoldingMic.current) {
      return;
    }
    isHoldingMic.current = false;
    void hapticMicStop(hapticsEnabled);
    onMicPressOut?.();
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.bg.surface,
          borderColor: theme.colors.border.hairline,
          borderRadius: theme.radii.xl,
        },
      ]}
    >
      {errorMessage ? (
        <View
          testID="capture-error-banner"
          style={[
            styles.banner,
            {
              backgroundColor: theme.colors.semantic.warningSoft,
              borderRadius: theme.radii.md,
            },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.caption,
              { color: theme.colors.text.primary, flex: 1 },
            ]}
          >
            {errorMessage}
          </Text>
          {needsWhisperPrompt && onPromptDownloadWhisper ? (
            <Pressable
              testID="download-whisper-cta"
              accessibilityRole="button"
              onPress={onPromptDownloadWhisper}
              style={[
                styles.whisperCta,
                {
                  backgroundColor: theme.colors.accent.primary,
                  borderRadius: theme.radii.pill,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.micro,
                  { color: theme.colors.accent.onPrimary, fontWeight: '700' },
                ]}
              >
                Download Whisper (32.2 MB)
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {isListening ? (
        <View testID="capture-listening-panel" style={styles.listeningPanel}>
          <View style={styles.waveRow}>
            {barAnims.map((anim, idx) => (
              <Animated.View
                key={idx}
                style={[
                  styles.waveBar,
                  {
                    backgroundColor: theme.colors.accent.primary,
                    transform: [{ scaleY: anim }],
                  },
                ]}
              />
            ))}
          </View>
          <Text
            testID="capture-partial-transcript"
            numberOfLines={2}
            style={[
              TYPOGRAPHY.body,
              {
                color: partialTranscript
                  ? theme.colors.text.primary
                  : theme.colors.text.secondary,
                flex: 1,
                marginLeft: 12,
              },
            ]}
          >
            {partialTranscript || 'Listening offline... speak naturally'}
          </Text>
          {onMicCancel ? (
            <Pressable
              testID="capture-cancel-voice"
              accessibilityRole="button"
              accessibilityLabel="Cancel voice capture"
              onPress={onMicCancel}
              style={[
                styles.iconBtn,
                { backgroundColor: theme.colors.bg.subtle },
              ]}
            >
              <X size={16} color={theme.colors.text.secondary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <View style={styles.inputRow}>
        <Pressable
          testID="capture-manual-add"
          accessibilityRole="button"
          accessibilityLabel="Add manual entry"
          onPress={onManualAdd}
          style={({ pressed }) => [
            styles.iconBtn,
            {
              backgroundColor: theme.colors.bg.subtle,
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <Plus size={18} color={theme.colors.text.primary} />
        </Pressable>

        <TextInput
          testID="capture-text-input"
          value={text}
          onChangeText={onChangeText}
          placeholder="Paid 120 for chai via UPI..."
          placeholderTextColor={theme.colors.text.muted}
          returnKeyType="send"
          autoFocus={autoFocus}
          editable={!isListening && !isParsing}
          onSubmitEditing={() => {
            if (text.trim().length > 0) {
              onSubmitText();
            }
          }}
          style={[
            TYPOGRAPHY.body,
            styles.input,
            {
              color: theme.colors.text.primary,
              backgroundColor: theme.colors.bg.subtle,
              borderRadius: theme.radii.lg,
            },
          ]}
        />

        {canSend ? (
          <Pressable
            testID="capture-send-btn"
            accessibilityRole="button"
            accessibilityLabel="Parse text entry"
            onPress={onSubmitText}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: theme.colors.accent.primary,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <ArrowUp size={20} color={theme.colors.accent.onPrimary} />
          </Pressable>
        ) : (
          <Pressable
            testID="capture-mic-btn"
            accessibilityRole="button"
            accessibilityLabel={
              isListening ? 'Stop voice capture' : 'Start voice capture'
            }
            disabled={isParsing}
            onPress={handleMicPress}
            onLongPress={handleMicLongPress}
            onPressOut={handleMicPressOut}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: isListening
                  ? theme.colors.semantic.expense
                  : theme.colors.accent.primary,
                opacity: pressed || isParsing ? 0.8 : 1,
              },
            ]}
          >
            {isParsing ? (
              <ActivityIndicator
                size="small"
                color={theme.colors.accent.onPrimary}
              />
            ) : isListening ? (
              <Square
                size={16}
                color={theme.colors.accent.onPrimary}
                fill={theme.colors.accent.onPrimary}
              />
            ) : (
              <Mic size={20} color={theme.colors.accent.onPrimary} />
            )}
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    padding: 12,
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -2 },
    elevation: 4,
  },
  banner: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  whisperCta: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  listeningPanel: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  waveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 28,
    gap: 3,
  },
  waveBar: {
    width: 3,
    height: 26,
    borderRadius: 2,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 92,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  primaryBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
