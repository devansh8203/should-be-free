import type { DownloadPauseState } from 'expo-file-system';

import type { ModelStorageAdapter } from '../services/modelDownloadService';
import { loadExpoFileSystem } from './nativeGuards';

function createAbortError(message: string): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

export function createExpoModelStorageAdapter(): ModelStorageAdapter {
  const pauseStates = new Map<string, DownloadPauseState>();

  const requireFs = async () => {
    const fs = await loadExpoFileSystem();
    if (!fs) {
      throw new Error('expo-file-system is unavailable in this runtime.');
    }
    return fs;
  };

  return {
    async getFreeDiskBytes(): Promise<number | null> {
      try {
        const fs = await loadExpoFileSystem();
        const available = fs?.Paths?.availableDiskSpace;
        if (
          typeof available !== 'number' ||
          !Number.isFinite(available) ||
          available < 0
        ) {
          return null;
        }
        return available;
      } catch {
        return null;
      }
    },

    async getModelsDirectory(): Promise<string> {
      const fs = await requireFs();
      const dir = new fs.Directory(fs.Paths.document, 'models');
      if (!dir.exists) {
        dir.create({ intermediates: true, idempotent: true });
      }
      return dir.uri;
    },

    async getFileSize(path: string): Promise<number | null> {
      const fs = await requireFs();
      const file = new fs.File(path);
      return file.exists ? file.size : null;
    },

    async readHeadBytes(path: string, length: number): Promise<Uint8Array> {
      const fs = await requireFs();
      const file = new fs.File(path);
      const handle = file.open(fs.FileMode.ReadOnly);
      try {
        return await handle.readBytes(length);
      } finally {
        handle.close();
      }
    },

    async readAllBytes(path: string): Promise<Uint8Array> {
      const fs = await requireFs();
      const file = new fs.File(path);
      return file.bytes();
    },

    async moveFile(fromPath: string, toPath: string): Promise<void> {
      const fs = await requireFs();
      const src = new fs.File(fromPath);
      const dst = new fs.File(toPath);
      if (dst.exists) {
        dst.delete();
      }
      src.move(dst);
    },

    async deleteFile(path: string): Promise<void> {
      pauseStates.delete(path);
      const fs = await requireFs();
      const file = new fs.File(path);
      if (file.exists) {
        file.delete();
      }
    },

    async downloadToFile({
      url,
      destPath,
      resumeFromByte,
      signal,
      onProgress,
    }): Promise<void> {
      const fs = await requireFs();
      const destFile = new fs.File(destPath);

      const savedPause =
        resumeFromByte !== undefined && resumeFromByte > 0
          ? pauseStates.get(destPath)
          : undefined;

      const taskOptions = {
        headers:
          !savedPause && resumeFromByte !== undefined && resumeFromByte > 0
            ? { Range: `bytes=${resumeFromByte}-` }
            : undefined,
        onProgress: ({
          bytesWritten,
          totalBytes,
        }: {
          bytesWritten: number;
          totalBytes: number;
        }) => {
          onProgress?.(bytesWritten, totalBytes);
        },
      };

      const task = savedPause
        ? fs.DownloadTask.fromSavable(savedPause, taskOptions)
        : fs.File.createDownloadTask(url, destFile, taskOptions);

      let pausedBySignal = false;
      const onAbort = () => {
        pausedBySignal = true;
        void task
          .pauseAsync()
          .then(() => {
            try {
              pauseStates.set(destPath, task.savable());
            } catch {
              // Ignore if native task already entered a non-savable state
            }
          })
          .catch(() => undefined);
      };

      if (signal) {
        if (signal.aborted) {
          throw createAbortError('Download paused');
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      try {
        const result = savedPause
          ? await task.resumeAsync()
          : await task.downloadAsync();

        if (pausedBySignal || result === null) {
          try {
            pauseStates.set(destPath, task.savable());
          } catch {
            // Ignore
          }
          throw createAbortError('Download paused');
        }
        pauseStates.delete(destPath);
      } finally {
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
      }
    },
  };
}
