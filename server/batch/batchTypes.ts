import { Temporal } from 'temporal-polyfill';

export const BATCH_STATUSES = [
  'queued',
  'processing',
  'review',
  'completed',
  'failed',
  'cancelled',
] as const;
export type BatchItemStatus = typeof BATCH_STATUSES[number];

export const DOCUMENT_TYPES = [
  'passport',
  'visa',
  'national_id',
  'residence_permit',
  'registration',
  'insurance',
  'contract_document',
  'bank_document',
  'other',
] as const;
export type DocumentType = typeof DOCUMENT_TYPES[number];

export type Fields = {
  firstName: string;
  lastName: string;
  birthDate: string;
  sex: string;
  nationality: string;
  documentNumber: string;
  issueDate: string;
  validUntil: string;
  issuingCountry: string;
  placeOfBirth: string;
  issuingAuthority: string;
  insuranceNumber: string;
  address: string;
  mrz: string;
};

export type SpecialtyData = Record<string, string>;

export type MatchCandidate = {
  personId: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  score: number;
  suggested: boolean;
  evidence: string[];
  reason: string;
};

export type MatchSuggestion =
  | { kind: 'none'; reason: string; candidates: [] }
  | { kind: 'candidate'; reason: string; candidates: MatchCandidate[] }
  | { kind: 'ambiguous'; reason: string; candidates: MatchCandidate[] };

export type ItemRecognition = {
  documentType: DocumentType;
  fields: Fields;
  specialtyData: SpecialtyData;
  warnings: string[];
  quality: {
    status: 'review_required';
    missingFields: string[];
    checks: string[];
    confidence: null;
  };
  provider: 'gemini';
  model: string;
  evidence: Array<{ field: string; printedLabel: string; printedValue: string }>;
  holderRole: string | null;
  mrzRead: string | null;
  sourceFields: Fields;
  pages: number | null;
};

export type ReviewData = {
  documentType: DocumentType;
  fields: Fields;
  specialtyData: SpecialtyData;
  rejectedPersonIds: string[];
  notes: string;
};

export type BatchGroup = {
  id: string;
  kind: 'existing' | 'new';
  personId: string | null;
  firstName: string;
  lastName: string;
  birthDate: string;
  confirmed: boolean;
};

export type BatchItem = {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  sha256: string;
  status: BatchItemStatus;
  progress: number;
  attempts: number;
  maxAttempts: number;
  documentType: DocumentType;
  recognition: ItemRecognition | null;
  review: ReviewData | null;
  match: MatchSuggestion;
  fields: Fields;
  specialtyData: SpecialtyData;
  warnings: string[];
  error?: { code: string; message: string };
  selectedPersonId: string | null;
  groupId: string | null;
  duplicateOfItemId: string | null;
  personId?: string;
  personDocumentId?: string | null;
  scanId?: string;
  createdAt: string;
  updatedAt: string;
};

export type BatchView = {
  id: string;
  status: BatchItemStatus;
  createdAt: string;
  updatedAt: string;
  totalFiles: number;
  progress: number;
  items: BatchItem[];
  groups: BatchGroup[];
};

export class BatchDomainError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'BatchDomainError';
  }
}

export function blankFields(): Fields {
  return {
    firstName: '',
    lastName: '',
    birthDate: '',
    sex: '',
    nationality: '',
    documentNumber: '',
    issueDate: '',
    validUntil: '',
    issuingCountry: '',
    placeOfBirth: '',
    issuingAuthority: '',
    insuranceNumber: '',
    address: '',
    mrz: '',
  };
}

export function cleanText(value: unknown, limit = 180): string {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, limit);
}

export function isDocumentType(value: unknown): value is DocumentType {
  return typeof value === 'string' && (DOCUMENT_TYPES as readonly string[]).includes(value);
}

