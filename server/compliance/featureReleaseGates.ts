type Environment = Record<string, string | undefined>;

function marked(value: string | undefined): boolean {
  return value?.trim() === '1';
}

function commaList(value: string | undefined): Set<string> {
  return new Set(
    (value ?? '')
      .split(',')
      .map(item => item.trim())
      .filter(Boolean),
  );
}

export type DriveRestrictedAccessDecision = {
  allowed: boolean;
  approved: boolean;
  controlledVerification: boolean;
  reason:
    | 'APPROVED'
    | 'CONTROLLED_VERIFICATION'
    | 'RESTRICTED_ACCESS_NOT_APPROVED'
    | 'RESTRICTED_SCOPE_UNVERIFIED'
    | 'CASA_UNVERIFIED'
    | 'LIMITED_USE_UNVERIFIED';
};

/**
 * General production users receive Drive access only after the independent
 * restricted-access release gate is complete. A separately configured
 * verification deployment may expose it to exact user IDs for controlled tests.
 */
export function resolveDriveRestrictedAccess(
  env: Environment,
  userId: string,
): DriveRestrictedAccessDecision {
  const restrictedScopeVerified = marked(env.GOOGLE_DRIVE_RESTRICTED_SCOPE_VERIFIED);
  const casaVerified = marked(env.GOOGLE_DRIVE_CASA_ASSESSMENT_VERIFIED);
  const limitedUseVerified = marked(env.GOOGLE_LIMITED_USE_VERIFIED);
  const releaseApproved = marked(env.GOOGLE_DRIVE_RESTRICTED_ACCESS_RELEASE_APPROVED);

  if (releaseApproved && restrictedScopeVerified && casaVerified && limitedUseVerified) {
    return {
      allowed: true,
      approved: true,
      controlledVerification: false,
      reason: 'APPROVED',
    };
  }

  const profile = env.SCANVIORA_DEPLOYMENT_PROFILE?.trim()
    || (env.NODE_ENV === 'production' ? 'production' : 'development');
  const controlledVerification = profile === 'verification'
    && marked(env.GOOGLE_DRIVE_CONTROLLED_VERIFICATION_MODE)
    && commaList(env.GOOGLE_DRIVE_VERIFICATION_USER_IDS).has(userId);
  if (controlledVerification) {
    return {
      allowed: true,
      approved: false,
      controlledVerification: true,
      reason: 'CONTROLLED_VERIFICATION',
    };
  }

  let reason: DriveRestrictedAccessDecision['reason'] = 'RESTRICTED_ACCESS_NOT_APPROVED';
  if (releaseApproved && !restrictedScopeVerified) reason = 'RESTRICTED_SCOPE_UNVERIFIED';
  else if (releaseApproved && !casaVerified) reason = 'CASA_UNVERIFIED';
  else if (releaseApproved && !limitedUseVerified) reason = 'LIMITED_USE_UNVERIFIED';
  return {
    allowed: false,
    approved: false,
    controlledVerification: false,
    reason,
  };
}

export type GeminiDocumentProcessingDecision = {
  allowed: boolean;
  approved: boolean;
  controlledVerification: boolean;
  reason:
    | 'APPROVED'
    | 'CONTROLLED_VERIFICATION'
    | 'RELEASE_NOT_APPROVED'
    | 'SERVICE_TIER_UNVERIFIED'
    | 'DATA_PROCESSING_TERMS_UNVERIFIED';
};

export const GEMINI_REQUIRED_RELEASE_CONFIGURATION = [
  'GEMINI_API_KEY',
  'GEMINI_SERVICE_TIER',
  'GEMINI_DATA_PROCESSING_VERIFIED',
  'GEMINI_DOCUMENT_PROCESSING_APPROVED',
  'GEMINI_DOCUMENT_PROCESSING_RELEASE_APPROVED',
] as const;

export function geminiDocumentProcessingUnavailableReason(
  decision: GeminiDocumentProcessingDecision,
): string {
  if (decision.reason === 'SERVICE_TIER_UNVERIFIED') {
    return 'Gemini document processing is unavailable because the actual service tier is not verified.';
  }
  if (decision.reason === 'DATA_PROCESSING_TERMS_UNVERIFIED') {
    return 'Gemini document processing is unavailable because the applicable data-processing terms are not verified.';
  }
  return 'Gemini document processing is unavailable because its production release approval is incomplete.';
}

/**
 * All Gemini document requests pass through this independent decision.
 * Test/verification environments are opt-in; general production never derives
 * permission merely from an API key or running under NODE_ENV=production.
 */
export function resolveGeminiDocumentProcessing(
  env: Environment,
): GeminiDocumentProcessingDecision {
  const tier = env.GEMINI_SERVICE_TIER?.trim().toLowerCase();
  const tierVerified = tier === 'paid' || tier === 'unpaid';
  const termsVerified = marked(env.GEMINI_DATA_PROCESSING_VERIFIED);
  const processingApproved = marked(env.GEMINI_DOCUMENT_PROCESSING_APPROVED);
  const releaseApproved = marked(env.GEMINI_DOCUMENT_PROCESSING_RELEASE_APPROVED);

  if (releaseApproved && tierVerified && termsVerified && processingApproved) {
    return {
      allowed: true,
      approved: true,
      controlledVerification: false,
      reason: 'APPROVED',
    };
  }

  const nodeEnv = env.NODE_ENV?.trim() || 'development';
  const profile = env.SCANVIORA_DEPLOYMENT_PROFILE?.trim() || 'default';
  const controlledVerification = nodeEnv === 'test'
    || Boolean(env.NODE_TEST_CONTEXT)
    || (profile === 'verification'
      && marked(env.GEMINI_DOCUMENT_PROCESSING_TEST_MODE));
  if (controlledVerification) {
    return {
      allowed: true,
      approved: false,
      controlledVerification: true,
      reason: 'CONTROLLED_VERIFICATION',
    };
  }

  let reason: GeminiDocumentProcessingDecision['reason'] = 'RELEASE_NOT_APPROVED';
  if (!tierVerified) reason = 'SERVICE_TIER_UNVERIFIED';
  else if (!termsVerified) reason = 'DATA_PROCESSING_TERMS_UNVERIFIED';
  return {
    allowed: false,
    approved: false,
    controlledVerification: false,
    reason,
  };
}
