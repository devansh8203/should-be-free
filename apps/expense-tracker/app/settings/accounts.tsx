import React, { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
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
import { ArrowLeft, Plus, Star, X } from 'lucide-react-native';

import type { AccountDto, AccountType } from '../../src/db/types';
import {
  majorToMinor,
  minorToDecimalString,
  SUPPORTED_CURRENCY_CODES,
} from '../../src/domain/currency';
import { useLedgerStore, useSettingsStore } from '../../src/state';
import {
  ACCOUNT_ICON_OPTIONS,
  AppIcon,
  COLOR_SWATCH_OPTIONS,
  formatAmount,
  TYPOGRAPHY,
  useAppTheme,
} from '../../src/theme';

const ACCOUNT_TYPES: readonly { value: AccountType; label: string }[] = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank' },
  { value: 'credit_card', label: 'Credit Card' },
  { value: 'savings', label: 'Savings' },
  { value: 'other', label: 'Other' },
];

export default function AccountsSettingsScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();

  const accounts = useLedgerStore((s) => s.accounts);
  const archivedAccounts = useLedgerStore((s) => s.archivedAccounts);
  const accountsWithBalances = useLedgerStore((s) => s.accountsWithBalances);
  const netWorthMinor = useLedgerStore((s) => s.netWorthMinor);
  const createAccount = useLedgerStore((s) => s.createAccount);
  const updateAccount = useLedgerStore((s) => s.updateAccount);
  const archiveAccount = useLedgerStore((s) => s.archiveAccount);
  const defaultCurrency = useSettingsStore((s) => s.defaultCurrency);

  const [showArchived, setShowArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AccountDto | null>(null);
  const [name, setName] = useState('');
  const [accType, setAccType] = useState<AccountType>('upi');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [openingMajor, setOpeningMajor] = useState('0');
  const [icon, setIcon] = useState('smartphone');
  const [color, setColor] = useState('#0F766E');
  const [isDefault, setIsDefault] = useState(false);

  const balanceById = useMemo(
    () =>
      new Map(
        accountsWithBalances.map((b) => [b.accountId, b.liveBalanceMinor]),
      ),
    [accountsWithBalances],
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setAccType('upi');
    setCurrency(defaultCurrency);
    setOpeningMajor('0');
    setIcon('smartphone');
    setColor('#0F766E');
    setIsDefault(false);
    setModalOpen(true);
  };

  const openEdit = (acc: AccountDto) => {
    setEditing(acc);
    setName(acc.name);
    setAccType(acc.type);
    setCurrency(acc.currency);
    setOpeningMajor(minorToDecimalString(acc.openingBalanceMinor, acc.currency));
    setIcon(acc.icon);
    setColor(acc.color);
    setIsDefault(acc.isDefault);
    setModalOpen(true);
  };

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      Alert.alert('Name required', 'Enter an account or wallet name.');
      return;
    }
    const parsedBal = Number(openingMajor.trim() || '0');
    const initialMinor = Number.isFinite(parsedBal)
      ? Math.round(
          parsedBal < 0
            ? -majorToMinor(Math.abs(parsedBal), currency)
            : majorToMinor(parsedBal || 0.0001, currency) *
                (parsedBal === 0 ? 0 : 1),
        )
      : 0;

    if (editing) {
      void updateAccount(editing.id, {
        name: trimmed,
        type: accType,
        currency,
        initialBalanceMinor: initialMinor,
        icon,
        color,
        isDefault,
      }).then(() => setModalOpen(false));
    } else {
      void createAccount({
        name: trimmed,
        type: accType,
        currency,
        initialBalanceMinor: initialMinor,
        icon,
        color,
        isDefault,
      }).then(() => setModalOpen(false));
    }
  };

  const handleArchive = (acc: AccountDto) => {
    void archiveAccount(acc.id).catch((err) => {
      Alert.alert(
        'Cannot Archive',
        err instanceof Error ? err.message : String(err),
      );
    });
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
          Accounts & Wallets
        </Text>
        <Pressable
          testID="accounts-add-btn"
          onPress={openCreate}
          style={[
            styles.addBtn,
            { backgroundColor: theme.colors.accent.primary },
          ]}
        >
          <Plus size={16} color={theme.colors.accent.onPrimary} />
          <Text
            style={[
              TYPOGRAPHY.caption,
              { color: theme.colors.accent.onPrimary, fontWeight: '700' },
            ]}
          >
            Add
          </Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View
          style={[
            styles.netWorthCard,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.xl,
            },
          ]}
        >
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Total Net Worth
          </Text>
          <Text
            testID="accounts-net-worth"
            style={[TYPOGRAPHY.amountLg, { color: theme.colors.text.primary }]}
          >
            {formatAmount(netWorthMinor, defaultCurrency)}
          </Text>
        </View>

        {accounts.map((acc) => {
          const liveMinor =
            balanceById.get(acc.id) ?? acc.initialBalanceMinor;
          return (
            <View
              key={acc.id}
              testID={`account-card-${acc.id}`}
              style={[
                styles.accCard,
                {
                  backgroundColor: theme.colors.bg.surface,
                  borderColor: theme.colors.border.hairline,
                  borderRadius: theme.radii.lg,
                },
              ]}
            >
              <View style={styles.accTop}>
                <View
                  style={[
                    styles.iconBadge,
                    { backgroundColor: `${acc.color}18` },
                  ]}
                >
                  <AppIcon name={acc.icon} size={18} color={acc.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={styles.nameRow}>
                    <Text
                      style={[
                        TYPOGRAPHY.subheading,
                        { color: theme.colors.text.primary },
                      ]}
                    >
                      {acc.name}
                    </Text>
                    {acc.isDefault ? (
                      <Star
                        size={14}
                        color={theme.colors.accent.primary}
                        fill={theme.colors.accent.primary}
                      />
                    ) : null}
                  </View>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.text.secondary },
                    ]}
                  >
                    {acc.type.toUpperCase()} · {acc.currency}
                  </Text>
                </View>
                <Text
                  style={[
                    TYPOGRAPHY.amountMd,
                    { color: theme.colors.text.primary },
                  ]}
                >
                  {formatAmount(liveMinor, acc.currency)}
                </Text>
              </View>

              <View style={styles.accActions}>
                <Pressable
                  testID={`edit-account-${acc.id}`}
                  onPress={() => openEdit(acc)}
                  style={[
                    styles.smallBtn,
                    { backgroundColor: theme.colors.bg.subtle },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: theme.colors.text.primary, fontWeight: '600' },
                    ]}
                  >
                    Edit
                  </Text>
                </Pressable>
                <Pressable
                  testID={`archive-account-${acc.id}`}
                  onPress={() => handleArchive(acc)}
                  style={[
                    styles.smallBtn,
                    { backgroundColor: theme.colors.semantic.expenseSoft },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      {
                        color: theme.colors.semantic.expense,
                        fontWeight: '600',
                      },
                    ]}
                  >
                    Archive
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        })}

        {archivedAccounts.length > 0 ? (
          <View style={styles.archivedSection}>
            <Pressable onPress={() => setShowArchived(!showArchived)}>
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.accent.primary, fontWeight: '600' },
                ]}
              >
                {showArchived ? 'Hide' : 'Show'} Archived Accounts (
                {archivedAccounts.length})
              </Text>
            </Pressable>
            {showArchived
              ? archivedAccounts.map((acc) => (
                  <View
                    key={acc.id}
                    style={[
                      styles.accCard,
                      {
                        backgroundColor: theme.colors.bg.subtle,
                        borderColor: theme.colors.border.hairline,
                        borderRadius: theme.radii.lg,
                      },
                    ]}
                  >
                    <View style={styles.accTop}>
                      <Text
                        style={[
                          TYPOGRAPHY.bodyMedium,
                          { color: theme.colors.text.secondary, flex: 1 },
                        ]}
                      >
                        {acc.name} ({acc.currency})
                      </Text>
                      <Pressable
                        onPress={() => {
                          void updateAccount(acc.id, { isArchived: false });
                        }}
                        style={[
                          styles.smallBtn,
                          { backgroundColor: theme.colors.bg.surface },
                        ]}
                      >
                        <Text
                          style={[
                            TYPOGRAPHY.caption,
                            { color: theme.colors.accent.primary },
                          ]}
                        >
                          Restore
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ))
              : null}
          </View>
        ) : null}
      </ScrollView>

      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.colors.bg.surface },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text
                style={[
                  TYPOGRAPHY.heading,
                  { color: theme.colors.text.primary },
                ]}
              >
                {editing ? 'Edit Account' : 'Add Account'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)}>
                <X size={20} color={theme.colors.text.secondary} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll}>
              <TextInput
                testID="account-name-input"
                value={name}
                onChangeText={setName}
                placeholder="Account name (e.g. HDFC Salary)"
                placeholderTextColor={theme.colors.text.muted}
                style={[
                  TYPOGRAPHY.body,
                  styles.input,
                  {
                    color: theme.colors.text.primary,
                    borderColor: theme.colors.border.hairline,
                  },
                ]}
              />

              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Type
              </Text>
              <View style={styles.wrapRow}>
                {ACCOUNT_TYPES.map((t) => (
                  <Pressable
                    key={t.value}
                    onPress={() => setAccType(t.value)}
                    style={[
                      styles.pill,
                      {
                        backgroundColor:
                          accType === t.value
                            ? theme.colors.accent.primary
                            : theme.colors.bg.subtle,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        {
                          color:
                            accType === t.value
                              ? theme.colors.accent.onPrimary
                              : theme.colors.text.primary,
                        },
                      ]}
                    >
                      {t.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Currency
              </Text>
              <View style={styles.wrapRow}>
                {SUPPORTED_CURRENCY_CODES.slice(0, 6).map((code) => (
                  <Pressable
                    key={code}
                    onPress={() => setCurrency(code)}
                    style={[
                      styles.pill,
                      {
                        backgroundColor:
                          currency === code
                            ? theme.colors.accent.primary
                            : theme.colors.bg.subtle,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        {
                          color:
                            currency === code
                              ? theme.colors.accent.onPrimary
                              : theme.colors.text.primary,
                        },
                      ]}
                    >
                      {code}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Opening Balance ({currency})
              </Text>
              <TextInput
                value={openingMajor}
                onChangeText={setOpeningMajor}
                keyboardType="numeric"
                style={[
                  TYPOGRAPHY.amountMd,
                  styles.input,
                  {
                    color: theme.colors.text.primary,
                    borderColor: theme.colors.border.hairline,
                  },
                ]}
              />

              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.text.secondary },
                ]}
              >
                Icon & Color
              </Text>
              <View style={styles.wrapRow}>
                {ACCOUNT_ICON_OPTIONS.map((ic) => (
                  <Pressable
                    key={ic}
                    onPress={() => setIcon(ic)}
                    style={[
                      styles.iconChoice,
                      {
                        backgroundColor:
                          icon === ic
                            ? theme.colors.accent.soft
                            : theme.colors.bg.subtle,
                        borderColor:
                          icon === ic
                            ? theme.colors.accent.primary
                            : 'transparent',
                      },
                    ]}
                  >
                    <AppIcon name={ic} size={18} color={color} />
                  </Pressable>
                ))}
              </View>

              <View style={styles.wrapRow}>
                {COLOR_SWATCH_OPTIONS.map((sw) => (
                  <Pressable
                    key={sw}
                    onPress={() => setColor(sw)}
                    style={[
                      styles.swatch,
                      {
                        backgroundColor: sw,
                        borderWidth: color === sw ? 3 : 0,
                        borderColor: theme.colors.text.primary,
                      },
                    ]}
                  />
                ))}
              </View>

              <View style={styles.switchRow}>
                <Text
                  style={[
                    TYPOGRAPHY.body,
                    { color: theme.colors.text.primary, flex: 1 },
                  ]}
                >
                  Set as default account
                </Text>
                <Switch value={isDefault} onValueChange={setIsDefault} />
              </View>
            </ScrollView>

            <Pressable
              testID="account-save-btn"
              onPress={handleSave}
              style={[
                styles.saveBtn,
                { backgroundColor: theme.colors.accent.primary },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.subheading,
                  { color: theme.colors.accent.onPrimary },
                ]}
              >
                Save Account
              </Text>
            </Pressable>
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
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 28,
    gap: 12,
  },
  netWorthCard: {
    borderWidth: 1,
    padding: 16,
    gap: 4,
  },
  accCard: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  accTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  accActions: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'flex-end',
  },
  smallBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  archivedSection: {
    gap: 8,
    marginTop: 6,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '86%',
    padding: 18,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalScroll: {
    gap: 10,
    paddingBottom: 10,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  iconChoice: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatch: {
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  saveBtn: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
});
