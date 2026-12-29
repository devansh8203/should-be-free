import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ArrowRight, Trash2, X } from 'lucide-react-native';

import type {
  AccountDto,
  CategoryDto,
  TransactionType,
} from '../db/types';
import { isValidCalendarDate } from '../db/utils';
import {
  computeBaseAmountMinor,
  getOfflineFallbackRate,
  majorToMinor,
  minorToDecimalString,
  SUPPORTED_CURRENCY_CODES,
} from '../domain/currency';
import type {
  DeleteProposal,
  EditProposal,
  MappedCaptureResult,
  TransactionDraft,
} from '../domain/draftMapper';
import {
  addLocalCalendarDays,
  formatAmount,
  formatSignedAmount,
  formatTierLabel,
  getLocalDateIso,
  hapticChipSelect,
  hapticDeleteWarning,
  hapticSaveSuccess,
  TYPOGRAPHY,
  useAppTheme,
} from '../theme';
import { EditableChip } from './EditableChip';

export interface ConfirmSaveSheetProps {
  visible: boolean;
  parseResult: MappedCaptureResult | null;
  drafts: TransactionDraft[];
  editProposal: EditProposal | null;
  deleteProposal: DeleteProposal | null;
  accounts: AccountDto[];
  categories: CategoryDto[];
  defaultCurrency: string;
  hapticsEnabled?: boolean;
  onUpdateDraft: (draftId: string, patch: Partial<TransactionDraft>) => void;
  onRemoveDraft: (draftId: string) => void;
  onConfirmSave: () => void;
  onConfirmEdit: () => void;
  onConfirmDelete: () => void;
  onCancel: () => void;
}

type ActiveEditor =
  | { kind: 'amount'; draftId: string; rawText: string }
  | { kind: 'currency'; draftId: string }
  | { kind: 'category'; draftId: string }
  | { kind: 'account'; draftId: string }
  | { kind: 'toAccount'; draftId: string }
  | { kind: 'date'; draftId: string; rawDate: string }
  | null;

const TYPES_ORDER: readonly TransactionType[] = [
  'expense',
  'income',
  'transfer',
];

function formatTypeLabel(t: TransactionType): string {
  return t === 'expense' ? 'Expense' : t === 'income' ? 'Income' : 'Transfer';
}

