import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { BudgetProgressDto } from '../domain/budgets';
import { AppIcon, formatAmount, TYPOGRAPHY, useAppTheme } from '../theme';

export interface BudgetCardProps {
  budgetProgress: BudgetProgressDto;
  categoryName?: string;
  categoryColor?: string;
  categoryIcon?: string;
  currency: string;
  onPressEdit: () => void;
}

export function BudgetCard({
  budgetProgress,
  categoryName,
  categoryColor,
  categoryIcon,
  currency,
  onPressEdit,
}: BudgetCardProps): React.JSX.Element {
  const theme = useAppTheme();

  const statusColor =
    budgetProgress.status === 'over'
      ? theme.colors.semantic.expense
      : budgetProgress.status === 'warning'
        ? theme.colors.semantic.warning
        : theme.colors.semantic.income;

  const statusBg =
    budgetProgress.status === 'over'
      ? theme.colors.semantic.expenseSoft
      : budgetProgress.status === 'warning'
        ? theme.colors.semantic.warningSoft
        : theme.colors.semantic.incomeSoft;

  const displayTitle =
    categoryName ??
    (budgetProgress.categoryId === null ? 'Overall Monthly Budget' : 'Category');
  const clampedPct = Math.max(0, Math.min(100, budgetProgress.percentUsed));
  const isOver = budgetProgress.remainingMinor < 0;

  return (
    <Pressable
      testID={`budget-card-${budgetProgress.id}`}
      accessibilityRole="button"
      onPress={onPressEdit}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: theme.colors.bg.surface,
          borderColor: theme.colors.border.hairline,
          borderRadius: theme.radii.lg,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <View style={styles.topRow}>
        <View style={styles.titleRow}>
          <View
            style={[
              styles.iconPill,
              {
                backgroundColor: `${categoryColor ?? theme.colors.accent.primary}18`,
              },
            ]}
          >
            <AppIcon
              name={categoryIcon ?? 'piggy-bank'}
              size={16}
              color={categoryColor ?? theme.colors.accent.primary}
            />
          </View>
          <Text
            numberOfLines={1}
            style={[
              TYPOGRAPHY.subheading,
              { color: theme.colors.text.primary, flexShrink: 1 },
            ]}
          >
            {displayTitle}
          </Text>
          {budgetProgress.isInherited ? (
            <View
              style={[
                styles.badge,
                {
                  backgroundColor: theme.colors.bg.subtle,
                  borderRadius: theme.radii.pill,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.micro,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Default
              </Text>
            </View>
          ) : null}
        </View>

        <View
          style={[
            styles.pctPill,
            { backgroundColor: statusBg, borderRadius: theme.radii.pill },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.amountSm,
              { color: statusColor, fontWeight: '700' },
            ]}
          >
            {budgetProgress.percentUsed}%
          </Text>
        </View>
      </View>

      <View
        style={[
          styles.track,
          {
            backgroundColor: theme.colors.bg.subtle,
            borderRadius: theme.radii.pill,
          },
        ]}
      >
        <View
          testID={`budget-progress-fill-${budgetProgress.id}`}
          style={[
            styles.fill,
            {
              width: `${clampedPct}%`,
              backgroundColor: statusColor,
              borderRadius: theme.radii.pill,
            },
          ]}
        />
      </View>

      <View style={styles.bottomRow}>
        <Text
          style={[TYPOGRAPHY.amountSm, { color: theme.colors.text.primary }]}
        >
          {formatAmount(budgetProgress.spentMinor, currency)}
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            {' '}
            / {formatAmount(budgetProgress.limitMinor, currency)}
          </Text>
        </Text>

        <Text style={[TYPOGRAPHY.caption, { color: statusColor }]}>
          {isOver
            ? `Over by ${formatAmount(Math.abs(budgetProgress.remainingMinor), currency)}`
            : `${formatAmount(budgetProgress.remainingMinor, currency)} left`}
        </Text>
      </View>

      {budgetProgress.safeToSpendMinor > 0 ? (
        <Text
          style={[
            TYPOGRAPHY.micro,
            { color: theme.colors.text.secondary, marginTop: 2 },
          ]}
        >
          Safe to spend: {formatAmount(budgetProgress.safeToSpendMinor, currency)}
          /day
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  iconPill: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  pctPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  track: {
    height: 8,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
