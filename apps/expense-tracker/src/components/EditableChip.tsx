import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AppIcon, TYPOGRAPHY, useAppTheme } from '../theme';

export interface EditableChipProps {
  label: string;
  value: string;
  icon?: string;
  accentColor?: string;
  numeric?: boolean;
  onPress: () => void;
  testID?: string;
}

export function EditableChip({
  label,
  value,
  icon,
  accentColor,
  numeric = false,
  onPress,
  testID,
}: EditableChipProps): React.JSX.Element {
  const theme = useAppTheme();
  const tint = accentColor ?? theme.colors.accent.primary;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: theme.colors.bg.subtle,
          borderColor: theme.colors.border.hairline,
          borderRadius: theme.radii.pill,
          opacity: pressed ? 0.72 : 1,
        },
      ]}
    >
      {icon ? (
        <View style={styles.iconWrap}>
          <AppIcon name={icon} size={14} color={tint} />
        </View>
      ) : null}
      <Text
        style={[
          TYPOGRAPHY.micro,
          { color: theme.colors.text.secondary, marginRight: 4 },
        ]}
      >
        {label}
      </Text>
      <Text
        numberOfLines={1}
        style={[
          numeric ? TYPOGRAPHY.amountSm : TYPOGRAPHY.caption,
          {
            color: theme.colors.text.primary,
            fontWeight: '600',
            maxWidth: 140,
          },
        ]}
      >
        {value}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
  },
  iconWrap: {
    marginRight: 5,
  },
});
