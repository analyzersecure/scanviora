import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveDriveRestrictedAccess,
  resolveGeminiDocumentProcessing,
} from '../compliance/featureReleaseGates';

const approvedDrive = {
  GOOGLE_DRIVE_RESTRICTED_ACCESS_RELEASE_APPROVED: '1',
  GOOGLE_DRIVE_RESTRICTED_SCOPE_VERIFIED: '1',
  GOOGLE_DRIVE_CASA_ASSESSMENT_VERIFIED: '1',
  GOOGLE_LIMITED_USE_VERIFIED: '1',
};

test('general production Drive access fails closed and allows exact verification testers only', () => {
  assert.equal(resolveDriveRestrictedAccess({
    NODE_ENV: 'production',
    SCANVIORA_DEPLOYMENT_PROFILE: 'production',
  }, 'user-a').allowed, false);
  assert.equal(resolveDriveRestrictedAccess({
    NODE_ENV: 'production',
    SCANVIORA_DEPLOYMENT_PROFILE: 'verification',
    GOOGLE_DRIVE_CONTROLLED_VERIFICATION_MODE: '1',
    GOOGLE_DRIVE_VERIFICATION_USER_IDS: 'user-a,user-b',
  }, 'user-a').reason, 'CONTROLLED_VERIFICATION');
  assert.equal(resolveDriveRestrictedAccess({
    NODE_ENV: 'production',
    SCANVIORA_DEPLOYMENT_PROFILE: 'verification',
    GOOGLE_DRIVE_CONTROLLED_VERIFICATION_MODE: '1',
    GOOGLE_DRIVE_VERIFICATION_USER_IDS: 'user-a,user-b',
  }, 'general-user').allowed, false);
});

test('Drive approval requires restricted scope, CASA and Limited Use evidence together', () => {
  assert.deepEqual(resolveDriveRestrictedAccess({
    NODE_ENV: 'production',
    ...approvedDrive,
  }, 'user-a'), {
    allowed: true,
    approved: true,
    controlledVerification: false,
    reason: 'APPROVED',
  });
  assert.equal(resolveDriveRestrictedAccess({
    NODE_ENV: 'production',
    ...approvedDrive,
    GOOGLE_DRIVE_CASA_ASSESSMENT_VERIFIED: '0',
  }, 'user-a').allowed, false);
});

test('Gemini production processing needs its own approval and verified tier terms', () => {
  assert.equal(resolveGeminiDocumentProcessing({
    NODE_ENV: 'production',
    SCANVIORA_DEPLOYMENT_PROFILE: 'production',
    GEMINI_API_KEY: 'present-but-not-enough',
    GEMINI_SERVICE_TIER: 'paid',
  }).allowed, false);
  assert.equal(resolveGeminiDocumentProcessing({
    NODE_ENV: 'production',
    SCANVIORA_DEPLOYMENT_PROFILE: 'verification',
    GEMINI_DOCUMENT_PROCESSING_TEST_MODE: '1',
  }).reason, 'CONTROLLED_VERIFICATION');
  assert.deepEqual(resolveGeminiDocumentProcessing({
    NODE_ENV: 'production',
    GEMINI_DOCUMENT_PROCESSING_RELEASE_APPROVED: '1',
    GEMINI_SERVICE_TIER: 'paid',
    GEMINI_DATA_PROCESSING_VERIFIED: '1',
    GEMINI_DOCUMENT_PROCESSING_APPROVED: '1',
  }), {
    allowed: true,
    approved: true,
    controlledVerification: false,
    reason: 'APPROVED',
  });
});
