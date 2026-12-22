import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { completeSignedPdfWithEmployerStamp } from '../signing/employerSignatures.ts';

const studio = await readFile(new URL('../../public/docscan-signing-studio.js', import.meta.url), 'utf8');
const employerClient = await readFile(new URL('../../public/docscan-employer-signature.js', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.ts', import.meta.url), 'utf8');

assert.match(studio, /\/api\/workspace\/employer-signatures/);
assert.match(index, /\/api\/workspace\/employer-signatures/);
assert.match(studio, /signal:AbortSignal\.timeout\(25000\)/);
assert.match(employerClient, /server transaction is already committed/);
assert.match(employerClient, /void \(async\(\)=>/);

const pdf = await PDFDocument.create();
for (let page = 0; page < 4; page++) {
  pdf.addPage([595, 842]);
}
const baseline = Buffer.from(await pdf.save());
const image = await sharp({
  create: {
    width: 400,
    height: 150,
    channels: 4,
    background: { r: 15, g: 30, b: 50, alpha: 1 },
  },
}).png().toBuffer();
const completed = await completeSignedPdfWithEmployerStamp(baseline, image);

assert.equal(completed.subarray(0, 5).toString(), '%PDF-');
assert.equal((await PDFDocument.load(completed)).getPageCount(), 4);
assert.ok(completed.length > baseline.length);

console.log('PASS: employer signing uses workspace routes and completes a four-page A4 PDF');
