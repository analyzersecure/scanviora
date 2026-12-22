import { extname } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { GEMINI_MAX_MEDIA_BYTES } from '../ai/geminiProvider';

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;
export const MAX_PDF_PAGES = 20;
export const SUPPORTED_DOCUMENT_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export type SupportedDocumentMime = typeof SUPPORTED_DOCUMENT_MIMES[number];

export type InspectedDocument = {
  mimeType: SupportedDocumentMime;
  extension: '.jpg' | '.png' | '.webp' | '.pdf';
  pages: number | null;
};

export class InvalidDocumentError extends Error {
  constructor(public readonly code:
    | 'DOCUMENT_EMPTY'
    | 'DOCUMENT_TOO_LARGE'
    | 'DOCUMENT_FORMAT_UNSUPPORTED'
    | 'DOCUMENT_SIGNATURE_INVALID'
    | 'PDF_INVALID'
    | 'PDF_ENCRYPTED'
    | 'PDF_PAGE_LIMIT'
    | 'IMAGE_DIMENSIONS_INVALID') {
    super(code);
    this.name = 'InvalidDocumentError';
  }
}

export function extensionForMime(mimeType: SupportedDocumentMime): InspectedDocument['extension'] {
  if (mimeType === 'image/jpeg') return '.jpg';
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/webp') return '.webp';
  return '.pdf';
}

export function safeOriginalName(value: unknown): string {
  const base = String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\\/]/g, '_')
    .trim()
    .slice(0, 180);
  return base || 'document';
}

function declaredMimeMatches(declared: string | undefined, actual: SupportedDocumentMime): boolean {
  if (!declared) return true;
  if (declared === actual) return true;
  return declared === 'image/jpg' && actual === 'image/jpeg';
}

/** Inspect bytes rather than trusting the multipart Content-Type header. */
export async function inspectDocument(
  bytes: Buffer,
  declaredMime?: string,
): Promise<InspectedDocument> {
  if (!Buffer.isBuffer(bytes) || bytes.length < 16) {
    throw new InvalidDocumentError('DOCUMENT_EMPTY');
  }
  if (bytes.length > MAX_DOCUMENT_BYTES) {
    throw new InvalidDocumentError('DOCUMENT_TOO_LARGE');
  }

  if (bytes.subarray(0, 5).toString('ascii') === '%PDF-') {
    if (bytes.length > GEMINI_MAX_MEDIA_BYTES) {
      throw new InvalidDocumentError('DOCUMENT_TOO_LARGE');
    }
    let pdf: PDFDocument;
    try {
      pdf = await PDFDocument.load(bytes, {
        ignoreEncryption: false,
        updateMetadata: false,
      });
    } catch (error) {
      if (/encrypt|password/i.test(String((error as Error).message))) {
        throw new InvalidDocumentError('PDF_ENCRYPTED');
      }
      throw new InvalidDocumentError('PDF_INVALID');
    }
    const pages = pdf.getPageCount();
    if (pages < 1) throw new InvalidDocumentError('PDF_INVALID');
    if (pages > MAX_PDF_PAGES) throw new InvalidDocumentError('PDF_PAGE_LIMIT');
    const actual: SupportedDocumentMime = 'application/pdf';
    if (!declaredMimeMatches(declaredMime, actual)) {
      throw new InvalidDocumentError('DOCUMENT_SIGNATURE_INVALID');
    }
    return { mimeType: actual, extension: '.pdf', pages };
  }

  let metadata: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    metadata = await sharp(bytes, {
      limitInputPixels: 24_000_000,
      animated: false,
    }).metadata();
  } catch {
    throw new InvalidDocumentError('DOCUMENT_SIGNATURE_INVALID');
  }
  const actual = metadata.format === 'jpeg'
    ? 'image/jpeg'
    : metadata.format === 'png'
      ? 'image/png'
      : metadata.format === 'webp'
        ? 'image/webp'
        : null;
  if (!actual) throw new InvalidDocumentError('DOCUMENT_FORMAT_UNSUPPORTED');
  if (!declaredMimeMatches(declaredMime, actual)) {
    throw new InvalidDocumentError('DOCUMENT_SIGNATURE_INVALID');
  }
  if (!metadata.width || !metadata.height || metadata.width < 32 || metadata.height < 32) {
    throw new InvalidDocumentError('IMAGE_DIMENSIONS_INVALID');
  }
  if ((metadata.pages ?? 1) > 1) {
    throw new InvalidDocumentError('DOCUMENT_FORMAT_UNSUPPORTED');
  }
  return {
    mimeType: actual,
    extension: extensionForMime(actual),
    pages: null,
  };
}

export function likelySupportedExtension(fileName: string): boolean {
  return new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf']).has(extname(fileName).toLowerCase());
}
