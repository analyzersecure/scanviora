import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  extensionForMime,
  type SupportedDocumentMime,
} from '../ocr/documentMedia';
import { safePathSegment } from './batchTypes';

export class BatchStorage {
  private readonly storageRoot: string;
  private readonly sourceRoot: string;

  constructor(storageRoot: string) {
    this.storageRoot = storageRoot;
    this.sourceRoot = path.join(storageRoot, 'batch-v2');
  }

  async ensureBatch(workspaceId: string, batchId: string): Promise<void> {
    await mkdir(this.batchDirectory(workspaceId, batchId), {
      recursive: true,
      mode: 0o700,
    });
    await mkdir(this.tempDirectory(workspaceId, batchId), {
      recursive: true,
      mode: 0o700,
    });
    await mkdir(path.join(this.batchDirectory(workspaceId, batchId), 'originals'), {
      recursive: true,
      mode: 0o700,
    });
  }

  tempPath(workspaceId: string, batchId: string, token: string): string {
    safePathSegment(token);
    return path.join(this.tempDirectory(workspaceId, batchId), `${token}.upload`);
  }

  originalPath(
    workspaceId: string,
    batchId: string,
    itemId: string,
    mimeType: SupportedDocumentMime,
  ): string {
    safePathSegment(itemId);
    return path.join(
      this.batchDirectory(workspaceId, batchId),
      'originals',
      `${itemId}${extensionForMime(mimeType)}`,
    );
  }

  async moveUploaded(
    workspaceId: string,
    batchId: string,
    token: string,
    itemId: string,
    mimeType: SupportedDocumentMime,
  ): Promise<void> {
    const destination = this.originalPath(workspaceId, batchId, itemId, mimeType);
    await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
    await rename(this.tempPath(workspaceId, batchId, token), destination);
  }

  fileBuffer(
    workspaceId: string,
    batchId: string,
    itemId: string,
    mimeType: SupportedDocumentMime,
  ): Promise<Buffer> {
    return readFile(this.originalPath(workspaceId, batchId, itemId, mimeType));
  }

  async fileExists(
    workspaceId: string,
    batchId: string,
    itemId: string,
    mimeType: SupportedDocumentMime,
  ): Promise<boolean> {
    try {
      await stat(this.originalPath(workspaceId, batchId, itemId, mimeType));
      return true;
    } catch {
      return false;
    }
  }

  async removeOriginal(
    workspaceId: string,
    batchId: string,
    itemId: string,
    mimeType: SupportedDocumentMime,
  ): Promise<void> {
    await rm(this.originalPath(workspaceId, batchId, itemId, mimeType), {
      force: true,
    });
  }

  async removeTemp(tempPath: string): Promise<void> {
    await rm(tempPath, { force: true });
  }

  async archive(
    workspaceId: string,
    batchId: string,
    itemId: string,
    personId: string,
    scanId: string,
    mimeType: SupportedDocumentMime,
    source: Buffer,
  ): Promise<string> {
    safePathSegment(workspaceId);
    safePathSegment(personId);
    safePathSegment(scanId);
    const destinationDirectory = path.join(this.storageRoot, 'workspaces', workspaceId, 'scans');
    await mkdir(destinationDirectory, { recursive: true, mode: 0o700 });
    const destination = path.join(destinationDirectory, `${scanId}${extensionForMime(mimeType)}`);
    // A deterministic scan ID makes an orphan from an interrupted pre-commit
    // write safe to replace. It was never referenced by a committed Scan row.
    await writeFile(destination, source, { flag: 'w', mode: 0o600 });
    void batchId;
    void itemId;
    return destination;
  }

  scanRelativePath(workspaceId: string, scanId: string, mimeType: SupportedDocumentMime): string {
    safePathSegment(workspaceId);
    safePathSegment(scanId);
    return path.posix.join(
      'workspaces',
      workspaceId,
      'scans',
      `${scanId}${extensionForMime(mimeType)}`,
    );
  }

  createOriginalReadStream(
    workspaceId: string,
    batchId: string,
    itemId: string,
    mimeType: SupportedDocumentMime,
  ) {
    return createReadStream(this.originalPath(workspaceId, batchId, itemId, mimeType));
  }

  private batchDirectory(workspaceId: string, batchId: string): string {
    safePathSegment(workspaceId);
    safePathSegment(batchId);
    return path.join(this.sourceRoot, workspaceId, batchId);
  }

  private tempDirectory(workspaceId: string, batchId: string): string {
    return path.join(this.batchDirectory(workspaceId, batchId), '.tmp');
  }
}
