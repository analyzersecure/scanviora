import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import {
  inspectDocument,
  InvalidDocumentError,
  MAX_PDF_PAGES,
} from '../documentMedia';

test('document media is validated from bytes, not the declared MIME', async () => {
  const image = await sharp({
    create: { width: 40, height: 40, channels: 3, background: '#ffffff' },
  }).jpeg().toBuffer();
  assert.deepEqual(await inspectDocument(image), {
    mimeType: 'image/jpeg',
    extension: '.jpg',
    pages: null,
  });
  await assert.rejects(
    inspectDocument(image, 'application/pdf'),
    (error: unknown) => error instanceof InvalidDocumentError
      && error.code === 'DOCUMENT_SIGNATURE_INVALID',
  );

  const pdf = await PDFDocument.create();
  pdf.addPage([300, 400]);
  const pdfBytes = Buffer.from(await pdf.save());
  const inspected = await inspectDocument(pdfBytes, 'application/pdf');
  assert.equal(inspected.mimeType, 'application/pdf');
  assert.equal(inspected.pages, 1);
});

test('PDF page limit rejects oversized synthetic PDFs', async () => {
  const pdf = await PDFDocument.create();
  for (let index = 0; index <= MAX_PDF_PAGES; index += 1) {
    pdf.addPage([100, 100]);
  }
  const bytes = Buffer.from(await pdf.save());
  await assert.rejects(
    inspectDocument(bytes, 'application/pdf'),
    (error: unknown) => error instanceof InvalidDocumentError
      && error.code === 'PDF_PAGE_LIMIT',
  );
});
