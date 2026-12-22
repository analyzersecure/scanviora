/**
 * DOC SCAN Recognition Lab V0.2 — Azure Document Intelligence REST adapter.
 * Network requests are ONLY to the configured Azure endpoint. No database access.
 * Node >= 20. Uses prebuilt-layout (+ keyValuePairs) and optionally prebuilt-idDocument.
 * This laboratory code is not an authenticated production API.
 */
import { readFile } from 'node:fs/promises';

export const API_VERSION = '2024-11-30';
const SUPPORTED_MODELS = new Set(['prebuilt-layout', 'prebuilt-read', 'prebuilt-idDocument']);

export function validateEndpoint(value) {
  if (!value || typeof value !== 'string') throw new Error('DOCUMENT_INTELLIGENCE_ENDPOINT is missing');
  const url = new URL(value.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !url.hostname) {
    throw new Error('Azure endpoint must be a plain HTTPS URL without credentials or query');
  }
  if (url.pathname !== '/' && url.pathname !== '') throw new Error('Azure endpoint must not contain a path');
  return url.origin;
}

function operationUrl(endpoint, value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== endpoint) {
    throw new Error('Azure returned an operation URL on an unexpected host; refused to forward credentials');
  }
  return url.href;
}

function retryDelayMs(headers, attempt) {
  const retryAfter = headers?.get?.('retry-after');
  if (retryAfter && /^\d+$/.test(retryAfter)) return Math.min(Number(retryAfter) * 1000, 15000);
  return Math.min(1500 * 2 ** attempt, 10000);
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function azureAnalyze({endpoint, apiKey, bytes, model = 'prebuilt-layout', fetchFn = fetch,
  sleepFn = pause, timeoutMs = 180000, maxRetries = 3, useKeyValues = true}) {
  const origin = validateEndpoint(endpoint);
  if (!apiKey || typeof apiKey !== 'string') throw new Error('DOCUMENT_INTELLIGENCE_API_KEY is missing');
  if (!SUPPORTED_MODELS.has(model)) throw new Error('Unsupported Azure model');
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new Error('Image bytes missing');
  const u = new URL(`/documentintelligence/documentModels/${model}:analyze`, origin);
  u.searchParams.set('api-version', API_VERSION);
  if (model === 'prebuilt-layout' && useKeyValues) u.searchParams.set('features', 'keyValuePairs');
  const headers = {'Content-Type': 'application/json', 'Ocp-Apim-Subscription-Key': apiKey};
  const requestBody = JSON.stringify({base64Source: bytes.toString('base64')});
  const deadline = Date.now() + timeoutMs;

  async function makeRequest(url, method, body) {
    for (let attempt = 0; ; attempt++) {
      const response = await fetchFn(url, {method, headers, ...(body ? {body} : {}), signal: AbortSignal.timeout(Math.min(45000, Math.max(1000, deadline - Date.now())))});
      if ([429, 500, 502, 503, 504].includes(response.status) && attempt < maxRetries && Date.now() < deadline - 1500) {
        await sleepFn(retryDelayMs(response.headers, attempt));
        continue;
      }
      if (!response.ok) {
        // Never print the body, request or secret: Azure error payloads may contain document data.
        throw new Error(`Azure ${model} request failed (HTTP ${response.status})`);
      }
      return response;
    }
  }

  const initial = await makeRequest(u.href, 'POST', requestBody);
  const location = initial.headers.get('operation-location');
  if (!location) throw new Error(`Azure ${model} did not provide Operation-Location`);
  const pollUrl = operationUrl(origin, location);
  for (let polls = 0; polls < 90; polls++) {
    if (Date.now() >= deadline) throw new Error(`Azure ${model} analysis timed out`);
    await sleepFn(polls === 0 ? 600 : 1800);
    const response = await makeRequest(pollUrl, 'GET');
    const payload = await response.json();
    const status = String(payload.status ?? '').toLowerCase();
    if (status === 'succeeded') {
      if (!payload.analyzeResult) throw new Error(`Azure ${model} succeeded without analyzeResult`);
      return payload.analyzeResult;
    }
    if (status === 'failed' || status === 'canceled') throw new Error(`Azure ${model} returned ${status}`);
    if (!['running', 'notstarted'].includes(status)) throw new Error(`Azure ${model} returned unexpected status`);
  }
  throw new Error(`Azure ${model} poll limit exceeded`);
}

export function normalizeAzureResult(result) {
  // Keep page/line order, which is essential for recognizing separate roles in contracts.
  const lines = (result.pages ?? []).flatMap((page, index) =>
    (page.lines ?? []).map((entry, i) => ({page: page.pageNumber ?? index + 1,
      line: i + 1, content: String(entry.content ?? '').trim()})).filter(x => x.content));
  const pairs = (result.keyValuePairs ?? []).map(pair => ({
    key: String(pair.key?.content ?? '').trim(), value: String(pair.value?.content ?? '').trim(),
    confidence: pair.confidence ?? null,
  })).filter(x => x.key && x.value);
  const pageText = lines.length ? lines.map(x => x.content).join('\n') : String(result.content ?? '');
  // Layout may separate a label from a handwritten value. Append canonical key:value lines
  // to assist downstream parsers; do not override original OCR ordering or discard the raw text.
  const pairLines = pairs.map(p => `${p.key}: ${p.value}`).join('\n');
  return {text: pageText + (pairLines ? '\n' + pairLines : ''), originalText: pageText,
    pages: (result.pages ?? []).length, lines, keyValuePairs: pairs};
}

const fieldValue = f => {
  if (!f) return '';
  return String(f.valueString ?? f.valueDate ?? f.valueCountryRegion ?? f.content ?? '').trim();
};
export function parseAzureIdentity(result) {
  const documents = result.documents ?? [];
  const doc = documents[0];
  if (!doc) return null;
  const f = doc.fields ?? {};
  const firstName = fieldValue(f.FirstName);
  const lastName = fieldValue(f.LastName);
  const birthDate = fieldValue(f.DateOfBirth);
  const number = fieldValue(f.DocumentNumber);
  const docType = String(doc.docType ?? '').toLowerCase();
  const role = {firstName, lastName, birthDate, role:'document_holder',
    evidence:['azure_id_document', 'given_name', 'surname', 'birth_date']};
  return {ownerCandidates: firstName && lastName && /^\d{4}-\d\d-\d\d$/.test(birthDate) ? [role] : [],
    documentType: docType.includes('passport') ? 'passport' : docType.includes('residence') ? 'residence_permit' :
      docType.includes('identity') || docType.includes('idcard') ? 'national_id' : 'identity_document',
    documentNumber: number || null, confidence: typeof doc.confidence === 'number' ? doc.confidence : null,
    fields: {firstName, lastName, birthDate, documentNumber:number}, rawDocType: docType};
}

export async function prepareAzureImage(filePath, ext) {
  const bytes = await readFile(filePath);
  if (ext.toLowerCase() === '.webp') {
    // sharp is already a project dependency; it resolves from the parent doc-scan/node_modules.
    const {default: sharp} = await import('sharp');
    return await sharp(bytes, {limitInputPixels: 80_000_000}).png().toBuffer();
  }
  return bytes;
}