export function ConfirmSaveSheet({
  visible,
  parseResult,
  drafts,
  editProposal,
  deleteProposal,
  accounts,
  categories,
  defaultCurrency,
  hapticsEnabled = true,
  onUpdateDraft,
  onRemoveDraft,
  onConfirmSave,
  onConfirmEdit,
  onConfirmDelete,
  onCancel,
}: ConfirmSaveSheetProps): React.JSX.Element | null {
  const theme = useAppTheme();
  const [editor, setEditor] = useState<ActiveEditor>(null);
  const todayIso = getLocalDateIso();
  const yesterdayIso = addLocalCalendarDays(todayIso, -1);

  const totalMinor = useMemo(() => {
    return drafts.reduce((sum, d) => {
      if (d.currency === defaultCurrency) {
        return sum + d.amountMinor;
      }
      const rate = getOfflineFallbackRate(d.currency, defaultCurrency) ?? 1;
      const converted = computeBaseAmountMinor(
        d.amountMinor,
        d.currency,
        defaultCurrency,
        rate,
      );
      return sum + converted.baseAmountMinor;
    }, 0);
  }, [drafts, defaultCurrency]);

  if (!visible) {
    return null;
  }

  const tierLabel = parseResult
    ? formatTierLabel(parseResult.tierUsed)
    : 'Manual Entry';
  const latencyText = parseResult ? `${parseResult.totalLatencyMs} ms` : '0 ms';

  const cycleDraftType = (draft: TransactionDraft) => {
    void hapticChipSelect(hapticsEnabled);
    const idx = TYPES_ORDER.indexOf(draft.type);
    const nextType = TYPES_ORDER[(idx + 1) % TYPES_ORDER.length];
    if (nextType === 'transfer') {
      const otherAcc =
        accounts.find((a) => a.id !== draft.accountId) ?? accounts[0];
      onUpdateDraft(draft.id, {
        type: 'transfer',
        categoryId: null,
        categoryName: 'Transfer',
        toAccountId: otherAcc?.id ?? null,
        toAccountName: otherAcc?.name ?? null,
      });
    } else {
      const defaultCat =
        categories.find((c) => c.type === nextType && !c.isArchived) ??
        categories.find((c) => c.type === nextType);
      onUpdateDraft(draft.id, {
        type: nextType,
        toAccountId: null,
        toAccountName: null,
        categoryId: defaultCat?.id ?? null,
        categoryName: defaultCat?.name ?? null,
      });
    }
  };

  const renderInlineEditor = () => {
    if (!editor) {
      return null;
    }
    const targetDraft = drafts.find((d) => d.id === editor.draftId);
    if (!targetDraft) {
      return null;
    }

    if (editor.kind === 'amount') {
      return (
        <View
          testID="inline-amount-editor"
          style={[
            styles.editorBox,
            {
              backgroundColor: theme.colors.bg.subtle,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.md,
            },
          ]}
        >
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Edit amount ({targetDraft.currency})
          </Text>
          <View style={styles.editorRow}>
            <TextInput
              testID="inline-amount-input"
              value={editor.rawText}
              onChangeText={(txt) => setEditor({ ...editor, rawText: txt })}
              keyboardType="decimal-pad"
              autoFocus
              style={[
                TYPOGRAPHY.amountMd,
                styles.editorInput,
                {
                  color: theme.colors.text.primary,
                  backgroundColor: theme.colors.bg.surface,
                  borderColor: theme.colors.border.hairline,
                },
              ]}
            />
            <Pressable
              testID="inline-amount-apply"
              onPress={() => {
                const parsed = Number(editor.rawText.trim());
                if (Number.isFinite(parsed) && parsed > 0) {
                  onUpdateDraft(targetDraft.id, {
                    amountMinor: majorToMinor(parsed, targetDraft.currency),
                  });
                }
                setEditor(null);
              }}
              style={[
                styles.applySmallBtn,
                { backgroundColor: theme.colors.accent.primary },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.accent.onPrimary, fontWeight: '700' },
                ]}
              >
                Done
              </Text>
            </Pressable>
          </View>
        </View>
      );
    }

    if (editor.kind === 'currency') {
      return (
        <View
          testID="inline-currency-picker"
          style={[
            styles.editorBox,
            {
              backgroundColor: theme.colors.bg.subtle,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.md,
            },
          ]}
        >
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Select currency
          </Text>
          <View style={styles.pickerWrap}>
            {SUPPORTED_CURRENCY_CODES.map((code) => (
              <Pressable
                key={code}
                testID={`pick-currency-${code}`}
                onPress={() => {
                  const major = Number(
                    minorToDecimalString(
                      targetDraft.amountMinor,
                      targetDraft.currency,
                    ),
                  );
                  onUpdateDraft(targetDraft.id, {
                    currency: code,
                    amountMinor: majorToMinor(major || 1, code),
                  });
                  setEditor(null);
                }}
                style={[
                  styles.pickerPill,
                  {
                    backgroundColor:
                      targetDraft.currency === code
                        ? theme.colors.accent.primary
                        : theme.colors.bg.surface,
                    borderColor: theme.colors.border.hairline,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    {
                      color:
                        targetDraft.currency === code
                          ? theme.colors.accent.onPrimary
                          : theme.colors.text.primary,
                      fontWeight: '600',
                    },
                  ]}
                >
                  {code}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      );
    }

    if (editor.kind === 'category') {
      const matchingCats = categories.filter(
        (c) => !c.isArchived && c.type === targetDraft.type,
      );
      return (
        <View
          testID="inline-category-picker"
          style={[
            styles.editorBox,
            {
              backgroundColor: theme.colors.bg.subtle,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.md,
            },
          ]}
        >
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            Select category
          </Text>
          <View style={styles.pickerWrap}>
            {matchingCats.map((cat) => (
              <Pressable
                key={cat.id}
                testID={`pick-category-${cat.id}`}
                onPress={() => {
                  onUpdateDraft(targetDraft.id, {
                    categoryId: cat.id,
                    categoryName: cat.name,
                  });
                  setEditor(null);
                }}
                style={[
                  styles.pickerPill,
                  {
                    backgroundColor:
                      targetDraft.categoryId === cat.id
                        ? theme.colors.accent.primary
                        : theme.colors.bg.surface,
                    borderColor: theme.colors.border.hairline,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    {
                      color:
                        targetDraft.categoryId === cat.id
                          ? theme.colors.accent.onPrimary
                          : theme.colors.text.primary,
                    },
                  ]}
                >
                  {cat.name}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      );
    }

    if (editor.kind === 'account' || editor.kind === 'toAccount') {
      const isTo = editor.kind === 'toAccount';
      const availableAccounts = accounts.filter((a) =>
        isTo ? !a.isArchived && a.id !== targetDraft.accountId : !a.isArchived,
      );
      return (
        <View
          testID="inline-account-picker"
          style={[
            styles.editorBox,
            {
              backgroundColor: theme.colors.bg.subtle,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.md,
            },
          ]}
        >
          <Text
            style={[TYPOGRAPHY.caption, { color: theme.colors.text.secondary }]}
          >
            {isTo ? 'Select destination account' : 'Select account'}
          </Text>
          <View style={styles.pickerWrap}>
            {availableAccounts.map((acc) => {
              const selected = isTo
                ? targetDraft.toAccountId === acc.id
                : targetDraft.accountId === acc.id;
              return (
                <Pressable
                  key={acc.id}
                  testID={`pick-account-${acc.id}`}
                  onPress={() => {
                    if (isTo) {
                      onUpdateDraft(targetDraft.id, {
                        toAccountId: acc.id,
                        toAccountName: acc.name,
                      });
                    } else {
                      onUpdateDraft(targetDraft.id, {
                        accountId: acc.id,
                        accountName: acc.name,
                      });
                    }
                    setEditor(null);
                  }}
                  style={[
                    styles.pickerPill,
                    {
                      backgroundColor: selected
                        ? theme.colors.accent.primary
                        : theme.colors.bg.surface,
                      borderColor: theme.colors.border.hairline,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      {
                        color: selected
                          ? theme.colors.accent.onPrimary
                          : theme.colors.text.primary,
                      },
                    ]}
                  >
                    {acc.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      );
    }

    if (editor.kind === 'date') {
      return (
        <View
          testID="inline-date-picker"
          style={[
            styles.editorBox,
            {
              backgroundColor: theme.colors.bg.subtle,
              borderColor: theme.colors.border.hairline,
              borderRadius: theme.radii.md,
            },
          ]}
        >
          <View style={styles.pickerWrap}>
            <Pressable
              testID="pick-date-today"
              onPress={() => {
                onUpdateDraft(targetDraft.id, { occurredDate: todayIso });
                setEditor(null);
              }}
              style={[
                styles.pickerPill,
                {
                  backgroundColor: theme.colors.bg.surface,
                  borderColor: theme.colors.border.hairline,
                },
              ]}
            >
              <Text
                style={[TYPOGRAPHY.caption, { color: theme.colors.text.primary }]}
              >
                Today ({todayIso})
              </Text>
            </Pressable>
            <Pressable
              testID="pick-date-yesterday"
              onPress={() => {
                onUpdateDraft(targetDraft.id, { occurredDate: yesterdayIso });
                setEditor(null);
              }}
              style={[
                styles.pickerPill,
                {
                  backgroundColor: theme.colors.bg.surface,
                  borderColor: theme.colors.border.hairline,
                },
              ]}
            >
              <Text
                style={[TYPOGRAPHY.caption, { color: theme.colors.text.primary }]}
              >
                Yesterday ({yesterdayIso})
              </Text>
            </Pressable>
          </View>
          <View style={styles.editorRow}>
            <TextInput
              testID="inline-date-input"
              value={editor.rawDate}
              onChangeText={(txt) => setEditor({ ...editor, rawDate: txt })}
              placeholder="YYYY-MM-DD"
              style={[
                TYPOGRAPHY.body,
                styles.editorInput,
                {
                  color: theme.colors.text.primary,
                  backgroundColor: theme.colors.bg.surface,
                  borderColor: theme.colors.border.hairline,
                },
              ]}
            />
            <Pressable
              testID="inline-date-apply"
              onPress={() => {
                const candidate = editor.rawDate.trim();
                if (isValidCalendarDate(candidate)) {
                  onUpdateDraft(targetDraft.id, { occurredDate: candidate });
                }
                setEditor(null);
              }}
              style={[
                styles.applySmallBtn,
                { backgroundColor: theme.colors.accent.primary },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: theme.colors.accent.onPrimary, fontWeight: '700' },
                ]}
              >
                Set
              </Text>
            </Pressable>
          </View>
        </View>
      );
    }

    return null;
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onCancel}
    >
      <View style={styles.backdrop}>
        <Pressable style={styles.backdropTap} onPress={onCancel} />
        <View
          testID="confirm-save-sheet"
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.bg.surface,
              borderColor: theme.colors.border.hairline,
            },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.tierRow}>
              <View
                style={[
                  styles.tierBadge,
                  {
                    backgroundColor: theme.colors.accent.soft,
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <Text
                  testID="confirm-tier-badge"
                  style={[
                    TYPOGRAPHY.micro,
                    { color: theme.colors.accent.primary, fontWeight: '700' },
                  ]}
                >
                  {tierLabel}
                </Text>
              </View>
              <Text
                testID="confirm-latency-label"
                style={[
                  TYPOGRAPHY.micro,
                  { color: theme.colors.text.secondary },
                ]}
              >
                {latencyText}
              </Text>
            </View>

            <Pressable
              testID="confirm-cancel-btn"
              accessibilityRole="button"
              accessibilityLabel="Close review sheet"
              onPress={onCancel}
              style={styles.closeBtn}
            >
              <X size={20} color={theme.colors.text.secondary} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {drafts.length > 0 ? (
              <>
                {drafts.map((draft, index) => (
                  <View
                    key={draft.id}
                    testID={`draft-card-${draft.id}`}
                    style={[
                      styles.draftCard,
                      {
                        backgroundColor: theme.colors.bg.canvas,
                        borderColor: theme.colors.border.hairline,
                        borderRadius: theme.radii.lg,
                      },
                    ]}
                  >
                    <View style={styles.draftTopRow}>
                      <TextInput
                        testID={`draft-desc-input-${index}`}
                        value={draft.description}
                        onChangeText={(txt) =>
                          onUpdateDraft(draft.id, { description: txt })
                        }
                        placeholder="Merchant or description"
                        placeholderTextColor={theme.colors.text.muted}
                        style={[
                          TYPOGRAPHY.subheading,
                          { color: theme.colors.text.primary, flex: 1 },
                        ]}
                      />
                      {drafts.length > 1 ? (
                        <Pressable
                          testID={`remove-draft-${draft.id}`}
                          accessibilityRole="button"
                          accessibilityLabel="Remove item"
                          onPress={() => onRemoveDraft(draft.id)}
                          hitSlop={8}
                        >
                          <Trash2
                            size={16}
                            color={theme.colors.semantic.expense}
                          />
                        </Pressable>
                      ) : null}
                    </View>

                    <View style={styles.chipsWrap}>
                      <EditableChip
                        testID={`chip-type-${index}`}
                        label="Type"
                        value={formatTypeLabel(draft.type)}
                        accentColor={
                          draft.type === 'expense'
                            ? theme.colors.semantic.expense
                            : draft.type === 'income'
                              ? theme.colors.semantic.income
                              : theme.colors.semantic.transfer
                        }
                        onPress={() => cycleDraftType(draft)}
                      />

                      <EditableChip
                        testID={`chip-amount-${index}`}
                        label="Amount"
                        numeric
                        value={formatAmount(draft.amountMinor, draft.currency)}
                        onPress={() => {
                          void hapticChipSelect(hapticsEnabled);
                          setEditor({
                            kind: 'amount',
                            draftId: draft.id,
                            rawText: minorToDecimalString(
                              draft.amountMinor,
                              draft.currency,
                            ),
                          });
                        }}
                      />

                      <EditableChip
                        testID={`chip-currency-${index}`}
                        label="Currency"
                        value={draft.currency}
                        onPress={() => {
                          void hapticChipSelect(hapticsEnabled);
                          setEditor({ kind: 'currency', draftId: draft.id });
                        }}
                      />

                      {draft.type !== 'transfer' ? (
                        <EditableChip
                          testID={`chip-category-${index}`}
                          label="Category"
                          value={draft.categoryName ?? 'Other'}
                          onPress={() => {
                            void hapticChipSelect(hapticsEnabled);
                            setEditor({ kind: 'category', draftId: draft.id });
                          }}
                        />
                      ) : null}

                      <EditableChip
                        testID={`chip-account-${index}`}
                        label={draft.type === 'transfer' ? 'From' : 'Account'}
                        value={draft.accountName}
                        onPress={() => {
                          void hapticChipSelect(hapticsEnabled);
                          setEditor({ kind: 'account', draftId: draft.id });
                        }}
                      />

                      {draft.type === 'transfer' ? (
                        <EditableChip
                          testID={`chip-to-account-${index}`}
                          label="To"
                          value={draft.toAccountName ?? 'Select account'}
                          onPress={() => {
                            void hapticChipSelect(hapticsEnabled);
                            setEditor({ kind: 'toAccount', draftId: draft.id });
                          }}
                        />
                      ) : null}

                      <EditableChip
                        testID={`chip-date-${index}`}
                        label="Date"
                        value={
                          draft.occurredDate === todayIso
                            ? 'Today'
                            : draft.occurredDate === yesterdayIso
                              ? 'Yesterday'
                              : draft.occurredDate
                        }
                        onPress={() => {
                          void hapticChipSelect(hapticsEnabled);
                          setEditor({
                            kind: 'date',
                            draftId: draft.id,
                            rawDate: draft.occurredDate,
                          });
                        }}
                      />
                    </View>
                  </View>
                ))}

                {renderInlineEditor()}
              </>
            ) : editProposal ? (
              <View
                testID="edit-proposal-preview"
                style={[
                  styles.draftCard,
                  {
                    backgroundColor: theme.colors.bg.canvas,
                    borderColor: theme.colors.border.hairline,
                    borderRadius: theme.radii.lg,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.subheading,
                    { color: theme.colors.text.primary },
                  ]}
                >
                  Confirm Edit
                </Text>
                {editProposal.before && editProposal.after ? (
                  <View style={styles.diffBox}>
                    <View style={styles.diffCol}>
                      <Text
                        style={[
                          TYPOGRAPHY.micro,
                          { color: theme.colors.text.secondary },
                        ]}
                      >
                        Before
                      </Text>
                      <Text
                        style={[
                          TYPOGRAPHY.bodyMedium,
                          { color: theme.colors.text.primary },
                        ]}
                      >
                        {editProposal.before.description}
                      </Text>
                      <Text
                        style={[
                          TYPOGRAPHY.amountMd,
                          { color: theme.colors.text.secondary },
                        ]}
                      >
                        {formatSignedAmount(
                          editProposal.before.amountMinor,
                          editProposal.before.type,
                          editProposal.before.currency,
                        )}
                      </Text>
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          { color: theme.colors.text.secondary },
                        ]}
                      >
                        {editProposal.before.accountName ?? 'Account'} ·{' '}
                        {editProposal.before.occurredDate}
                      </Text>
                    </View>

                    <ArrowRight size={18} color={theme.colors.accent.primary} />

                    <View style={styles.diffCol}>
                      <Text
                        style={[
                          TYPOGRAPHY.micro,
                          { color: theme.colors.accent.primary },
                        ]}
                      >
                        After
                      </Text>
                      <Text
                        style={[
                          TYPOGRAPHY.bodyMedium,
                          { color: theme.colors.text.primary },
                        ]}
                      >
                        {editProposal.after.description}
                      </Text>
                      <Text
                        style={[
                          TYPOGRAPHY.amountMd,
                          { color: theme.colors.accent.primary },
                        ]}
                      >
                        {formatSignedAmount(
                          editProposal.after.amountMinor,
                          editProposal.after.type,
                          editProposal.after.currency,
                        )}
                      </Text>
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          { color: theme.colors.text.secondary },
                        ]}
                      >
                        {editProposal.after.accountName ?? 'Account'} ·{' '}
                        {editProposal.after.occurredDate}
                      </Text>
                    </View>
                  </View>
                ) : (
                  <Text
                    style={[
                      TYPOGRAPHY.body,
                      { color: theme.colors.semantic.expense },
                    ]}
                  >
                    No matching transaction was found to edit.
                  </Text>
                )}
              </View>
            ) : deleteProposal ? (
              <View
                testID="delete-proposal-preview"
                style={[
                  styles.draftCard,
                  {
                    backgroundColor: theme.colors.semantic.expenseSoft,
                    borderColor: theme.colors.semantic.expense,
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
                  Confirm Delete
                </Text>
                {deleteProposal.targetTransaction ? (
                  <>
                    <Text
                      style={[
                        TYPOGRAPHY.bodyMedium,
                        { color: theme.colors.text.primary },
                      ]}
                    >
                      {deleteProposal.targetTransaction.description}
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.amountMd,
                        { color: theme.colors.semantic.expense },
                      ]}
                    >
                      {formatSignedAmount(
                        deleteProposal.targetTransaction.amountMinor,
                        deleteProposal.targetTransaction.type,
                        deleteProposal.targetTransaction.currency,
                      )}
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.caption,
                        { color: theme.colors.text.secondary },
                      ]}
                    >
                      {deleteProposal.targetTransaction.occurredDate} ·{' '}
                      {deleteProposal.targetTransaction.accountName ?? 'Account'}
                    </Text>
                  </>
                ) : (
                  <Text
                    style={[
                      TYPOGRAPHY.body,
                      { color: theme.colors.semantic.expense },
                    ]}
                  >
                    No matching transaction was found to delete.
                  </Text>
                )}
              </View>
            ) : null}
          </ScrollView>

          <View
            style={[
              styles.footer,
              { borderTopColor: theme.colors.border.hairline },
            ]}
          >
            {drafts.length > 0 ? (
              <Pressable
                testID="confirm-save-btn"
                accessibilityRole="button"
                onPress={() => {
                  void hapticSaveSuccess(hapticsEnabled);
                  onConfirmSave();
                }}
                style={[
                  styles.ctaBtn,
                  {
                    backgroundColor: theme.colors.accent.primary,
                    borderRadius: theme.radii.lg,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.subheading,
                    { color: theme.colors.accent.onPrimary },
                  ]}
                >
                  {drafts.length === 1
                    ? `Save · ${formatAmount(drafts[0].amountMinor, drafts[0].currency)}`
                    : `Save All (${drafts.length}) · ${formatAmount(totalMinor, defaultCurrency)}`}
                </Text>
              </Pressable>
            ) : editProposal ? (
              <Pressable
                testID="confirm-edit-btn"
                accessibilityRole="button"
                disabled={!editProposal.targetTransactionId}
                onPress={() => {
                  void hapticSaveSuccess(hapticsEnabled);
                  onConfirmEdit();
                }}
                style={[
                  styles.ctaBtn,
                  {
                    backgroundColor: editProposal.targetTransactionId
                      ? theme.colors.accent.primary
                      : theme.colors.border.strong,
                    borderRadius: theme.radii.lg,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.subheading,
                    { color: theme.colors.accent.onPrimary },
                  ]}
                >
                  Apply Edit
                </Text>
              </Pressable>
            ) : deleteProposal ? (
              <Pressable
                testID="confirm-delete-btn"
                accessibilityRole="button"
                disabled={!deleteProposal.targetTransactionId}
                onPress={() => {
                  void hapticDeleteWarning(hapticsEnabled);
                  onConfirmDelete();
                }}
                style={[
                  styles.ctaBtn,
                  {
                    backgroundColor: deleteProposal.targetTransactionId
                      ? theme.colors.semantic.expense
                      : theme.colors.border.strong,
                    borderRadius: theme.radii.lg,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.subheading,
                    { color: theme.colors.text.inverse },
                  ]}
                >
                  Delete Entry
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.42)',
    justifyContent: 'flex-end',
  },
  backdropTap: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    maxHeight: '84%',
    paddingBottom: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 10,
  },
  tierRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tierBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  closeBtn: {
    padding: 4,
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 12,
  },
  draftCard: {
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  draftTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  editorBox: {
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  editorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editorInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  applySmallBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  pickerWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pickerPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  diffBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  diffCol: {
    flex: 1,
    gap: 4,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  ctaBtn: {
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
