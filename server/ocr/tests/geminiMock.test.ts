import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { resolveGeminiDocumentProcessing } from '../../compliance/featureReleaseGates';

type CapturedRequest = {
  url: string;
  body: {
    contents?: Array<{ parts?: Array<{ text?: string; inline_data?: { mime_type?: string } }> }>;
  };
};

function geminiSuccess() {
  return new Response(JSON.stringify({
    candidates: [{
      content: {
        parts: [{
          text: JSON.stringify({
            documentType: 'national_id',
            holderRole: 'document holder',
            fields: {
              firstName: 'SYNTHETIC',
              lastName: 'PERSON',
              birthDate: '1990-03-05',
              sex: 'F',
              placeOfBirth: null,
              nationality: 'CZE',
              documentNumber: 'TEST12345',
              issueDate: '2020-01-01',
              validUntil: '2030-01-01',
              issuingAuthority: null,
              issuingCountry: 'CZE',
              insuranceNumber: null,
              address: null,
            },
            mrz: null,
            specialtyData: {},
            evidence: [{
              field: 'firstName',
              printedLabel: 'Jméno',
              printedValue: 'SYNTHETIC',
            }],
          }),
        }],
      },
      finishReason: 'STOP',
    }],
    usageMetadata: {
      promptTokenCount: 100,
      candidatesTokenCount: 50,
      totalTokenCount: 150,
    },
  }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

test('Gemini mock accepts images through the shared pipeline', async () => {
  process.env.NODE_ENV = 'test';
  process.env.GEMINI_QUOTA_DISABLED = '1';
  process.env.GEMINI_MIN_REQUEST_INTERVAL_MS = '0';
  process.env.GEMINI_API_KEY = 'synthetic-test-key';
  assert.equal(resolveGeminiDocumentProcessing(process.env).allowed, true);
  const requests: CapturedRequest[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    requests.push({
      url: String(input),
      body: JSON.parse(String(init?.body ?? '{}')) as CapturedRequest['body'],
    });
    return geminiSuccess();
  };
  try {
    const { recognizeDocumentWithGemini } = await import('../../local-ai/geminiOcrCore.ts');
    const image = await sharp({
      create: { width: 80, height: 100, channels: 3, background: '#eeeeee' },
    }).png().toBuffer();
    const result = await recognizeDocumentWithGemini(image, {
      workspaceId: 'synthetic-workspace',
      expectedMimeType: 'image/png',
      maxAttempts: 1,
    });
    assert.equal(result.provider, 'gemini');
    assert.equal(result.result.documentType, 'national_id');
    assert.equal(result.result.fields.firstName, 'SYNTHETIC');
    assert.equal(result.quality.confidence, null);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.contents?.[0]?.parts?.[1]?.inline_data?.mime_type, 'image/jpeg');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('validated PDFs use the same Gemini service and native PDF media type', async () => {
  process.env.GEMINI_QUOTA_DISABLED = '1';
  process.env.GEMINI_API_KEY = 'synthetic-test-key';
  const requests: CapturedRequest[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    requests.push({
      url: String(input),
      body: JSON.parse(String(init?.body ?? '{}')) as CapturedRequest['body'],
    });
    return geminiSuccess();
  };
  try {
    const pdf = await PDFDocument.create();
    pdf.addPage([300, 400]);
    const bytes = Buffer.from(await pdf.save());
    const { recognizeDocumentWithGemini } = await import('../../local-ai/geminiOcrCore.ts');
    const result = await recognizeDocumentWithGemini(bytes, {
      workspaceId: 'synthetic-workspace',
      expectedMimeType: 'application/pdf',
      maxAttempts: 1,
    });
    assert.equal(result.specialData?.pages, 1);
    assert.equal(requests[0].body.contents?.[0]?.parts?.[1]?.inline_data?.mime_type, 'application/pdf');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Gemini transient failures are retried with the configured limit', async () => {
  process.env.GEMINI_QUOTA_DISABLED = '1';
  process.env.GEMINI_API_KEY = 'synthetic-test-key';
  process.env.GEMINI_MIN_REQUEST_INTERVAL_MS = '0';
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response('', { status: 429, headers: { 'retry-after': '0' } });
    }
    return geminiSuccess();
  };
  try {
    const image = await sharp({
      create: { width: 40, height: 40, channels: 3, background: '#ffffff' },
    }).jpeg().toBuffer();
    const { recognizeDocumentWithGemini } = await import('../../local-ai/geminiOcrCore.ts');
    const result = await recognizeDocumentWithGemini(image, {
      workspaceId: 'synthetic-workspace',
      maxAttempts: 2,
    });
    assert.equal(result.success, true);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
