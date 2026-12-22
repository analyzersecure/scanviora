export type DocumentType =
  | "passport"
  | "national_id"
  | "residence_permit"
  | "visa";

export interface IdentityDocumentData {
  documentType: DocumentType;

  firstName: string;
  lastName: string;

  birthDate: string;
  sex: string;

  nationality: string;

  documentNumber: string;

  issueDate: string;
  validUntil: string;

  issuingCountry: string;

  personalNumber?: string;

  mrz?: string;

  permitType?: string;
}

export interface DocumentTypeOption {
  type: DocumentType;
  name: string;
  shortName: string;
  description: string;
}

export const DOCUMENT_TYPES: DocumentTypeOption[] = [
  {
    type: "visa",
    name: "Visa",
    shortName: "VISA",
    description: "Visa sticker (MRV-A / MRV-B) with OCR and manual review.",
  },
  {
    type: "passport",
    name: "Passport",
    shortName: "PASSPORT",
    description:
      "International passport or travel document.",
  },
  {
    type: "national_id",
    name: "National ID",
    shortName: "ID CARD",
    description:
      "National identity card or občanský průkaz.",
  },
  {
    type: "residence_permit",
    name: "Residence permit",
    shortName: "PERMIT",
    description:
      "Residence card or residence permit.",
  },
];

export function getDocumentTypeName(
  type: DocumentType
) {
  return (
    DOCUMENT_TYPES.find(
      (item) => item.type === type
    )?.name ?? "Document"
  );
}

/**
 * @deprecated Compatibility-only helper. Returns EMPTY fields, never a fake person.
 * Production Review uses real OCR results or manual entry.
 */
export function createMockExtractedData(type: DocumentType): IdentityDocumentData {
  return {
    documentType: type,
    firstName: "",
    lastName: "",
    birthDate: "",
    sex: "",
    nationality: "",
    documentNumber: "",
    issueDate: "",
    validUntil: "",
    issuingCountry: "",
    mrz: "",
    ...(type === "residence_permit" ? { permitType: "" } : {}),
    ...(type === "national_id" ? { personalNumber: "" } : {}),
  };
}
