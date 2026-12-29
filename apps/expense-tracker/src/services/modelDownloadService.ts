import {
  MODEL_CATALOG,
  recommendDeviceProfile,
  type DeviceProfileInfo,
  type InstalledModelRecord,
  type ModelCatalogEntry,
  type ModelDownloadProgress,
  type ModelManager,
} from '@should-be-free/local-action-engine';

import type { ModelRegistryRepository } from '../db/repositories/modelRegistryRepo';
import { sha256BytesHex } from './hash';

export interface ModelStorageAdapter {
  getFreeDiskBytes(): Promise<number | null>;
  getModelsDirectory(): Promise<string>;
  getFileSize(path: string): Promise<number | null>;
  readHeadBytes(path: string, length: number): Promise<Uint8Array>;
  readAllBytes(path: string): Promise<Uint8Array>;
  moveFile(fromPath: string, toPath: string): Promise<void>;
  deleteFile(path: string): Promise<void>;
  downloadToFile(params: {
    url: string;
    destPath: string;
    resumeFromByte?: number;
    signal?: AbortSignal;
    onProgress?: (bytesWritten: number, totalBytes: number) => void;
  }): Promise<void>;
}

export interface ModelDownloadServiceOptions {
  modelRegistryRepo: ModelRegistryRepository;
  catalog?: readonly ModelCatalogEntry[];
  totalRamBytesProvider?: () => Promise<number | null> | number | null;
  storageAdapter?: ModelStorageAdapter;
  nowProvider?: () => Date;
}

const GGUF_MAGIC = [0x47, 0x47, 0x55, 0x46] as const; // "GGUF"
const GGML_MAGIC_LE = [0x6c, 0x6d, 0x67, 0x67] as const; // "lmgg" (0x67676d6c LE)
const GGML_MAGIC_BE = [0x67, 0x67, 0x6d, 0x6c] as const; // "ggml"
const GGJT_MAGIC_LE = [0x74, 0x6a, 0x67, 0x67] as const; // "tjgg" (0x67676a74 LE)
const GGJT_MAGIC_BE = [0x67, 0x67, 0x6a, 0x74] as const; // "ggjt"

export function hasValidModelMagicBytes(
  kind: ModelCatalogEntry['kind'],
  head: Uint8Array,
): boolean {
  if (head.length < 4) {
    return false;
  }
  const matches = (sig: readonly [number, number, number, number]) =>
    head[0] === sig[0] &&
    head[1] === sig[1] &&
    head[2] === sig[2] &&
    head[3] === sig[3];

  if (kind === 'llm_gguf') {
    return matches(GGUF_MAGIC);
  }
  return (
    matches(GGML_MAGIC_LE) ||
    matches(GGML_MAGIC_BE) ||
    matches(GGJT_MAGIC_LE) ||
    matches(GGJT_MAGIC_BE)
  );
}

