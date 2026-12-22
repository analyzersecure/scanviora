import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { ReactNode } from "react";

import type {
  DocumentType,
  IdentityDocumentData,
} from "../types/document";

import type {
  OCRApiResult,
} from "../../server/ocr/ocrApi";

const API_URL = import.meta.env.VITE_API_URL ?? "";

export type PersonDetails =
  IdentityDocumentData;

export interface PersonMatchCandidate {
  personId: string;
  firstName?: string;
  lastName?: string;
  birthDate?: string;
}

export class ScanFlowApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly personId?: string;
  readonly candidates: PersonMatchCandidate[];

  constructor(
    code: string,
    status: number,
    message?: string,
    personId?: string,
    candidates: PersonMatchCandidate[] = [],
  ) {
    super(message ?? code);
    this.name = "ScanFlowApiError";
    this.code = code;
    this.status = status;
    this.personId = personId;
    this.candidates = candidates;
  }
}

export interface ScanHistoryRecord
  extends IdentityDocumentData {
  personId: string;
  scanId: string;
  documentId?: string;
  matchedExistingPerson?: boolean;
  personCreated?: boolean;
  matchEvidence?: string | null;

  fileName: string;
  fileType: string;

  createdAt: string;
}

interface ScanFlowContextValue {
  ocrResult: OCRApiResult | null;

  setOCRResult: (
    result: OCRApiResult | null
  ) => void;  
  file: File | null;
  previewUrl: string;

  documentType: DocumentType | null;

  history: ScanHistoryRecord[];
  lastRecord: ScanHistoryRecord | null;

  setDocumentType: (
    type: DocumentType
  ) => void;

  setDocument: (
    file: File
  ) => void;

  clearDocument: () => void;

  confirmPerson: (
  details: PersonDetails,
  options?: { personId?: string },
) => Promise<ScanHistoryRecord>;

}

const ScanFlowContext =
  createContext<
    ScanFlowContextValue | undefined
  >(undefined);

export function ScanFlowProvider({
  children,
}: {
  children: ReactNode;
}) {
  const requestIdRef = useRef<string>(crypto.randomUUID());
  // One immutable payload = one idempotency key. Changes receive a new key.
  const requestFingerprintRef = useRef<string | null>(null);
  const saveInFlightRef = useRef(false);
  const savedDocumentRef = useRef<{
    fingerprint: string;
    record: ScanHistoryRecord;
  } | null>(null);
  const [
    file,
    setFile,
  ] =
    useState<File | null>(null);
 const [
    ocrResult,
    setOCRResult,
] =
  useState<OCRApiResult | null>(
    null
  );
  const [
    documentType,
    setDocumentType,
  ] =
    useState<DocumentType | null>(
      null
    );

  const [
    previewUrl,
    setPreviewUrl,
  ] =
    useState("");

  const [
    history,
    setHistory,
  ] =
    useState<ScanHistoryRecord[]>([]);

  const [
    lastRecord,
    setLastRecord,
  ] =
    useState<
      ScanHistoryRecord | null
    >(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl("");
      return;
    }

    const url =
      URL.createObjectURL(
        file
      );

    setPreviewUrl(url);

    return () => {
      URL.revokeObjectURL(
        url
      );
    };
  }, [file]);

  const refreshHistory = useCallback(async () => {
  try {
    const response = await fetch(`${API_URL}/api/workspace/history`, {
      credentials: 'include',
      cache: 'no-store',
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.code ?? data?.error ?? `HTTP ${response.status}`);
    }
    setHistory(Array.isArray(data?.records) ? data.records : []);
  } catch (error) {
    console.error("[HISTORY] Failed to load:", error);
  }
  }, []);

