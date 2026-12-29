import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { RotateCcw } from 'lucide-react-native';

import { TYPOGRAPHY, useAppTheme } from '../theme';

export interface UndoToastProps {
  visible: boolean;
  message: string;
  durationMs?: number;
  onUndo: () => void;
  onDismiss: () => void;
}

export function UndoToast({
  visible,
  message,
  durationMs = 5000,
  onUndo,
  onDismiss,
}: UndoToastProps): React.JSX.Element | null {
  const theme = useAppTheme();

  useEffect(() => {
    if (!visible) {
      return;
    }
    const timer = setTimeout(() => {
      onDismiss();
    }, durationMs);
    return () => {
      clearTimeout(timer);
    };
  }, [visible, durationMs, onDismiss, message]);

  if (!visible) {
    return null;
  }

  return (
    <View
      testID="undo-toast"
      style={[
        styles.toast,
        {
          backgroundColor: theme.colors.text.primary,
          borderRadius: theme.radii.pill,
        },
      ]}
    >
      <Text
        numberOfLines={1}
        style={[
          TYPOGRAPHY.bodyMedium,
          { color: theme.colors.text.inverse, flex: 1 },
        ]}
      >
        {message}
      </Text>
      <Pressable
        testID="undo-toast-btn"
        accessibilityRole="button"
        accessibilityLabel="Undo last action"
        onPress={onUndo}
        style={[
          styles.undoBtn,
          {
            backgroundColor: theme.colors.accent.primary,
            borderRadius: theme.radii.pill,
          },
        ]}
      >
        <RotateCcw size={14} color={theme.colors.accent.onPrimary} />
        <Text
          style={[
            TYPOGRAPHY.caption,
            { color: theme.colors.accent.onPrimary, fontWeight: '700' },
          ]}
        >
          Undo
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    bottom: 92,
    left: 16,
    right: 16,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
    zIndex: 100,
  },
  undoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
});
