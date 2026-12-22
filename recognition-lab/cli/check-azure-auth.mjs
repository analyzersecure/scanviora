#!/usr/bin/env node
/**
 * DOC SCAN — Azure Document Intelligence credential diagnostic.
 * Only GETs the model catalogue. Never sends photographs, logs API keys,
 * reads/writes the DOC SCAN database, or modifies .env.
 * Intended to be placed in doc-scan/recognition-lab/cli/.
 */
import {access} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateEndpoint} from '../ocr/azureReader.mjs';

const cliDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(cliDir, '..', '..');
const envFile = path.join(projectRoot, '.env');

async function main() {
  if (process.argv.slice(2).includes('--help')) {
    console.log('Run: node cli/check-azure-auth.mjs\nChecks Azure Document Intelligence credentials without uploading files.');
    return;
  }
  await access(envFile);
  if (typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envFile);
  } else {
    const {default: dotenv} = await import('dotenv');
    dotenv.config({path: envFile});
  }
  const endpoint = process.env.DOCUMENT_INTELLIGENCE_ENDPOINT;
  const apiKey = process.env.DOCUMENT_INTELLIGENCE_API_KEY;
  if (!endpoint || !apiKey) {
    console.log('AUTH CONFIG MISSING: both DOCUMENT_INTELLIGENCE_ENDPOINT and DOCUMENT_INTELLIGENCE_API_KEY are required.');
    process.exitCode = 2;
    return;
  }
  const origin = validateEndpoint(endpoint);
  console.log('Azure host:', new URL(origin).hostname);
  if (apiKey !== apiKey.trim()) {
    console.log('WARNING: API key contains leading or trailing whitespace. Check .env.');
  }
  const url = new URL('/documentintelligence/documentModels', origin);
  url.searchParams.set('api-version', '2024-11-30');
  let response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {'Ocp-Apim-Subscription-Key': apiKey},
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    // Avoid dumping URL, headers, credentials or HTTP bodies.
    console.log('NETWORK ERROR:', error?.name === 'TimeoutError' ? 'request timed out' : 'could not contact endpoint (DNS / TLS / network).');
    process.exitCode = 3;
    return;
  }
  console.log('Azure authentication test: HTTP', response.status);
  if (response.status === 200) {
    console.log('PASS: the configured key and endpoint are accepted by Azure Document Intelligence (model catalogue).');
    return;
  }
  // Only code is shown; never print error.message or response body.
  try {
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('json')) {
      const data = await response.json();
      const code = data?.error?.code;
      if (typeof code === 'string' && /^[a-z0-9_.-]{1,64}$/i.test(code)) console.log('Azure error code:', code);
    }
  } catch { /* error details are optional */ }
  if (response.status === 401) console.log('FAIL: verify KEY 1/KEY 2 and endpoint belong to the SAME Azure Document Intelligence resource.');
  else if (response.status === 403) console.log('FAIL: resource policies, authentication permissions or network access may block this request.');
  else if (response.status === 404) console.log('FAIL: endpoint/service/API version could be wrong or unsupported.');
  else console.log('FAIL: check Azure resource endpoint, service status and access restrictions.');
  process.exitCode = 1;
}
main().catch(err => {
  console.log('ERROR:', err instanceof TypeError ? 'invalid Azure endpoint configuration' : err?.code === 'ENOENT' ? 'project .env not found' : 'diagnostic failed; check path and settings');
  process.exitCode = 1;
});
