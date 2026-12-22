/** Workspace-scoped person resolution shared by review and batch import.
 * The policy is intentionally deterministic and never guesses a person from a
 * name that matches more than one card. A visa may attach to a unique existing
 * owner by name because the visa sticker identifies its holder explicitly.
 */

export type MatcherDocument = {
  documentType: string;
  documentNumber: string;
  issuingCountry?: string | null;
};

export type MatcherPerson = {
  id: string;
  firstName: string;
  lastName: string;
  birthDate?: unknown;
  documents?: MatcherDocument[];
};

export type MatcherInput = {
  documentType: string;
  firstName: string;
  lastName: string;
  birthDate?: unknown;
  documentNumber: string;
  issuingCountry?: string | null;
};

export type PersonCandidate = {
  personId: string;
  firstName: string;
  lastName: string;
  birthDate: string;
};

export type PersonMatchEvidence =
  | 'same-document'
  | 'document-reference'
  | 'name-and-birth-date'
  | 'unique-visa-name';

export type PersonMatchResult =
  | { kind: 'match'; evidence: PersonMatchEvidence; personId: string; candidates: PersonCandidate[]; reason: 'matched' }
  | { kind: 'ambiguous'; candidates: PersonCandidate[]; reason: 'multiple-matching-people' }
  | { kind: 'conflict'; personId?: string; candidates: PersonCandidate[]; reason: 'identity-conflict' }
  | { kind: 'none'; candidates: []; reason: 'no-match' };

const IDENTITY_TYPES = new Set(['passport', 'visa', 'national_id', 'residence_permit']);
const VISA = 'visa';

export function normalizeIdentityText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function normalizedIdentityType(value: unknown): string {
  return normalizeIdentityText(value).toLowerCase();
}

export function identityDate(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const text = String(value);
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

function validName(value: unknown): boolean {
  const normalized = normalizeIdentityText(value);
  return normalized.length >= 2;
}

function sameName(left: MatcherPerson, right: MatcherInput): boolean {
  return validName(left.firstName) && validName(left.lastName) &&
    normalizeIdentityText(left.firstName) === normalizeIdentityText(right.firstName) &&
    normalizeIdentityText(left.lastName) === normalizeIdentityText(right.lastName);
}

function candidate(person: MatcherPerson): PersonCandidate {
  return {
    personId: person.id,
    firstName: person.firstName,
    lastName: person.lastName,
    birthDate: identityDate(person.birthDate),
  };
}

function documentOwners(people: MatcherPerson[], predicate: (document: MatcherDocument) => boolean): MatcherPerson[] {
  return people.filter(person => (person.documents ?? []).some(predicate));
}

function resultMatch(evidence: PersonMatchEvidence, person: MatcherPerson): PersonMatchResult {
  return { kind: 'match', evidence, personId: person.id, candidates: [candidate(person)], reason: 'matched' };
}

function resultAmbiguous(people: MatcherPerson[]): PersonMatchResult {
  return { kind: 'ambiguous', candidates: people.map(candidate), reason: 'multiple-matching-people' };
}

function resultConflict(people: MatcherPerson[]): PersonMatchResult {
  return {
    kind: 'conflict',
    ...(people.length === 1 ? { personId: people[0].id } : {}),
    candidates: people.map(candidate),
    reason: 'identity-conflict',
  };
}

function noMatch(): PersonMatchResult {
  return { kind: 'none', candidates: [], reason: 'no-match' };
}

function conflictingKnownDate(person: MatcherPerson, incoming: MatcherInput): boolean {
  const left = identityDate(person.birthDate);
  const right = identityDate(incoming.birthDate);
  return Boolean(left && right && left !== right);
}

/**
 * Resolve the owner of an incoming identity document.
 *
 * Precedence:
 * 1. exact same document (type + number + issuing country);
 * 2. for visas, the same number on another identity document owned by exactly
 *    one person with the same name (many stickers also print the passport no.);
 * 3. exact name + birth date;
 * 4. for a visa only, an exact unique name when DOB is missing on the visa.
 *
 * The caller must pass only active people from the authenticated workspace.
 */
export function matchPerson(input: MatcherInput, people: MatcherPerson[]): PersonMatchResult {
  const type = normalizedIdentityType(input.documentType);
  const number = normalizeIdentityText(input.documentNumber);
  const country = normalizeIdentityText(input.issuingCountry);
  const named = people.filter(person => sameName(person, input));

  if (IDENTITY_TYPES.has(type) && number) {
    const sameTypeNumber = documentOwners(people, document =>
      normalizedIdentityType(document.documentType) === type &&
      normalizeIdentityText(document.documentNumber) === number);
    const exactDocument = sameTypeNumber.filter(person =>
      (person.documents ?? []).some(document =>
        normalizedIdentityType(document.documentType) === type &&
        normalizeIdentityText(document.documentNumber) === number &&
        normalizeIdentityText(document.issuingCountry) === country));

    if (exactDocument.length > 1 || (sameTypeNumber.length > 0 && exactDocument.length === 0)) {
      return resultAmbiguous(sameTypeNumber);
    }
    if (exactDocument.length === 1) {
      const owner = exactDocument[0];
      if (!sameName(owner, input) || conflictingKnownDate(owner, input)) return resultConflict([owner]);
      return resultMatch('same-document', owner);
    }

    if (type === VISA) {
      const referenced = documentOwners(people, document =>
        normalizedIdentityType(document.documentType) !== type &&
        IDENTITY_TYPES.has(normalizedIdentityType(document.documentType)) &&
        normalizeIdentityText(document.documentNumber) === number);
      if (referenced.length > 1) return resultAmbiguous(referenced);
      if (referenced.length === 1) {
        const owner = referenced[0];
        if (sameName(owner, input)) {
          if (conflictingKnownDate(owner, input)) return resultConflict([owner]);
          return resultMatch('document-reference', owner);
        }
      }
    }
  }

  if (!named.length) return noMatch();
  const incomingDate = identityDate(input.birthDate);
  if (incomingDate) {
    const exactDate = named.filter(person => identityDate(person.birthDate) === incomingDate);
    if (exactDate.length === 1) return resultMatch('name-and-birth-date', exactDate[0]);
    if (exactDate.length > 1) return resultAmbiguous(exactDate);
    if (type === VISA) {
      if (named.length === 1 && !identityDate(named[0].birthDate)) {
        return resultMatch('unique-visa-name', named[0]);
      }
      return named.length === 1 ? resultConflict(named) : resultAmbiguous(named);
    }
    return noMatch();
  }

  if (type === VISA) {
    if (named.length === 1) return resultMatch('unique-visa-name', named[0]);
    return resultAmbiguous(named);
  }
  return noMatch();
}
