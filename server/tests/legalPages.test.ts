import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = new URL('../../public/', import.meta.url);
const workspace = new URL('../../', import.meta.url);
const workspacePath = fileURLToPath(workspace);
const validatorPath = fileURLToPath(new URL('tools/validate-legal-config.mjs', workspace));
const publicContacts = [
  'info@scanviora.example',
  'support@scanviora.example',
  'privacy@scanviora.example',
  'security@scanviora.example',
];

test('all public legal pages are static, English-first localized documents', async () => {
  const routes = new Map([
    ['privacy', 'privacy'],
    ['terms', 'terms'],
    ['delete-account', 'delete-account'],
    ['support', 'support'],
  ]);
  for (const [route, page] of routes) {
    const html = await readFile(new URL(`${route}/index.html`, root), 'utf8');
    assert.match(html, /<html lang="en">/i);
    assert.match(html, new RegExp(`data-legal-page="${page}"`));
    assert.match(html, /data-legal-language="en"/);
    assert.match(html, /data-legal-language="cs"/);
    assert.match(html, /data-legal-language="ru"/);
    assert.match(html, /\/legal\/legal-content\.js/);
    assert.match(html, /\/legal\/legal-config\.js/);
    assert.match(html, /\/legal\/legal\.js/);
    assert.match(html, /data-legal-contact-link=/);
    assert.match(html, /class="legal-brand-mark"[^>]*><img src="\/branding\/scanviora-64\.png"/);
    assert.doesNotMatch(html, /legal-brand-mark[^>]*>\s*<svg/i);
    assert.doesNotMatch(html, /[\w.+-]+@gmail\.com/);
    for (const email of [...publicContacts, 'noreply@scanviora.example']) {
      assert.ok(!html.includes(email), `${route} should receive ${email} from legal-config.js`);
    }
    assert.doesNotMatch(html, /Not configured in this build/i);
    assert.doesNotMatch(html, /GOOGLE_OAUTH_COMPLIANCE_REPORT\.md/i);
    assert.doesNotMatch(html, /repository/i);
    assert.doesNotMatch(html, /self-service account deletion is not implemented/i);
  }
});

