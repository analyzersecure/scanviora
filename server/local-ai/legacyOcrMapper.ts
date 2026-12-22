/** Pure, offline-testable Gemini-to-legacy DTO mapping. Never writes database. */
export const GEMINI_OCR_PROVIDER = 'gemini';
export const DOCUMENT_REVIEW_TYPES = ['passport','visa','national_id','residence_permit'] as const;
export type ReviewType = typeof DOCUMENT_REVIEW_TYPES[number];
export type LocalResult = {
  result: {
    documentType: string;
    fields: object;
    mrz: string | null;
    evidence: Array<{field:string;printedLabel:string;printedValue:string}>;
    holderRole: string | null;
    warnings: string[];
    mrzIdentity: unknown;
  };
  model: string;
  mrzRead?: string;
  metrics: object;
};
const asString = (v: unknown) => typeof v === 'string' ? v.trim() : '';
const supported = (v:string): v is ReviewType => (DOCUMENT_REVIEW_TYPES as readonly string[]).includes(v);
export function toLegacyOcrResult(vision: LocalResult, requested: string) {
  const result = vision.result;
  const detectedType = asString(result.documentType);
  const warnings = [...result.warnings];
  if(!supported(detectedType)) warnings.push('UNSUPPORTED_REVIEW_TYPE:'+detectedType);
  if(supported(detectedType) && supported(requested) && detectedType!==requested)
    warnings.push(`DOCUMENT_TYPE_CHANGED:${requested}->${detectedType}`);
  const f=result.fields as Record<string,string|null>;
  const extracted = supported(detectedType) ? {
    documentType:detectedType,
    firstName:asString(f.firstName),lastName:asString(f.lastName),
    birthDate:asString(f.birthDate),sex:asString(f.sex),
    nationality:asString(f.nationality),documentNumber:asString(f.documentNumber),
    issueDate:asString(f.issueDate),validUntil:asString(f.validUntil),
    issuingCountry:asString(f.issuingCountry),mrz:asString(result.mrz),
    // DOCSCAN_RESIDENCE_V077 permit form: existing Review has permitType field.
    ...(detectedType==='residence_permit' ? {permitType:asString((result as unknown as {specialtyData?:Record<string,string>}).specialtyData?.permitType)} : {}),
  }:null;
  const fullJson = {
    version:'scanviora-gemini-ocr-v2', provider:GEMINI_OCR_PROVIDER, model:vision.model,
    normalization:result, metrics:vision.metrics, mrzRead:vision.mrzRead??null,
    approval:'human_review_required',
  };
  // 0 is a DTO placeholder, NEVER a model probability or calibrated confidence.
  return {detectedType,extracted,warnings,
    legacyOcr:{text:JSON.stringify(fullJson),confidence:0,provider:GEMINI_OCR_PROVIDER},fullJson};
}
/** Auto-link non-identity docs only for an unambiguous label-backed insured.
 * Contracts with multiple roles must never be attached by the first name seen.
 */
export function hasOwnerEvidence(result: LocalResult['result']): boolean {
  if(!['insurance','registration'].includes(result.documentType))return false;
  const role=asString(result.holderRole).toLowerCase();
  if(result.documentType==='insurance' && !/insured|pojištěn|pojišten|страхув|застрах/u.test(role))return false;
  if(result.documentType==='registration' && !/accommodat|ubytovan|cizinec|прожива/u.test(role))return false;
  if(result.warnings.some(w=>/CONFLICT|MISMATCH|AMBIGUOUS|NOT_VERIFIED|OWNER_NAME_INCOMPLETE/i.test(w)))return false;
  const f=result.fields as Record<string,string|null>;
  if(!/^\d{4}-\d\d-\d\d$/.test(asString(f.birthDate)) || !asString(f.firstName) || !asString(f.lastName))return false;
  // The model's structured claims alone are insufficient. Verify that it has
  // explicitly provided evidence for labeled firstName/lastName/birthDate.
  const hasLabel=(field:string)=>result.evidence.some(e=>e.field===field &&
    asString(e.printedLabel).length>=3 && asString(e.printedValue).length>=2 &&
    !/^name(s)?$/i.test(e.printedLabel.trim()));
  return ['firstName','lastName','birthDate'].every(hasLabel);
}
