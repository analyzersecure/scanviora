export type GeminiServiceTier = "paid" | "unpaid" | "unverified";

export type GeminiComplianceStatus = {
  serviceTier: GeminiServiceTier;
  dataProcessingTermsVerified: boolean;
  driveProcessingApproved: boolean;
  reason:
    | "APPROVED"
    | "SERVICE_TIER_UNVERIFIED"
    | "DATA_PROCESSING_TERMS_UNVERIFIED"
    | "DRIVE_PROCESSING_NOT_APPROVED"
    | "UNPAID_TIER_NOT_APPROVED_FOR_DRIVE";
};

type Environment = Record<string, string | undefined>;

function marked(value: string | undefined): boolean {
  return value?.trim() === "1";
}

/**
 * Drive content may be sent to Gemini only after a deployment owner has
 * verified the actual Google AI service tier, the applicable terms and the
 * Drive-specific transfer. An API key alone does not establish any of those.
 */
export function resolveGeminiComplianceStatus(
  env: Environment,
): GeminiComplianceStatus {
  const rawTier = env.GEMINI_SERVICE_TIER?.trim().toLowerCase();
  const serviceTier: GeminiServiceTier = rawTier === "paid" || rawTier === "unpaid"
    ? rawTier
    : "unverified";
  const dataProcessingTermsVerified = marked(env.GEMINI_DATA_PROCESSING_VERIFIED);
  const driveProcessingApproved = marked(env.GEMINI_DRIVE_PROCESSING_APPROVED);

  if (serviceTier === "unverified") {
    return {
      serviceTier,
      dataProcessingTermsVerified,
      driveProcessingApproved: false,
      reason: "SERVICE_TIER_UNVERIFIED",
    };
  }
  if (!dataProcessingTermsVerified) {
    return {
      serviceTier,
      dataProcessingTermsVerified,
      driveProcessingApproved: false,
      reason: "DATA_PROCESSING_TERMS_UNVERIFIED",
    };
  }
  if (!driveProcessingApproved) {
    return {
      serviceTier,
      dataProcessingTermsVerified,
      driveProcessingApproved: false,
      reason: "DRIVE_PROCESSING_NOT_APPROVED",
    };
  }
  if (serviceTier !== "paid") {
    return {
      serviceTier,
      dataProcessingTermsVerified,
      driveProcessingApproved: false,
      reason: "UNPAID_TIER_NOT_APPROVED_FOR_DRIVE",
    };
  }
  return {
    serviceTier,
    dataProcessingTermsVerified,
    driveProcessingApproved: true,
    reason: "APPROVED",
  };
}
