import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Trash2 } from 'lucide-react-native';

import type { AccountDto, CategoryDto, TransactionDto } from '../db/types';
import {
  AppIcon,
  formatAmount,
  formatSignedAmount,
  TYPOGRAPHY,
  useAppTheme,
} from '../theme';

export interface TransactionRowProps {
  transaction: TransactionDto;
  category: CategoryDto | null;
  account: AccountDto | null;
  toAccount?: AccountDto | null;
  onPress: () => void;
  onDelete?: () => void;
}

export function TransactionRow({
  transaction,
  category,
  account,
  toAccount,
  onPress,
  onDelete,
}: TransactionRowProps): React.JSX.Element {
  const theme = useAppTheme();

  const isTransfer = transaction.type === 'transfer';
  const amountColor =
    transaction.type === 'expense'
      ? theme.colors.semantic.expense
      : transaction.type === 'income'
        ? theme.colors.semantic.income
        : theme.colors.semantic.transfer;

  const badgeIcon = isTransfer
    ? 'arrow-left-right'
    : (category?.icon ?? 'circle-ellipsis');
  const badgeColor = isTransfer
    ? theme.colors.semantic.transfer
    : (category?.color ?? theme.colors.accent.primary);
  const badgeBg = isTransfer
    ? theme.colors.semantic.transferSoft
    : `${badgeColor}18`;

  const accountLabel = account?.name ?? transaction.accountName ?? 'Account';
  const toAccountLabel =
    toAccount?.name ?? transaction.toAccountName ?? 'Account';
  const categoryLabel = category?.name ?? transaction.categoryName ?? 'Other';

  const subtitle = isTransfer
    ? `${accountLabel} → ${toAccountLabel}`
    : `${categoryLabel} · ${accountLabel}`;

  const title =
    transaction.merchant ||
    transaction.description ||
    (isTransfer ? 'Self Transfer' : categoryLabel);

  const hasForeignCurrency = transaction.currency !== transaction.baseCurrency;

  return (
    <Pressable
      testID={`tx-row-${transaction.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: theme.colors.bg.surface,
          borderBottomColor: theme.colors.border.hairline,
          opacity: pressed ? 0.72 : 1,
        },
      ]}
    >
      <View style={[styles.badge, { backgroundColor: badgeBg }]}>
        <AppIcon name={badgeIcon} size={18} color={badgeColor} />
      </View>

      <View style={styles.content}>
        <Text
          numberOfLines={1}
          style={[TYPOGRAPHY.bodyMedium, { color: theme.colors.text.primary }]}
        >
          {title}
        </Text>
        <Text
          numberOfLines={1}
          style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
        >
          {subtitle}
        </Text>
      </View>

      <View style={styles.rightCol}>
        <Text
          testID={`tx-amount-${transaction.id}`}
          style={[TYPOGRAPHY.amountMd, { color: amountColor }]}
        >
          {formatSignedAmount(
            transaction.amountMinor,
            transaction.type,
            transaction.currency,
          )}
        </Text>
        {hasForeignCurrency ? (
          <Text
            style={[TYPOGRAPHY.micro, { color: theme.colors.text.secondary }]}
          >
            ≈{' '}
            {formatAmount(
              transaction.baseAmountMinor,
              transaction.baseCurrency,
            )}
          </Text>
        ) : null}
      </View>

      {onDelete ? (
        <Pressable
          testID={`tx-delete-${transaction.id}`}
          accessibilityRole="button"
          accessibilityLabel={`Delete ${title}`}
          onPress={onDelete}
          hitSlop={8}
          style={styles.deleteBtn}
        >
          <Trash2 size={16} color={theme.colors.text.muted} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  badge: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  content: {
    flex: 1,
    gap: 3,
    marginRight: 10,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: 2,
  },
  deleteBtn: {
    marginLeft: 10,
    padding: 4,
  },
});
