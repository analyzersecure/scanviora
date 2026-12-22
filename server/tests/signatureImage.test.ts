import assert from 'node:assert/strict';
import sharp from 'sharp';
import { validateSignaturePng } from '../signing/signatureImage.ts';

async function signature(width: number, height: number): Promise<string> {
  const bytes = await sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 0 },
    },
  }).png().toBuffer();
  return `data:image/png;base64,${bytes.toString('base64')}`;
}

const accepted = await signature(1200, 330);
assert.equal(validateSignaturePng(accepted), accepted.slice('data:image/png;base64,'.length));

await assert.rejects(
  async () => validateSignaturePng(await signature(100, 40)),
  /dimensions are invalid/,
);
assert.throws(() => validateSignaturePng('data:image/png;base64,AAAA'), /Invalid PNG signature/);

console.log('PASS: normalized high-DPI signature PNG is accepted and invalid images are rejected');
