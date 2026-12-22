type BatchStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export const ACTIVE_BATCH_STORAGE_KEY = 'scanviora.batch-import.active.v1';

export function readActiveBatchId(storage: BatchStorage): string | null {
  try {
    const value = storage.getItem(ACTIVE_BATCH_STORAGE_KEY)?.trim();
    return value || null;
  } catch {
    return null;
  }
}

export function rememberActiveBatchId(storage: BatchStorage, batchId: string): void {
  try {
    storage.setItem(ACTIVE_BATCH_STORAGE_KEY, batchId);
  } catch {
    // The batch still works; only automatic reopening across route changes is unavailable.
  }
}

export function chooseBatchToRestore(
  batches: Array<{ id: string }>,
  rememberedId: string | null,
): string | null {
  if (rememberedId && batches.some(batch => batch.id === rememberedId)) return rememberedId;
  return batches[0]?.id ?? null;
}
