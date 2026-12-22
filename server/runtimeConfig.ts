export type RuntimeConfiguration = {
  nodeEnv: 'development' | 'test' | 'production';
  production: boolean;
  host: string;
  port: number;
  release: string;
};

type Environment = Record<string, string | undefined>;

function required(env: Environment, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`PRODUCTION_CONFIG:${name}_MISSING`);
  return value;
}

function secureUrl(env: Environment, name: string): URL {
  const value = required(env, name);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`PRODUCTION_CONFIG:${name}_INVALID_URL`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`PRODUCTION_CONFIG:${name}_MUST_USE_HTTPS`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`PRODUCTION_CONFIG:${name}_MUST_NOT_CONTAIN_CREDENTIALS`);
  }
  return parsed;
}

function validateProduction(env: Environment): void {
  const databaseUrl = required(env, 'DATABASE_URL');
  if (!/^postgres(?:ql)?:\/\//i.test(databaseUrl)) {
    throw new Error('PRODUCTION_CONFIG:DATABASE_URL_INVALID');
  }
  if ((env.BETTER_AUTH_SECRET ?? '').trim().length < 32) {
    throw new Error('PRODUCTION_CONFIG:BETTER_AUTH_SECRET_TOO_SHORT');
  }
  if (env.SCANVIORA_AUTH_PHASE1 !== '1') {
    throw new Error('PRODUCTION_CONFIG:SCANVIORA_AUTH_PHASE1_REQUIRED');
  }
  if (env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION !== '1') {
    throw new Error('PRODUCTION_CONFIG:EMAIL_VERIFICATION_REQUIRED');
  }
  required(env, 'SCANVIORA_SMTP_URL');
  required(env, 'SCANVIORA_MAIL_FROM');
  const geminiProcessingEnabled =
    env.GEMINI_DOCUMENT_PROCESSING_RELEASE_APPROVED === '1'
    || (env.SCANVIORA_DEPLOYMENT_PROFILE === 'verification'
      && env.GEMINI_DOCUMENT_PROCESSING_TEST_MODE === '1');
  if (geminiProcessingEnabled) required(env, 'GEMINI_API_KEY');
  if (env.GEMINI_MODEL?.trim()
      && !/^[a-zA-Z0-9._-]{3,100}$/.test(env.GEMINI_MODEL.trim())) {
    throw new Error('PRODUCTION_CONFIG:GEMINI_MODEL_INVALID');
  }
  for (const name of [
    'GEMINI_MAX_REQUESTS_PER_DAY',
    'GEMINI_CONCURRENCY',
    'GEMINI_MIN_REQUEST_INTERVAL_MS',
    'BATCH_WORKER_CONCURRENCY',
  ]) {
    const raw = env[name]?.trim();
    if (raw && (!/^\d+$/.test(raw) || Number(raw) < 0)) {
      throw new Error(`PRODUCTION_CONFIG:${name}_INVALID`);
    }
  }
  if (env.DOC_SCAN_SIGNING_DEMO_MODE === 'true') {
    throw new Error('PRODUCTION_CONFIG:DEMO_SIGNING_MUST_BE_DISABLED');
  }

  const authUrl = secureUrl(env, 'BETTER_AUTH_URL');
  const trustedValues = required(env, 'SCANVIORA_AUTH_TRUSTED_ORIGINS')
    .split(',').map(value => value.trim()).filter(Boolean);
  if (!trustedValues.length) {
    throw new Error('PRODUCTION_CONFIG:SCANVIORA_AUTH_TRUSTED_ORIGINS_EMPTY');
  }
  const trusted = trustedValues.map(value => {
    let origin: URL;
    try {
      origin = new URL(value);
    } catch {
      throw new Error('PRODUCTION_CONFIG:SCANVIORA_AUTH_TRUSTED_ORIGINS_INVALID');
    }
    if (origin.protocol !== 'https:') {
      throw new Error('PRODUCTION_CONFIG:SCANVIORA_AUTH_TRUSTED_ORIGINS_MUST_USE_HTTPS');
    }
    if (origin.origin !== value.replace(/\/$/, '')) {
      throw new Error('PRODUCTION_CONFIG:SCANVIORA_AUTH_TRUSTED_ORIGINS_MUST_BE_ORIGINS');
    }
    return origin.origin;
  });
  if (!trusted.includes(authUrl.origin)) {
    throw new Error('PRODUCTION_CONFIG:BETTER_AUTH_URL_NOT_TRUSTED');
  }

  for (const name of ['DOC_SCAN_PUBLIC_SIGNING_URL', 'GOOGLE_DRIVE_REDIRECT_URI']) {
    if (env[name]?.trim()) secureUrl(env, name);
  }
}

export function validateRuntimeEnvironment(env: Environment): RuntimeConfiguration {
  const rawNodeEnv = env.NODE_ENV?.trim() || 'development';
  if (!['development', 'test', 'production'].includes(rawNodeEnv)) {
    throw new Error('INVALID_NODE_ENV');
  }
  const nodeEnv = rawNodeEnv as RuntimeConfiguration['nodeEnv'];
  const production = nodeEnv === 'production';
  if (production) validateProduction(env);

  const rawPort = env.SCANVIORA_API_PORT?.trim() || env.PORT?.trim() || '3001';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`INVALID_API_PORT:${rawPort}`);
  }

  const host = env.SCANVIORA_API_HOST?.trim() || '127.0.0.1';
  if (!/^(?:127\.0\.0\.1|0\.0\.0\.0|::1|localhost|[a-zA-Z0-9.-]+)$/.test(host)) {
    throw new Error('INVALID_API_HOST');
  }

  return {
    nodeEnv,
    production,
    host,
    port,
    release: env.SCANVIORA_RELEASE?.trim() || 'development',
  };
}