test('privacy policy covers the audited Google and AI flows without unsupported zero-retention claims', async () => {
  const [privacy, content, landing] = await Promise.all([
    readFile(new URL('privacy/index.html', root), 'utf8'),
    readFile(new URL('legal/legal-content.js', root), 'utf8'),
    readFile(new URL('scanviora-landing-v4-1.html', root), 'utf8'),
  ]);
  for (const required of [
    'drive.readonly',
    'Gemini',
    'AES-256-GCM',
    'Limited Use',
    'restricted-scope',
    'security assessment',
    'GDPR',
    'PostgreSQL',
    'retention',
    'delete-account',
  ]) {
    assert.ok(privacy.toLowerCase().includes(required.toLowerCase()), required);
  }
  assert.doesNotMatch(privacy, /never (?:stored|used for training|accessed)/i);
  assert.match(content, /privacy:\s*\{/);
  assert.match(content, /terms:\s*\{/);
  assert.match(content, /"delete-account":\s*\{/);
  assert.match(content, /support:\s*\{/);
  assert.match(landing, /href="\/privacy\?lang=en"/);
  assert.match(landing, /href="\/terms\?lang=en"/);
  assert.match(landing, /href="\/delete-account\?lang=en"/);
  assert.match(landing, /href="\/support\?lang=en"/);
  assert.match(landing, /\/legal\/legal-config\.js/);
  assert.match(landing, /CURRENT SERVICE AVAILABILITY/);
  assert.match(landing, /data-release-kind="application-core"/);
  assert.match(landing, /data-release-kind="google-drive"/);
  assert.match(landing, /data-release-kind="gemini"/);
  assert.match(landing, /separately deployed application at app\.scanviora\.example exposes workspace, Drive and Gemini routes/i);
  assert.doesNotMatch(landing, /Drive browsing and Drive-origin import are disabled/i);
  for (const kind of ['general', 'support', 'privacy', 'security']) {
    assert.match(landing, new RegExp(`data-landing-contact="${kind}"`));
  }
});

test('operator details are centralized and support an individual developer', async () => {
  const source = await readFile(new URL('legal/legal-config.js', root), 'utf8');
  const sandbox: { window: { SCANVIORA_LEGAL_CONFIG?: Record<string, unknown> } } = { window: {} };
  vm.runInNewContext(source, sandbox, { timeout: 2_000 });
  const config = sandbox.window.SCANVIORA_LEGAL_CONFIG;
  assert.ok(config);
  assert.equal(config.operatorType, 'individual');
  assert.equal(config.operatorName, null);
  assert.equal(config.operatorIdentityVerified, false);
  assert.equal(config.generalEmail, 'info@scanviora.example');
  assert.equal(config.supportEmail, 'support@scanviora.example');
  assert.equal(config.privacyEmail, 'privacy@scanviora.example');
  assert.equal(config.securityEmail, 'security@scanviora.example');
  assert.equal(config.notificationsEmail, 'noreply@scanviora.example');
  assert.equal(config.contactMonitoringConfirmed, false);
  assert.equal(config.emailDeliveryVerified, false);
  assert.equal(config.registeredAddress, null);
  assert.equal(config.registrationNumber, null);
  assert.equal(config.legalDisclosuresApproved, false);
  const releaseGates = config.releaseGates as Record<string, { approved: boolean }>;
  assert.equal(releaseGates.PUBLIC_WEBSITE_RELEASE.approved, false);
  assert.equal(releaseGates.APPLICATION_CORE_RELEASE.approved, false);
  assert.equal(releaseGates.GOOGLE_DRIVE_RESTRICTED_ACCESS_RELEASE.approved, false);
  assert.equal(releaseGates.GEMINI_DOCUMENT_PROCESSING_RELEASE.approved, false);
  for (const path of [
    'privacy/index.html',
    'terms/index.html',
    'delete-account/index.html',
    'support/index.html',
    'legal/legal-content.js',
  ]) {
    const publicSource = await readFile(new URL(path, root), 'utf8');
    assert.doesNotMatch(publicSource, /[\w.+-]+@gmail\.com/);
    for (const email of [...publicContacts, 'noreply@scanviora.example']) {
      assert.ok(!publicSource.includes(email), `${path} should not duplicate ${email}`);
    }
  }
  const legalClient = await readFile(new URL('legal/legal.js', root), 'utf8');
  assert.match(legalClient, /data-legal-contact-directory/);
  assert.match(legalClient, /notificationsOutbound/);
  assert.match(legalClient, /emailKind|securityEmail/);
});

test('account deletion page exposes explicit reauthentication and ownership-controlled actions', async () => {
  const html = await readFile(new URL('delete-account/index.html', root), 'utf8');
  for (const required of [
    'data-deletion-tool',
    'deletion-password',
    'deletion-confirmation',
    'deletion-retention',
    'legal-retention store',
    'workspace ownership',
  ]) {
    assert.ok(html.toLowerCase().includes(required.toLowerCase()), required);
  }
  const legalJs = await readFile(new URL('legal/legal.js', root), 'utf8');
  assert.match(legalJs, /\/api\/account\/deletion\/status/);
  assert.match(legalJs, /\/api\/account\/delete/);
  assert.match(legalJs, /PASSWORD_REAUTHENTICATION_REQUIRED|password/);
  assert.match(legalJs, /acknowledgeRetention/);
  assert.match(legalJs, /DELETE MY ACCOUNT/);
  const settings = await readFile(new URL('../src/pages/Settings.tsx', root), 'utf8');
  assert.match(settings, /to="\/delete-account"/);
  assert.match(settings, /Account deletion/);
});

test('independent release validators fail closed without coupling the public website to Google approval', () => {
  const local = spawnSync(process.execPath, [validatorPath], {
    cwd: workspacePath,
    encoding: 'utf8',
  });
  assert.equal(local.status, 0, local.stderr);

  const publicWebsite = spawnSync(process.execPath, [
    validatorPath,
    '--gate',
    'PUBLIC_WEBSITE_RELEASE',
  ], {
    cwd: workspacePath,
    encoding: 'utf8',
  });
  assert.equal(publicWebsite.status, 1);
  assert.match(publicWebsite.stdout, /PUBLIC_WEBSITE_RELEASE: BLOCKED/);
  assert.match(publicWebsite.stdout, /operator.*name/i);
  assert.doesNotMatch(publicWebsite.stdout, /Limited Use|CASA|Gemini service tier/);

  const drive = spawnSync(process.execPath, [
    validatorPath,
    '--gate',
    'GOOGLE_DRIVE_RESTRICTED_ACCESS_RELEASE',
  ], {
    cwd: workspacePath,
    encoding: 'utf8',
  });
  assert.equal(drive.status, 1);
  assert.match(drive.stdout, /restricted-scope verification/);
  assert.match(drive.stdout, /CASA/);
});

