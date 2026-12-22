import assert from 'node:assert/strict';

import test from 'node:test';
import { spawnSync } from 'node:child_process';

import {
  RELEASE_GATE_NAMES,
  evaluateReleaseGates,
} from '../release-gates.mjs';

function fixture() {
  const gates = Object.fromEntries(
    RELEASE_GATE_NAMES.map(name => [name, { approved: false, blockers: [] }]),
  );
  return {
    serviceName: 'Scanviora AI test fixture',
    operatorType: 'individual',
    operatorName: 'Release Test Operator',
    operatorIdentityVerified: true,
    registeredAddress: null,
    registrationNumber: null,
    generalEmail: 'info@example.test',
    supportEmail: 'support@example.test',
    privacyEmail: 'privacy@example.test',
    securityEmail: 'security@example.test',
    notificationsEmail: 'noreply@example.test',
    contactMonitoringConfirmed: true,
    emailDeliveryVerified: true,
    effectiveDate: '2026-11-14',
    legalDisclosuresApproved: true,
    releaseGates: gates,
    compliance: {
      googleLimitedUseVerified: false,
      googleRestrictedScopeVerification: 'unverified',
      casaAssessment: 'unverified',
      geminiServiceTier: 'unverified',
      geminiDataProcessingTermsVerified: false,
      geminiDocumentProcessingApproved: false,
      geminiDriveProcessingApproved: false,
      legalReviewApproved: false,
    },
  };
}

test('public website release does not depend on Google Drive, CASA or Gemini approval', () => {
  const config = fixture();
  config.releaseGates.PUBLIC_WEBSITE_RELEASE.approved = true;
  const result = evaluateReleaseGates(config).results.PUBLIC_WEBSITE_RELEASE;
  assert.equal(result.passed, true, result.failures.join('\n'));
  assert.equal(evaluateReleaseGates(config).results.GOOGLE_DRIVE_RESTRICTED_ACCESS_RELEASE.passed, false);
  assert.equal(evaluateReleaseGates(config).results.GEMINI_DOCUMENT_PROCESSING_RELEASE.passed, false);
});

test('public website release still requires a developer-supplied verified operator name', () => {
  const config = fixture();
  config.releaseGates.PUBLIC_WEBSITE_RELEASE.approved = true;
  config.operatorName = null;
  config.operatorIdentityVerified = false;
  const result = evaluateReleaseGates(config).results.PUBLIC_WEBSITE_RELEASE;
  assert.equal(result.passed, false);
  assert.match(result.failures.join('\n'), /legal name.*supplied by the developer/i);
});

test('application core release is independent from restricted feature approvals', () => {
  const config = fixture();
  config.releaseGates.APPLICATION_CORE_RELEASE.approved = true;
  const result = evaluateReleaseGates(config).results.APPLICATION_CORE_RELEASE;
  assert.equal(result.passed, true, result.failures.join('\n'));
});

test('Drive and Gemini releases have separate evidence requirements', () => {
  const driveConfig = fixture();
  driveConfig.releaseGates.GOOGLE_DRIVE_RESTRICTED_ACCESS_RELEASE.approved = true;
  driveConfig.compliance.googleLimitedUseVerified = true;
  driveConfig.compliance.googleRestrictedScopeVerification = 'verified';
  driveConfig.compliance.casaAssessment = 'verified';
  const drive = evaluateReleaseGates(driveConfig).results;
  assert.equal(drive.GOOGLE_DRIVE_RESTRICTED_ACCESS_RELEASE.passed, true);
  assert.equal(drive.GEMINI_DOCUMENT_PROCESSING_RELEASE.passed, false);

  const geminiConfig = fixture();
  geminiConfig.releaseGates.GEMINI_DOCUMENT_PROCESSING_RELEASE.approved = true;
  geminiConfig.compliance.googleLimitedUseVerified = true;
  geminiConfig.compliance.geminiServiceTier = 'paid';
  geminiConfig.compliance.geminiDataProcessingTermsVerified = true;
  geminiConfig.compliance.geminiDocumentProcessingApproved = true;
  const gemini = evaluateReleaseGates(geminiConfig).results;
  assert.equal(gemini.GEMINI_DOCUMENT_PROCESSING_RELEASE.passed, true);
  assert.equal(gemini.GOOGLE_DRIVE_RESTRICTED_ACCESS_RELEASE.passed, false);
});

test('the public website gate blocks a release with placeholder configuration', () => {
  const result = spawnSync(process.execPath, ['tools/release-gates.mjs', '--gate', 'PUBLIC_WEBSITE_RELEASE'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /PUBLIC_WEBSITE_RELEASE: BLOCKED/);
});
