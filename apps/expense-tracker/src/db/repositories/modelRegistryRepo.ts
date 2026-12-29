import type { DatabaseDriver } from '../driver';
import type {
  ModelKind,
  ModelProfile,
  ModelRegistryDto,
  ModelRegistryRow,
  ModelStatus,
} from '../types';

export interface UpsertModelRecordInput {
  modelId: string;
  kind: ModelKind;
  profile: ModelProfile;
  displayName: string;
  localPath?: string | null;
  sizeBytes?: number;
  sha256?: string | null;
  status: ModelStatus;
  downloadedAt?: string | null;
}

export interface UpdateModelStatusPatch {
  localPath?: string | null;
  sizeBytes?: number;
  sha256?: string | null;
  status?: ModelStatus;
  downloadedAt?: string | null;
}

function mapModelRowToDto(row: ModelRegistryRow): ModelRegistryDto {
  return {
    modelId: row.model_id,
    kind: row.kind,
    profile: row.profile,
    displayName: row.display_name,
    localPath: row.local_path,
    sizeBytes: Number(row.size_bytes),
    sha256: row.sha256,
    status: row.status,
    downloadedAt: row.downloaded_at,
    updatedAt: row.updated_at,
  };
}

export interface ModelRegistryRepository {
  list(): Promise<ModelRegistryDto[]>;
  getById(modelId: string): Promise<ModelRegistryDto | null>;
  upsert(record: UpsertModelRecordInput): Promise<ModelRegistryDto>;
  updateStatus(
    modelId: string,
    patch: UpdateModelStatusPatch,
  ): Promise<ModelRegistryDto>;
  deleteRecord(modelId: string): Promise<void>;
}

export function createModelRegistryRepository(
  driver: DatabaseDriver,
  nowProvider: () => Date = () => new Date(),
): ModelRegistryRepository {
  return {
    async list(): Promise<ModelRegistryDto[]> {
      const rows = await driver.getAllAsync<ModelRegistryRow>(
        'SELECT * FROM model_registry ORDER BY model_id ASC',
      );
      return rows.map(mapModelRowToDto);
    },

    async getById(modelId: string): Promise<ModelRegistryDto | null> {
      const row = await driver.getFirstAsync<ModelRegistryRow>(
        'SELECT * FROM model_registry WHERE model_id = ?',
        [modelId],
      );
      return row ? mapModelRowToDto(row) : null;
    },

    async upsert(record: UpsertModelRecordInput): Promise<ModelRegistryDto> {
      const nowIso = nowProvider().toISOString();
      await driver.runAsync(
        `INSERT INTO model_registry (
          model_id, kind, profile, display_name, local_path, size_bytes, sha256, status, downloaded_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(model_id) DO UPDATE SET
          kind = excluded.kind,
          profile = excluded.profile,
          display_name = excluded.display_name,
          local_path = excluded.local_path,
          size_bytes = excluded.size_bytes,
          sha256 = excluded.sha256,
          status = excluded.status,
          downloaded_at = excluded.downloaded_at,
          updated_at = excluded.updated_at`,
        [
          record.modelId,
          record.kind,
          record.profile,
          record.displayName,
          record.localPath ?? null,
          record.sizeBytes ?? 0,
          record.sha256 ?? null,
          record.status,
          record.downloadedAt ?? null,
          nowIso,
        ],
      );
      const saved = await this.getById(record.modelId);
      if (!saved) {
        throw new Error(`Failed to read model_registry row ${record.modelId}`);
      }
      return saved;
    },

    async updateStatus(
      modelId: string,
      patch: UpdateModelStatusPatch,
    ): Promise<ModelRegistryDto> {
      const existing = await this.getById(modelId);
      if (!existing) {
        throw new Error(`Model "${modelId}" not found in model_registry`);
      }
      const nowIso = nowProvider().toISOString();
      await driver.runAsync(
        `UPDATE model_registry
         SET local_path = ?, size_bytes = ?, sha256 = ?, status = ?, downloaded_at = ?, updated_at = ?
         WHERE model_id = ?`,
        [
          patch.localPath !== undefined ? patch.localPath : existing.localPath,
          patch.sizeBytes !== undefined ? patch.sizeBytes : existing.sizeBytes,
          patch.sha256 !== undefined ? patch.sha256 : existing.sha256,
          patch.status !== undefined ? patch.status : existing.status,
          patch.downloadedAt !== undefined
            ? patch.downloadedAt
            : existing.downloadedAt,
          nowIso,
          modelId,
        ],
      );
      const updated = await this.getById(modelId);
      if (!updated) {
        throw new Error(`Model "${modelId}" missing after status update`);
      }
      return updated;
    },

    async deleteRecord(modelId: string): Promise<void> {
      await driver.runAsync('DELETE FROM model_registry WHERE model_id = ?', [
        modelId,
      ]);
    },
  };
}
