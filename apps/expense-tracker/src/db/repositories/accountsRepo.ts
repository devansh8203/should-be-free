import { normalizeCurrencyCode } from '../../domain/currency';
import type { DatabaseDriver } from '../driver';
import type {
  AccountDto,
  AccountRow,
  AccountType,
  AccountTypeInput,
  AccountWithBalanceDto,
  CreateAccountInput,
  UpdateAccountPatch,
} from '../types';
import { generateId } from '../utils';

const VALID_ACCOUNT_TYPES = new Set<AccountType>([
  'cash',
  'upi',
  'bank',
  'credit_card',
  'savings',
  'other',
]);

function mapAccountType(raw?: AccountTypeInput): AccountType {
  if (raw === undefined) {
    return 'bank';
  }
  if (raw === 'wallet') {
    return 'other';
  }
  if (!VALID_ACCOUNT_TYPES.has(raw)) {
    throw new Error(`Invalid account type: "${String(raw)}"`);
  }
  return raw;
}

function defaultIconForType(type: AccountType): string {
  switch (type) {
    case 'upi':
      return 'smartphone';
    case 'cash':
      return 'banknote';
    case 'bank':
      return 'landmark';
    case 'credit_card':
      return 'credit-card';
    case 'savings':
      return 'piggy-bank';
    case 'other':
      return 'wallet';
  }
}

function defaultColorForType(type: AccountType): string {
  switch (type) {
    case 'upi':
      return '#0F766E';
    case 'cash':
      return '#16A34A';
    case 'bank':
      return '#2563EB';
    case 'credit_card':
      return '#7C3AED';
    case 'savings':
      return '#D97706';
    case 'other':
      return '#4F46E5';
  }
}

