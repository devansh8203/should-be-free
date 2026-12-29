import type { DatabaseDriver } from '../driver';
import type {
  CategoryDto,
  CategoryRow,
  CategoryType,
  CreateCategoryInput,
  UpdateCategoryPatch,
} from '../types';
import { generateId } from '../utils';

const VALID_CATEGORY_TYPES = new Set<CategoryType>([
  'expense',
  'income',
  'transfer',
]);

function parseKeywordsJson(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => String(item).trim())
        .filter((item) => item.length > 0);
    }
  } catch {
    // Fall back to empty list if corrupted JSON.
  }
  return [];
}

function normalizeKeywords(keywords?: string[]): string[] {
  if (!keywords) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const kw of keywords) {
    const cleaned = String(kw).trim().toLowerCase();
    if (cleaned.length > 0 && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result;
}

export function mapCategoryRowToDto(row: CategoryRow): CategoryDto {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    icon: row.icon,
    color: row.color,
    keywords: parseKeywordsJson(row.keywords_json),
    isSystem: row.is_system === 1,
    isArchived: row.is_archived === 1,
    sortOrder: Number(row.sort_order),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CategoriesRepository {
  list(type?: CategoryType | string, includeArchived?: boolean): Promise<CategoryDto[]>;
  getById(id: string): Promise<CategoryDto | null>;
  create(input: CreateCategoryInput): Promise<CategoryDto>;
  update(id: string, patch: UpdateCategoryPatch): Promise<CategoryDto>;
  archive(id: string): Promise<CategoryDto>;
  reorder(ids: string[]): Promise<CategoryDto[]>;
}

export function createCategoriesRepository(
  driver: DatabaseDriver,
  nowProvider: () => Date = () => new Date(),
): CategoriesRepository {
  return {
    async list(
      type?: CategoryType | string,
      includeArchived = false,
    ): Promise<CategoryDto[]> {
      const clauses: string[] = [];
      const params: unknown[] = [];

      if (type !== undefined) {
        if (!VALID_CATEGORY_TYPES.has(type as CategoryType)) {
          throw new Error(`Invalid category type filter: "${String(type)}"`);
        }
        clauses.push('type = ?');
        params.push(type);
      }
      if (!includeArchived) {
        clauses.push('is_archived = 0');
      }

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = await driver.getAllAsync<CategoryRow>(
        `SELECT * FROM categories ${whereSql} ORDER BY sort_order ASC, created_at ASC`,
        params,
      );
      return rows.map(mapCategoryRowToDto);
    },

    async getById(id: string): Promise<CategoryDto | null> {
      const row = await driver.getFirstAsync<CategoryRow>(
        'SELECT * FROM categories WHERE id = ?',
        [id],
      );
      return row ? mapCategoryRowToDto(row) : null;
    },

    async create(input: CreateCategoryInput): Promise<CategoryDto> {
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (name.length === 0) {
        throw new Error('Category name cannot be empty');
      }
      const type = input.type ?? 'expense';
      if (!VALID_CATEGORY_TYPES.has(type)) {
        throw new Error(`Invalid category type: "${String(type)}"`);
      }

      const id = input.id?.trim() || generateId('cat');
      const icon = input.icon?.trim() || 'tag';
      const color = input.color?.trim() || '#4F46E5';
      const keywords = normalizeKeywords(input.keywords);
      const nowIso = nowProvider().toISOString();

      const maxOrderRow = await driver.getFirstAsync<{ max_order: number | null }>(
        'SELECT MAX(sort_order) AS max_order FROM categories',
      );
      const sortOrder =
        input.sortOrder !== undefined
          ? input.sortOrder
          : Number(maxOrderRow?.max_order ?? 0) + 1;

      await driver.runAsync(
        `INSERT INTO categories (
          id, name, type, icon, color, keywords_json, is_system, is_archived, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`,
        [
          id,
          name,
          type,
          icon,
          color,
          JSON.stringify(keywords),
          sortOrder,
          nowIso,
          nowIso,
        ],
      );

      const created = await driver.getFirstAsync<CategoryRow>(
        'SELECT * FROM categories WHERE id = ?',
        [id],
      );
      if (!created) {
        throw new Error(`Failed to fetch created category ${id}`);
      }
      return mapCategoryRowToDto(created);
    },

    async update(id: string, patch: UpdateCategoryPatch): Promise<CategoryDto> {
      const existing = await driver.getFirstAsync<CategoryRow>(
        'SELECT * FROM categories WHERE id = ?',
        [id],
      );
      if (!existing) {
        throw new Error(`Category "${id}" not found`);
      }

      const nextName =
        patch.name !== undefined ? patch.name.trim() : existing.name;
      if (nextName.length === 0) {
        throw new Error('Category name cannot be empty');
      }
      const nextIcon = patch.icon?.trim() || existing.icon;
      const nextColor = patch.color?.trim() || existing.color;
      const nextKeywordsJson =
        patch.keywords !== undefined
          ? JSON.stringify(normalizeKeywords(patch.keywords))
          : existing.keywords_json;
      const nextSortOrder = patch.sortOrder ?? existing.sort_order;
      const nextIsArchived =
        patch.isArchived !== undefined
          ? patch.isArchived
            ? 1
            : 0
          : existing.is_archived;
      const nowIso = nowProvider().toISOString();

      await driver.runAsync(
        `UPDATE categories
         SET name = ?, icon = ?, color = ?, keywords_json = ?, is_archived = ?, sort_order = ?, updated_at = ?
         WHERE id = ?`,
        [
          nextName,
          nextIcon,
          nextColor,
          nextKeywordsJson,
          nextIsArchived,
          nextSortOrder,
          nowIso,
          id,
        ],
      );

      const updated = await driver.getFirstAsync<CategoryRow>(
        'SELECT * FROM categories WHERE id = ?',
        [id],
      );
      if (!updated) {
        throw new Error(`Category "${id}" not found after update`);
      }
      return mapCategoryRowToDto(updated);
    },

    async archive(id: string): Promise<CategoryDto> {
      const existing = await driver.getFirstAsync<CategoryRow>(
        'SELECT * FROM categories WHERE id = ?',
        [id],
      );
      if (!existing) {
        throw new Error(`Category "${id}" not found`);
      }
      const nowIso = nowProvider().toISOString();
      await driver.runAsync(
        'UPDATE categories SET is_archived = 1, updated_at = ? WHERE id = ?',
        [nowIso, id],
      );
      const updated = await driver.getFirstAsync<CategoryRow>(
        'SELECT * FROM categories WHERE id = ?',
        [id],
      );
      if (!updated) {
        throw new Error(`Category "${id}" not found after archive`);
      }
      return mapCategoryRowToDto(updated);
    },

    async reorder(ids: string[]): Promise<CategoryDto[]> {
      const nowIso = nowProvider().toISOString();
      await driver.withTransactionAsync(async () => {
        const allRows = await driver.getAllAsync<CategoryRow>(
          'SELECT * FROM categories ORDER BY sort_order ASC, created_at ASC',
        );
        const existingIds = new Set(allRows.map((row) => row.id));
        const seen = new Set<string>();
        const orderedIds: string[] = [];

        for (const id of ids) {
          if (existingIds.has(id) && !seen.has(id)) {
            seen.add(id);
            orderedIds.push(id);
          }
        }
        for (const row of allRows) {
          if (!seen.has(row.id)) {
            orderedIds.push(row.id);
          }
        }

        for (let idx = 0; idx < orderedIds.length; idx += 1) {
          await driver.runAsync(
            'UPDATE categories SET sort_order = ?, updated_at = ? WHERE id = ?',
            [idx + 1, nowIso, orderedIds[idx]],
          );
        }
      });
      return this.list(undefined, true);
    },
  };
}
