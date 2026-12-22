/** One file -> Azure layout -> document-specific parser -> optional Azure ID model. */
import {azureAnalyze, normalizeAzureResult, parseAzureIdentity} from './azureReader.mjs';
import {analyzeOcrText} from '../engine/documentRecognitionCore.mjs';

export function looksLikeIdentity(text) {
  const t = String(text ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
  return /\bPASSPORT\b|\bCESTOVNI\s+PAS\b|\bP<\s*[A-Z<]{3}|\bOB(CANSKY|ČANSKÝ)\s+PRUKAZ\b|RESIDENCE\s+PERMIT|POVOLENI\s+K\s+POBYTU|ZAMESTNANECKA\s+KARTA|IDENTITY\s+CARD/.test(t);
}

export async function recognizeWithAzure(bytes, credentials, options = {}) {
  const analyze = options.analyzeFn ?? azureAnalyze;
  const common = {endpoint:credentials.endpoint,apiKey:credentials.apiKey,bytes};
  const layout = await analyze({...common, model:'prebuilt-layout',useKeyValues:true});
  const ocr = normalizeAzureResult(layout);
  const parsed = analyzeOcrText(ocr.text);
  let identity = null;
  let warning = null;
  if (options.withId !== false && looksLikeIdentity(ocr.originalText) && parsed.ownerCandidates.length === 0) {
    try {
      const idResult = await analyze({...common,model:'prebuilt-idDocument'});
      identity = parseAzureIdentity(idResult);
    } catch (e) {
      warning = `ID_MODEL_UNAVAILABLE: ${e instanceof Error ? e.message : 'Unknown error'}`;
    }
  }
  let classification = parsed.classification;
  let owners = parsed.ownerCandidates;
  if (identity?.ownerCandidates?.length === 1) {
    owners = identity.ownerCandidates;
    classification = {type:identity.documentType,subtype:'azure_id_document',confidence:'high'};
  } else if (classification.type === 'unknown' && looksLikeIdentity(ocr.originalText)) {
    classification = {type:'identity_document',subtype:'identity_unverified',confidence:'low'};
  }
  return {ocr,classification, ownerCandidates:owners, fields:parsed.fields,
    documentNumber:identity?.documentNumber ?? null, flags:parsed.flags,
    warning, idModelUsed:Boolean(identity), needsReview: owners.length !== 1};
}
