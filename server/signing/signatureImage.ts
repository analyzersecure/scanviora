export function validateSignaturePng(raw: unknown): string {
  if (typeof raw !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(raw)) {
    throw new Error('Signature must be PNG canvas image');
  }
  const encoded = raw.slice('data:image/png;base64,'.length);
  if (encoded.length > 500_000) throw new Error('Signature is too large');
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length < 150 || bytes.length > 350_000 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('Invalid PNG signature');
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width < 150 || width > 1600 || height < 80 || height > 800) {
    throw new Error('Signature dimensions are invalid');
  }
  return encoded;
}
