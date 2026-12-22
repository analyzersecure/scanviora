const base = (process.env.SCANVIORA_SMOKE_BASE_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');

async function request(path) {
  const response = await fetch(base + path, {
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
  return { status: response.status, body: await response.text() };
}

const live = await request('/health/live');
if (live.status !== 200) throw new Error(`/health/live returned ${live.status}`);

const ready = await request('/health/ready');
if (ready.status !== 200) throw new Error(`/health/ready returned ${ready.status}: ${ready.body}`);

const auth = await request('/api/auth-status');
if (auth.status !== 200) throw new Error(`/api/auth-status returned ${auth.status}`);
const authBody = JSON.parse(auth.body);
if (authBody.enabled !== true) throw new Error('Authentication is not enabled');

const workspace = await request('/api/workspace/me');
if (workspace.status !== 401) throw new Error(`Unauthenticated workspace request returned ${workspace.status}`);

const legacy = await request('/api/person');
if (legacy.status !== 423) throw new Error(`Legacy API gate returned ${legacy.status}`);

console.log('PASS: live/readiness, auth status, unauthenticated workspace, and legacy API isolation');