export function normalizeDocumentType(raw: unknown): DocumentType {
  const value = String(raw ?? '').toLowerCase().replace(/[\s-]+/g, '_');
  if (value.includes('passport')) return 'passport';
  if (value.includes('visa')) return 'visa';
  if (value.includes('residence') || value.includes('permit')) return 'residence_permit';
  if (value.includes('registration') || value.includes('accommodation')) return 'registration';
  if (value.includes('insurance')) return 'insurance';
  if (value.includes('contract')) return 'contract_document';
  if (value.includes('bank')) return 'bank_document';
  if (value.includes('national') || value.includes('identity') || value.includes('id_card')) {
    return 'national_id';
  }
  return 'other';
}

export function validIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  try {
    return String(Temporal.PlainDate.from(value)) === value;
  } catch {
    return false;
  }
}

export function fieldsFromUnknown(input: unknown, strict = false): Fields {
  const source = input && typeof input === 'object' && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
  const result = blankFields();
  for (const key of Object.keys(result) as Array<keyof Fields>) {
    result[key] = cleanText(source[key], key === 'mrz' ? 1_000 : 240);
  }
  for (const key of ['birthDate', 'issueDate', 'validUntil'] as const) {
    if (result[key] && !validIsoDate(result[key])) {
      if (strict) throw new BatchDomainError(400, 'INVALID_DATE', `Invalid date: ${key}`);
      result[key] = '';
    }
  }
  return result;
}

const SPECIALTY_KEYS = new Set([
  'insuranceKind',
  'insurer',
  'insuredNumber',
  'cardNumber',
  'policyNumber',
  'insurerCode',
  'validFrom',
  'visaType',
  'numberOfEntries',
  'durationOfStayDays',
  'placeOfIssue',
  'permitType',
  'personalNumber',
  'remarks',
]);

export function specialtyFromUnknown(input: unknown): SpecialtyData {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: SpecialtyData = {};
  for (const [key, value] of Object.entries(input)) {
    if (SPECIALTY_KEYS.has(key) && typeof value === 'string' && value.trim()) {
      result[key] = cleanText(value, 180);
    }
  }
  return result;
}

export function itemProgress(status: BatchItemStatus): number {
  if (status === 'queued') return 0;
  if (status === 'processing') return 45;
  if (status === 'cancelled') return 0;
  return 100;
}

export function batchProgress(items: Array<{ status: BatchItemStatus }>): number {
  if (!items.length) return 0;
  const total = items.reduce((sum, item) => sum + itemProgress(item.status), 0);
  return Math.round(total / items.length);
}

export function deriveBatchStatus(
  current: BatchItemStatus,
  items: Array<{ status: BatchItemStatus }>,
): BatchItemStatus {
  if (current === 'cancelled') return 'cancelled';
  if (current === 'completed') return 'completed';
  if (!items.length) return current === 'failed' ? 'failed' : 'queued';
  if (items.some(item => item.status === 'processing' || item.status === 'queued')) {
    return 'processing';
  }
  if (items.some(item => item.status === 'review')) return 'review';
  if (items.every(item => item.status === 'completed')) return 'completed';
  if (items.some(item => item.status === 'failed')) return 'failed';
  if (items.every(item => item.status === 'cancelled')) return 'cancelled';
  return 'review';
}

export function safePathSegment(value: string): string {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(value)) {
    throw new BatchDomainError(500, 'UNSAFE_STORAGE_ID', 'Unsafe storage identifier');
  }
  return value;
}

export function publicErrorMessage(error: unknown): string {
  if (error instanceof BatchDomainError) return error.message;
  if (error instanceof Error) {
    if (/GEMINI_API_KEY_MISSING/.test(error.message)) return 'Gemini OCR is not configured';
    if (/GEMINI_DOCUMENT_PROCESSING_DISABLED/.test(error.message)) {
      return 'Gemini document processing is unavailable until its production approval and configuration are complete';
    }
    if (/GEMINI_BUDGET/.test(error.message)) return 'Gemini daily request budget reached';
    if (/GEMINI_AUTH/.test(error.message)) return 'Gemini credentials were rejected';
    if (/GEMINI_RATE_LIMIT/.test(error.message)) return 'Gemini rate limit reached; retry later';
    if (/GEMINI_(NETWORK|TIMEOUT|UPSTREAM)/.test(error.message)) {
      return 'Gemini is temporarily unavailable';
    }
  }
  return 'Document processing failed';
}