export function mapAccountRowToDto(row: AccountRow): AccountDto {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    currency: row.currency,
    initialBalanceMinor: Number(row.initial_balance_minor),
    openingBalanceMinor: Number(row.initial_balance_minor),
    icon: row.icon,
    color: row.color,
    isDefault: row.is_default === 1,
    isArchived: row.is_archived === 1,
    sortOrder: Number(row.sort_order),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface AccountsRepository {
  list(includeArchived?: boolean): Promise<AccountDto[]>;
  getById(id: string): Promise<AccountDto | null>;
  create(input: CreateAccountInput): Promise<AccountDto>;
  update(id: string, patch: UpdateAccountPatch): Promise<AccountDto>;
  archive(id: string): Promise<AccountDto>;
  getLiveBalances(): Promise<AccountWithBalanceDto[]>;
  getNetWorth(): Promise<number>;
}

export function createAccountsRepository(
  driver: DatabaseDriver,
  nowProvider: () => Date = () => new Date(),
): AccountsRepository {
  return {
    async list(includeArchived = false): Promise<AccountDto[]> {
      const sql = includeArchived
        ? 'SELECT * FROM accounts ORDER BY sort_order ASC, created_at ASC'
        : 'SELECT * FROM accounts WHERE is_archived = 0 ORDER BY sort_order ASC, created_at ASC';
      const rows = await driver.getAllAsync<AccountRow>(sql);
      return rows.map(mapAccountRowToDto);
    },

    async getById(id: string): Promise<AccountDto | null> {
      const row = await driver.getFirstAsync<AccountRow>(
        'SELECT * FROM accounts WHERE id = ?',
        [id],
      );
      return row ? mapAccountRowToDto(row) : null;
    },

    async create(input: CreateAccountInput): Promise<AccountDto> {
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (name.length === 0) {
        throw new Error('Account name cannot be empty');
      }
      const type = mapAccountType(input.type);
      const currency = normalizeCurrencyCode(input.currency ?? 'INR');
      const rawOpening =
        input.openingBalanceMinor ?? input.initialBalanceMinor ?? 0;
      if (!Number.isInteger(rawOpening)) {
        throw new Error(
          `Account opening balance must be an integer in minor units, received ${String(rawOpening)}`,
        );
      }

      const id = input.id?.trim() || generateId('acc');
      const icon = input.icon?.trim() || defaultIconForType(type);
      const color = input.color?.trim() || defaultColorForType(type);
      const nowIso = nowProvider().toISOString();

      return driver.withTransactionAsync(async () => {
        const maxOrderRow = await driver.getFirstAsync<{ max_order: number | null }>(
          'SELECT MAX(sort_order) AS max_order FROM accounts',
        );
        const sortOrder =
          input.sortOrder !== undefined
            ? input.sortOrder
            : Number(maxOrderRow?.max_order ?? 0) + 1;

        const isDefault = input.isDefault === true ? 1 : 0;
        if (isDefault === 1) {
          await driver.runAsync(
            'UPDATE accounts SET is_default = 0, updated_at = ? WHERE is_default = 1',
            [nowIso],
          );
        }

        await driver.runAsync(
          `INSERT INTO accounts (
            id, name, type, currency, initial_balance_minor, icon, color, is_default, is_archived, sort_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
          [
            id,
            name,
            type,
            currency,
            rawOpening,
            icon,
            color,
            isDefault,
            sortOrder,
            nowIso,
            nowIso,
          ],
        );

        const created = await driver.getFirstAsync<AccountRow>(
          'SELECT * FROM accounts WHERE id = ?',
          [id],
        );
        if (!created) {
          throw new Error(`Failed to fetch created account ${id}`);
        }
        return mapAccountRowToDto(created);
      });
    },

    async update(id: string, patch: UpdateAccountPatch): Promise<AccountDto> {
      const nowIso = nowProvider().toISOString();
      return driver.withTransactionAsync(async () => {
        const existing = await driver.getFirstAsync<AccountRow>(
          'SELECT * FROM accounts WHERE id = ?',
          [id],
        );
        if (!existing) {
          throw new Error(`Account "${id}" not found`);
        }

        const nextName =
          patch.name !== undefined ? patch.name.trim() : existing.name;
        if (nextName.length === 0) {
          throw new Error('Account name cannot be empty');
        }
        const nextType =
          patch.type !== undefined ? mapAccountType(patch.type) : existing.type;
        const nextCurrency =
          patch.currency !== undefined
            ? normalizeCurrencyCode(patch.currency)
            : existing.currency;
        const nextOpening =
          patch.openingBalanceMinor ??
          patch.initialBalanceMinor ??
          existing.initial_balance_minor;
        if (!Number.isInteger(nextOpening)) {
          throw new Error(
            `Account opening balance must be an integer in minor units, received ${String(nextOpening)}`,
          );
        }
        const nextIcon = patch.icon?.trim() || existing.icon;
        const nextColor = patch.color?.trim() || existing.color;
        const nextSortOrder = patch.sortOrder ?? existing.sort_order;
        const nextIsArchived =
          patch.isArchived !== undefined
            ? patch.isArchived
              ? 1
              : 0
            : existing.is_archived;

        let nextIsDefault =
          patch.isDefault !== undefined
            ? patch.isDefault
              ? 1
              : 0
            : existing.is_default;

        if (nextIsArchived === 1) {
          nextIsDefault = 0;
        }

        if (nextIsDefault === 1) {
          await driver.runAsync(
            'UPDATE accounts SET is_default = 0, updated_at = ? WHERE id != ? AND is_default = 1',
            [nowIso, id],
          );
        }

        await driver.runAsync(
          `UPDATE accounts
           SET name = ?, type = ?, currency = ?, initial_balance_minor = ?,
               icon = ?, color = ?, is_default = ?, is_archived = ?, sort_order = ?, updated_at = ?
           WHERE id = ?`,
          [
            nextName,
            nextType,
            nextCurrency,
            nextOpening,
            nextIcon,
            nextColor,
            nextIsDefault,
            nextIsArchived,
            nextSortOrder,
            nowIso,
            id,
          ],
        );

        const updated = await driver.getFirstAsync<AccountRow>(
          'SELECT * FROM accounts WHERE id = ?',
          [id],
        );
        if (!updated) {
          throw new Error(`Account "${id}" not found after update`);
        }
        return mapAccountRowToDto(updated);
      });
    },

    async archive(id: string): Promise<AccountDto> {
      const nowIso = nowProvider().toISOString();
      return driver.withTransactionAsync(async () => {
        const existing = await driver.getFirstAsync<AccountRow>(
          'SELECT * FROM accounts WHERE id = ?',
          [id],
        );
        if (!existing) {
          throw new Error(`Account "${id}" not found`);
        }

        if (existing.is_archived === 0) {
          const activeCountRow = await driver.getFirstAsync<{ cnt: number }>(
            'SELECT COUNT(*) AS cnt FROM accounts WHERE is_archived = 0',
          );
          if (Number(activeCountRow?.cnt ?? 0) <= 1) {
            throw new Error('Cannot archive the last active account');
          }
        }

        await driver.runAsync(
          'UPDATE accounts SET is_archived = 1, is_default = 0, updated_at = ? WHERE id = ?',
          [nowIso, id],
        );

        if (existing.is_default === 1) {
          const replacement = await driver.getFirstAsync<AccountRow>(
            'SELECT * FROM accounts WHERE is_archived = 0 AND id != ? ORDER BY sort_order ASC, created_at ASC LIMIT 1',
            [id],
          );
          if (replacement) {
            await driver.runAsync(
              'UPDATE accounts SET is_default = 1, updated_at = ? WHERE id = ?',
              [nowIso, replacement.id],
            );
          }
        }

        const updated = await driver.getFirstAsync<AccountRow>(
          'SELECT * FROM accounts WHERE id = ?',
          [id],
        );
        if (!updated) {
          throw new Error(`Account "${id}" not found after archive`);
        }
        return mapAccountRowToDto(updated);
      });
    },

    async getLiveBalances(): Promise<AccountWithBalanceDto[]> {
      interface LiveBalanceRow {
        id: string;
        name: string;
        type: AccountType;
        currency: string;
        icon: string;
        color: string;
        is_default: number;
        initial_balance_minor: number;
        live_balance_minor: number;
      }

      const rows = await driver.getAllAsync<LiveBalanceRow>(`
        SELECT
          a.id,
          a.name,
          a.type,
          a.currency,
          a.icon,
          a.color,
          a.is_default,
          a.initial_balance_minor,
          a.initial_balance_minor
            + COALESCE(SUM(CASE WHEN t.type = 'income'   AND t.account_id = a.id    THEN t.amount_minor ELSE 0 END), 0)
            - COALESCE(SUM(CASE WHEN t.type = 'expense'  AND t.account_id = a.id    THEN t.amount_minor ELSE 0 END), 0)
            - COALESCE(SUM(CASE WHEN t.type = 'transfer' AND t.account_id = a.id    THEN t.amount_minor ELSE 0 END), 0)
            + COALESCE(SUM(CASE WHEN t.type = 'transfer' AND t.to_account_id = a.id THEN t.amount_minor ELSE 0 END), 0)
            AS live_balance_minor
        FROM accounts a
        LEFT JOIN transactions t ON t.account_id = a.id OR t.to_account_id = a.id
        WHERE a.is_archived = 0
        GROUP BY a.id
        ORDER BY a.sort_order ASC, a.created_at ASC
      `);

      return rows.map((row) => {
        const balance = Number(row.live_balance_minor);
        return {
          id: row.id,
          accountId: row.id,
          name: row.name,
          type: row.type,
          currency: row.currency,
          icon: row.icon,
          color: row.color,
          isDefault: row.is_default === 1,
          initialBalanceMinor: Number(row.initial_balance_minor),
          balanceMinor: balance,
          liveBalanceMinor: balance,
        };
      });
    },

    async getNetWorth(): Promise<number> {
      const balances = await this.getLiveBalances();
      return balances.reduce((sum, item) => sum + item.balanceMinor, 0);
    },
  };
}