export function createModelDownloadService(
  options: ModelDownloadServiceOptions,
): ModelManager {
  const catalog = options.catalog ?? MODEL_CATALOG;
  const nowProvider = options.nowProvider ?? (() => new Date());
  const activeControllers = new Map<string, AbortController>();

  const findEntry = (modelId: string): ModelCatalogEntry => {
    const entry = catalog.find((m) => m.id === modelId);
    if (!entry) {
      throw new Error(`Unknown model ID "${modelId}" in catalog`);
    }
    return entry;
  };

  const getStorage = (): ModelStorageAdapter => {
    if (!options.storageAdapter) {
      throw new Error(
        'Model storage adapter is not configured in this headless runtime',
      );
    }
    return options.storageAdapter;
  };

  const performDownload = async (
    modelId: string,
    resume: boolean,
    onProgress?: (progress: ModelDownloadProgress) => void,
    externalSignal?: AbortSignal,
  ): Promise<string> => {
    const entry = findEntry(modelId);
    const storage = getStorage();

    const freeDisk = await storage.getFreeDiskBytes();
    const requiredFree = Math.ceil(entry.sizeBytes * 1.25);
    if (freeDisk !== null && freeDisk < requiredFree) {
      throw new Error(
        `Insufficient storage for ${entry.displayName}: need ${requiredFree} bytes, only ${freeDisk} available`,
      );
    }

    const dir = await storage.getModelsDirectory();
    const finalPath = `${dir.replace(/\/$/, '')}/${entry.filename}`;
    const partPath = `${finalPath}.part`;

    const existingPartSize = resume ? await storage.getFileSize(partPath) : null;
    const resumeFromByte =
      resume && existingPartSize !== null && existingPartSize > 0
        ? existingPartSize
        : 0;

    await options.modelRegistryRepo.upsert({
      modelId: entry.id,
      kind: entry.kind,
      profile: entry.profile,
      displayName: entry.displayName,
      localPath: partPath,
      sizeBytes: entry.sizeBytes,
      sha256: entry.sha256 ?? null,
      status: 'downloading',
    });

    const controller = new AbortController();
    activeControllers.set(modelId, controller);

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, {
          once: true,
        });
      }
    }

    try {
      await storage.downloadToFile({
        url: entry.downloadUrl,
        destPath: partPath,
        resumeFromByte,
        signal: controller.signal,
        onProgress(bytesWritten, totalBytes) {
          const total = totalBytes > 0 ? totalBytes : entry.sizeBytes;
          const progress = Math.min(1, Math.max(0, bytesWritten / total));
          onProgress?.({
            modelId,
            bytesWritten,
            totalBytes: total,
            progress,
            state: 'downloading',
          });
        },
      });

      onProgress?.({
        modelId,
        bytesWritten: entry.sizeBytes,
        totalBytes: entry.sizeBytes,
        progress: 1,
        state: 'verifying',
      });

      const actualSize = await storage.getFileSize(partPath);
      if (actualSize === null || actualSize <= 0) {
        throw new Error('Downloaded model file is empty or missing');
      }
      const minAcceptable = entry.sizeBytes * 0.95;
      const maxAcceptable = entry.sizeBytes * 1.05;
      if (actualSize < minAcceptable || actualSize > maxAcceptable) {
        throw new Error(
          `Downloaded model size mismatch: expected ~${entry.sizeBytes}, got ${actualSize}`,
        );
      }

      const head = await storage.readHeadBytes(partPath, 4);
      if (!hasValidModelMagicBytes(entry.kind, head)) {
        throw new Error(
          `Downloaded model ${entry.id} failed magic-byte verification for ${entry.kind}`,
        );
      }

      if (entry.sha256) {
        const bytes = await storage.readAllBytes(partPath);
        const actualHash = sha256BytesHex(bytes);
        if (actualHash.toLowerCase() !== entry.sha256.toLowerCase()) {
          throw new Error(
            `SHA-256 verification failed for ${entry.id}: expected ${entry.sha256}, got ${actualHash}`,
          );
        }
      }

      await storage.moveFile(partPath, finalPath);

      const downloadedAt = nowProvider().toISOString();
      await options.modelRegistryRepo.upsert({
        modelId: entry.id,
        kind: entry.kind,
        profile: entry.profile,
        displayName: entry.displayName,
        localPath: finalPath,
        sizeBytes: actualSize,
        sha256: entry.sha256 ?? null,
        status: 'ready',
        downloadedAt,
      });

      onProgress?.({
        modelId,
        bytesWritten: actualSize,
        totalBytes: actualSize,
        progress: 1,
        state: 'completed',
      });

      return finalPath;
    } catch (err) {
      const aborted = controller.signal.aborted;
      if (!aborted) {
        await storage.deleteFile(partPath).catch(() => undefined);
        await options.modelRegistryRepo.updateStatus(modelId, {
          status:
            err instanceof Error && /magic|sha-256|size/i.test(err.message)
              ? 'corrupted'
              : 'error',
        });
      }
      onProgress?.({
        modelId,
        bytesWritten: 0,
        totalBytes: entry.sizeBytes,
        progress: 0,
        state: aborted ? 'paused' : 'failed',
      });
      throw err;
    } finally {
      activeControllers.delete(modelId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  };

  return {
    async getDeviceProfile(): Promise<DeviceProfileInfo> {
      const totalRamBytes = options.totalRamBytesProvider
        ? await options.totalRamBytesProvider()
        : null;
      return {
        totalRamBytes,
        recommendedProfile: recommendDeviceProfile(totalRamBytes),
      };
    },

    listCatalog(): readonly ModelCatalogEntry[] {
      return catalog;
    },

    async listInstalled(): Promise<InstalledModelRecord[]> {
      const rows = await options.modelRegistryRepo.list();
      return rows
        .filter((r) => r.status === 'ready' && Boolean(r.localPath))
        .map((r) => ({
          id: r.modelId,
          localUri: r.localPath ?? '',
          sizeBytes: r.sizeBytes,
          verified: true,
          ...(r.downloadedAt ? { downloadedAt: r.downloadedAt } : {}),
        }));
    },

    async download(
      modelId: string,
      onProgress?: (progress: ModelDownloadProgress) => void,
      signal?: AbortSignal,
    ): Promise<string> {
      return performDownload(modelId, false, onProgress, signal);
    },

    async pauseDownload(modelId: string): Promise<void> {
      const controller = activeControllers.get(modelId);
      if (controller) {
        controller.abort();
      }
    },

    async resumeDownload(
      modelId: string,
      onProgress?: (progress: ModelDownloadProgress) => void,
    ): Promise<string> {
      return performDownload(modelId, true, onProgress);
    },

    async deleteModel(modelId: string): Promise<void> {
      const existing = await options.modelRegistryRepo.getById(modelId);
      if (existing?.localPath && options.storageAdapter) {
        await options.storageAdapter
          .deleteFile(existing.localPath)
          .catch(() => undefined);
        await options.storageAdapter
          .deleteFile(`${existing.localPath}.part`)
          .catch(() => undefined);
      }
      await options.modelRegistryRepo.deleteRecord(modelId);
    },

    async getLocalUri(modelId: string): Promise<string | null> {
      const existing = await options.modelRegistryRepo.getById(modelId);
      if (!existing || existing.status !== 'ready' || !existing.localPath) {
        return null;
      }
      return existing.localPath;
    },
  };
}
