import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveGeminiComplianceStatus } from '../compliance/geminiCompliance';

test('Drive-to-Gemini processing fails closed until tier and terms are explicit', () => {
  assert.equal(resolveGeminiComplianceStatus({}).reason, 'SERVICE_TIER_UNVERIFIED');
  assert.equal(resolveGeminiComplianceStatus({
    GEMINI_SERVICE_TIER: 'paid',
  }).driveProcessingApproved, false);
  assert.equal(resolveGeminiComplianceStatus({
    GEMINI_SERVICE_TIER: 'paid',
    GEMINI_DATA_PROCESSING_VERIFIED: '1',
  }).driveProcessingApproved, false);
  assert.equal(resolveGeminiComplianceStatus({
    GEMINI_SERVICE_TIER: 'unpaid',
    GEMINI_DATA_PROCESSING_VERIFIED: '1',
    GEMINI_DRIVE_PROCESSING_APPROVED: '1',
  }).driveProcessingApproved, false);
  assert.deepEqual(resolveGeminiComplianceStatus({
    GEMINI_SERVICE_TIER: 'paid',
    GEMINI_DATA_PROCESSING_VERIFIED: '1',
    GEMINI_DRIVE_PROCESSING_APPROVED: '1',
  }), {
    serviceTier: 'paid',
    dataProcessingTermsVerified: true,
    driveProcessingApproved: true,
    reason: 'APPROVED',
  });
});
