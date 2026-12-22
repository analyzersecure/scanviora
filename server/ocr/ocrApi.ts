import type {
  DocumentType,
  IdentityDocumentData,
} from "../../src/types/document";

export interface OCRApiResult {
  text: string;
  confidence: number;

  extracted:
    IdentityDocumentData | null;

  fileName: string;
  fileType: string;
  extractionWarnings?: string[];
  mrzFormat?: "MRV-A" | "MRV-B" | null;
  provider?: string;
  localRecognition?: unknown;
  detectedDocumentType?: DocumentType | null;
}

const API_URL =
  import.meta.env.VITE_API_URL ?? "";

export async function recognizeDocument(
  file: File,
  documentType: DocumentType,
  options: { driveImportToken?: string } = {},
): Promise<OCRApiResult> {
  const formData =
    new FormData();

  formData.append(
    "document",
    file
  );

  // Workspace OCR is deliberately separate from locked legacy /api/ocr.
  // Cookies identify the principal; workspaceId is never supplied by the browser.
  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/workspace/ocr/recognize`, {
      method: "POST",
      credentials: "include",
      body: formData,
      cache: "no-store",
      ...(options.driveImportToken
        ? { headers: { "X-Scanviora-Drive-Import-Token": options.driveImportToken } }
        : {}),
    });
  } catch {
    throw new Error("Cannot reach the OCR server. Check backend and CORS settings.");
  }
  const data: any = await response.json().catch(() => null);
  if (!response.ok) {
    const code = typeof data?.code === "string" ? data.code : `HTTP_${response.status}`;
    if (response.status === 401) throw new Error("Sign in again before recognizing a document (401).");
    if (response.status === 403) throw new Error("OCR access denied for this workspace (403).");
    if (response.status === 429) throw new Error("Gemini is busy or quota limited (429). Try again later.");
    if (code === "GEMINI_DOCUMENT_PROCESSING_DISABLED" || code === "GEMINI_API_KEY_MISSING") {
      const message = typeof data?.message === "string"
        ? data.message
        : "Document processing is unavailable because required Gemini configuration is missing.";
      const required = Array.isArray(data?.requiredConfiguration)
        ? data.requiredConfiguration.filter((value: unknown): value is string => typeof value === "string")
        : [];
      throw new Error(`${message}${required.length ? ` Required configuration: ${required.join(", ")}.` : ""}`);
    }
    throw new Error(`OCR request failed: ${code}`);
  }
  return ocrResultFromWorkspacePayload(data, file, documentType);
}

/** Shared mapper for the browser scanner and an Android QR session. */
export function ocrResultFromWorkspacePayload(
  data: any,
  file: { name: string; type: string },
  selectedDocumentType: DocumentType
): OCRApiResult {
  if (!data || !data.result || typeof data.result !== "object" || !data.result.fields) {
    throw new Error("Unexpected Gemini OCR response shape; no document data was accepted.");
  }
  const recognition = data.result;
  const fields: Record<string, unknown> = recognition.fields;
  const safe = (key: string): string => typeof fields[key] === "string" ? (fields[key] as string) : "";
  const supported: DocumentType[] = ["passport", "visa", "national_id", "residence_permit"];
  const detectedDocumentType: DocumentType | null = supported.includes(recognition.documentType)
    ? recognition.documentType as DocumentType : null;
  // Preserve selected type for Review if model returns unknown or an unsupported kind.
  const reviewType = detectedDocumentType ?? selectedDocumentType;
  const extracted: IdentityDocumentData = {
    documentType: reviewType,
    firstName: safe("firstName"), lastName: safe("lastName"),
    birthDate: safe("birthDate"), sex: safe("sex"),
    nationality: safe("nationality"), documentNumber: safe("documentNumber"),
    issueDate: safe("issueDate"), validUntil: safe("validUntil"),
    issuingCountry: safe("issuingCountry"),
    mrz: typeof recognition.mrz === "string" ? recognition.mrz : "",
  };
  const warnings: string[] = Array.isArray(recognition.warnings)
    ? recognition.warnings.filter((v: unknown): v is string => typeof v === "string")
    : [];
  if (recognition.status === "needs_review") warnings.push("AI fields require manual review.");
  if (!detectedDocumentType) warnings.push("Document type was not confidently recognized; verify selected type.");
  return {
    text: "", confidence: 0, // No fake confidence or raw full-text is fabricated.
    extracted, fileName: file.name, fileType: file.type,
    extractionWarnings: warnings, mrzFormat: null,
    provider: typeof data.provider === "string"
      ? data.provider
      : typeof data.model === "string" ? data.model : "gemini",
    localRecognition: recognition,
    detectedDocumentType,
  };
}