useEffect(() => {
  void refreshHistory();
}, [refreshHistory]);

 const confirmPerson = useCallback(async (
  details: PersonDetails,
  options?: { personId?: string },
): Promise<ScanHistoryRecord> => {
  if (!file) {
    throw new Error("Document file is missing.");
  }

  // Serialize exactly the non-key part sent to the server. The same payload
  // can be retried with the same ID; changing any confirmed field or OCR value
  // rotates the ID before sending the new payload.
  const confirmedPayload = {
    details: { ...details, documentType: documentType ?? details.documentType },
    ocr: {
      text: ocrResult?.text ?? '',
      confidence: ocrResult?.confidence ?? 0,
      provider: ocrResult?.provider ?? 'gemini',
    },
  };
  const selectedPersonId = options?.personId ?? null;
  const fingerprint = JSON.stringify({ ...confirmedPayload, personId: selectedPersonId });

  if (savedDocumentRef.current) {
    if (savedDocumentRef.current.fingerprint === fingerprint) {
      return savedDocumentRef.current.record;
    }
    // A saved scan is not an editable record. Avoid silently creating a
    // second document from the same source file after success.
    throw new Error(
      "Документ уже сохранён. Для нового документа начните новое сканирование."
    );
  }

  if (saveInFlightRef.current) {
    throw new Error("Сохранение уже выполняется. Дождитесь результата.");
  }

  if (requestFingerprintRef.current !== fingerprint) {
    requestIdRef.current = crypto.randomUUID();
    requestFingerprintRef.current = fingerprint;
  }

  const dataForm = new FormData();
  dataForm.append('payload', JSON.stringify({
    requestId: requestIdRef.current,
    ...(selectedPersonId ? { personId: selectedPersonId } : {}),
    ...confirmedPayload,
  }));
  dataForm.append('document', file, file.name);

  saveInFlightRef.current = true;
  try {
    const response = await fetch('/api/workspace/documents/confirm', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      body: dataForm,
    });

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 409 && data?.code === 'PERSON_TRASHED') {
        throw new ScanFlowApiError(
          'PERSON_TRASHED',
          response.status,
          'The client card is in trash. Restore it before saving this document.',
          typeof data.personId === 'string' ? data.personId : undefined,
        );
      }
      if (response.status === 409 && data?.code === 'PERSON_IDENTITY_AMBIGUOUS') {
        throw new ScanFlowApiError(
          'PERSON_IDENTITY_AMBIGUOUS',
          response.status,
          'Several client cards match this document. Choose the correct card.',
          undefined,
          Array.isArray(data?.candidates) ? data.candidates : [],
        );
      }
      if (response.status === 409 && data?.code === 'PERSON_IDENTITY_CONFLICT') {
        throw new ScanFlowApiError(
          'PERSON_IDENTITY_CONFLICT',
          response.status,
          'An existing client card has the same name but conflicting details.',
          typeof data?.personId === 'string' ? data.personId : undefined,
          Array.isArray(data?.candidates) ? data.candidates : [],
        );
      }
      if (response.status === 409 && data?.code === 'DOCUMENT_IDENTITY_CONFLICT') {
        throw new Error('Конфликт личности: документ с этим номером уже принадлежит другой карточке. Проверьте номер и данные, не сохраняйте повторно.');
      }
      if (response.status === 409 && (data?.code === 'BIRTH_DATE_MRZ_CONFLICT' || data?.code === 'EXPIRY_DATE_MRZ_CONFLICT')) {
        throw new ScanFlowApiError(data.code, response.status);
      }
      if (response.status === 409 && data?.code === 'IDEMPOTENCY_KEY_REUSED') {
        throw new Error(
          'IDEMPOTENCY_KEY_REUSED: проверьте историю перед новой попыткой. ' +
          'Сервер обнаружил прежний ключ для других данных.'
        );
      }
      throw new Error(
        data?.details ?? data?.error ?? data?.code ??
        `Failed to save document (HTTP ${response.status}).`
      );
    }

    if (!data.personId || !data.scanId) {
      throw new Error("Database did not return Person ID or Scan ID.");
    }

    const personCard = data?.person && typeof data.person === 'object' ? data.person as Record<string, unknown> : null;
    const record: ScanHistoryRecord = {
      ...details,
      firstName: typeof personCard?.firstName === 'string' ? personCard.firstName : details.firstName,
      lastName: typeof personCard?.lastName === 'string' ? personCard.lastName : details.lastName,
      birthDate: typeof personCard?.birthDate === 'string' ? personCard.birthDate : details.birthDate,
      personId: data.personId,
      scanId: data.scanId,
      documentId: data.documentId,
      matchedExistingPerson: data.matchedExistingPerson === true,
      personCreated: data.personCreated === true,
      matchEvidence: typeof data.matchEvidence === 'string' ? data.matchEvidence : null,
      fileName: file.name,
      fileType: file.type,
      createdAt: data.createdAt ?? new Date().toISOString(),
    };
    // Mark committed before refreshing history: a history fetch failure must
    // never make the user submit a second document.
    savedDocumentRef.current = { fingerprint, record };
    setLastRecord(record);
    try {
      await refreshHistory();
    } catch (error) {
      console.warn('[HISTORY] Refresh after save failed:', error);
    }
    return record;
  } finally {
    saveInFlightRef.current = false;
  }
}, [documentType, file, ocrResult, refreshHistory]);

const value =
  useMemo(
    () => ({
      file,
      previewUrl,

      documentType,

      history,
      lastRecord,

      ocrResult,

      setDocumentType,

      setDocument: (
        newFile: File
      ) => {
        setFile(newFile);
        requestIdRef.current = crypto.randomUUID();
        requestFingerprintRef.current = null;
        savedDocumentRef.current = null;
        setLastRecord(null);
        setOCRResult(null);
      },

      clearDocument: () => {
        setFile(null);
        requestIdRef.current = crypto.randomUUID();
        requestFingerprintRef.current = null;
        savedDocumentRef.current = null;
        setLastRecord(null);
        setOCRResult(null);
      },

      setOCRResult,

      confirmPerson,
    }),
    [
      file,
      previewUrl,
      documentType,
      history,
      lastRecord,
      ocrResult,
      confirmPerson,
    ]
  );

  return (
    <ScanFlowContext.Provider
      value={value}
    >
      {children}
    </ScanFlowContext.Provider>
  );
}

export function useScanFlow() {
  const context =
    useContext(
      ScanFlowContext
    );

  if (!context) {
    throw new Error(
      "useScanFlow must be used inside ScanFlowProvider"
    );
  }

  return context;
}
