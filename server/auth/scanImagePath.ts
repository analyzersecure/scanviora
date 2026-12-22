import path from 'node:path';

const UUID_SCAN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const BATCH_SCAN_ID = /^batchv2_[a-f0-9]{40}$/;

type ScanImageLocationInput = {
  storageRoot: string;
  workspaceId: string;
  personId: string;
  scanId: string;
  mimeType: string | null;
  filePath: string | null;
};

function samePath(left: string, right: string) {
  const normalizedLeft = path.normalize(left);
  const normalizedRight = path.normalize(right);
  return process.platform === 'win32'
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight;
}

export function resolveScanImageLocation(input: ScanImageLocationInput): {
  absolutePath: string;
  relativePath: string | null;
} | null {
  if (!UUID_SCAN_ID.test(input.scanId) && !BATCH_SCAN_ID.test(input.scanId)) return null;
  const extension = input.mimeType === 'image/jpeg'
    ? 'jpg'
    : input.mimeType === 'image/png'
      ? 'png'
      : input.mimeType === 'image/webp'
        ? 'webp'
        : null;
  if (!extension || !input.filePath) return null;

  const canonicalRelative = path.posix.join(
    'workspaces',
    input.workspaceId,
    'scans',
    `${input.scanId}.${extension}`,
  );
  if (input.filePath === canonicalRelative) {
    return {
      absolutePath: path.resolve(input.storageRoot, ...canonicalRelative.split('/')),
      relativePath: canonicalRelative,
    };
  }

  const legacyBatchPath = path.resolve(
    input.storageRoot,
    'archive',
    input.personId,
    input.scanId,
    `document.${extension}`,
  );
  if (
    BATCH_SCAN_ID.test(input.scanId)
    && path.isAbsolute(input.filePath)
    && samePath(input.filePath, legacyBatchPath)
  ) {
    return { absolutePath: legacyBatchPath, relativePath: null };
  }
  return null;
}
