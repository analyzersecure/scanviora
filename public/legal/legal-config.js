/*
 * Single source of public operator and compliance configuration.
 * Values are drawn from the repository's established developer identity and
 * the operator's verified Cloudflare Email Routing addresses. Do not add a
 * company, registration number or postal address unless the operator supplies
 * verified records.
 */
window.SCANVIORA_LEGAL_CONFIG = Object.freeze({
  serviceName: "Scanviora AI",
  operatorType: "individual",
  operatorName: null,
  legalEntityName: null,
  operatorIdentityVerified: false,
  registeredAddress: null,
  registrationNumber: null,
  generalEmail: "info@scanviora.example",
  supportEmail: "support@scanviora.example",
  privacyEmail: "privacy@scanviora.example",
  securityEmail: "security@scanviora.example",
  notificationsEmail: "noreply@scanviora.example",
  contactMonitoringConfirmed: false,
  emailDeliveryVerified: false,
  euRepresentative: null,
  supervisoryAuthority: null,
  effectiveDate: "2026-11-14",
  legalDisclosuresApproved: false,
  releaseGates: Object.freeze({
    PUBLIC_WEBSITE_RELEASE: Object.freeze({
      approved: false,
      blockers: Object.freeze([
        "The verified individual operator's legal name has not been supplied.",
        "The operator has not approved the final public disclosures.",
        "The effective date and production-behavior comparison have not been operator-approved.",
        "Mailbox monitoring has not been confirmed by the operator.",
        "Real inbound delivery is not verified; scanviora.example currently advertises no MX records."
      ])
    }),
    APPLICATION_CORE_RELEASE: Object.freeze({
      approved: false,
      blockers: Object.freeze([
        "The operator has not approved the application-core production release.",
        "The final core service and privacy disclosures require operator review."
      ])
    }),
    GOOGLE_DRIVE_RESTRICTED_ACCESS_RELEASE: Object.freeze({
      approved: false,
      blockers: Object.freeze([
        "Google restricted-scope verification is not verified.",
        "The applicable CASA security assessment is not verified.",
        "Google Limited Use evidence is not verified."
      ])
    }),
    GEMINI_DOCUMENT_PROCESSING_RELEASE: Object.freeze({
      approved: false,
      blockers: Object.freeze([
        "The actual Google Gemini service tier is not verified.",
        "Applicable Gemini data-processing terms are not verified.",
        "Gemini document processing has not been approved."
      ])
    })
  }),
  compliance: Object.freeze({
    googleLimitedUseVerified: false,
    googleRestrictedScopeVerification: "unverified",
    casaAssessment: "unverified",
    geminiServiceTier: "unverified",
    geminiDataProcessingTermsVerified: false,
    geminiDocumentProcessingApproved: false,
    geminiDriveProcessingApproved: false,
    legalReviewApproved: false
  })
});
