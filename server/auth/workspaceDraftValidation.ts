export const DRAFT_TEMPLATE_CODE = 'DOCSCAN_REMOTE_V1';
export const DRAFT_SIGN_SLOT = '__DOCSCAN_EMPLOYEE_SIGNATURE_SLOT__';
export const DRAFT_EMPLOYER_SLOT = '__DOCSCAN_EMPLOYER_SIGNATURE_SLOT__';
export const MAX_DRAFT_HTML = 500_000;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type WorkspaceDraft = {
  personId: string;
  type: 'DPP' | 'HPP';
  title: string;
  values: Record<string, string | boolean>;
  legalEdits: Record<string, string>;
  addedClauses: Array<{ id: string; page: number; content: string }>;
  snapshotHtml: string;
  createdAt: string;
  updatedAt: string;
  version: number;
};

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function validateDraftSnapshot(html: unknown, type: 'DPP' | 'HPP'): string {
  if (typeof html !== 'string' || html.length < 150 || html.length > MAX_DRAFT_HTML) {
    throw new Error('Document HTML size is invalid');
  }
  const forbidden = /<\s*\/?\s*(script|style|iframe|object|embed|svg|math|link|meta|base|form|input|button|video|audio)\b|\bon[a-z]+\s*=|\b(?:src|href|srcset|action|formaction)\s*=|javascript\s*:|url\s*\(|@import|<!--|<!doctype|<\?/i;
  if (forbidden.test(html)) throw new Error('Unsafe active content in document snapshot');
  if ((html.match(/class="sheet"/g) || []).length !== 4) throw new Error('Exactly 4 A4 sheets are required');
  if (html.split(DRAFT_SIGN_SLOT).length !== 2) throw new Error('Employee signature location is missing or duplicated');
  if (!/Zam\u011bstnanec/.test(html)) throw new Error('Employee signature label is missing');
  if (type === 'HPP' && !/PRACOVN\u00cd SMLOUVA/i.test(html)) throw new Error('HPP snapshot does not match type');
  if (type === 'DPP' && /PRACOVN\u00cd SMLOUVA/i.test(html)) throw new Error('DPP snapshot does not match type');
  return html;
}

export function validateWorkspaceDraft(input: unknown): Omit<WorkspaceDraft, 'createdAt' | 'updatedAt' | 'version'> {
  const body = obj(input);
  const valuesRaw = obj(body.values);
  const legalRaw = obj(body.legalEdits);
  const rawClauses = body.addedClauses;
  const personId = String(body.personId ?? '');
  if (!UUID_RE.test(personId)) throw new Error('Invalid personId');
  if (body.contractType !== 'DPP' && body.contractType !== 'HPP') throw new Error('Invalid contract type');
  const type = body.contractType;
  if (typeof body.snapshotHtml !== 'string' || body.snapshotHtml.length < 100 || body.snapshotHtml.length > MAX_DRAFT_HTML) {
    throw new Error('Invalid snapshot');
  }
  if (Object.keys(valuesRaw).length > 120) throw new Error('Too many values');
  const values: Record<string, string | boolean> = {};
  for (const [key, value] of Object.entries(valuesRaw)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key) || !['string', 'number', 'boolean'].includes(typeof value) || String(value).length > 2000) {
      throw new Error('Invalid field');
    }
    values[key] = typeof value === 'boolean' ? value : String(value);
  }
  if (Object.keys(legalRaw).length > 180) throw new Error('Too many edits');
  const legalEdits: Record<string, string> = {};
  for (const [key, value] of Object.entries(legalRaw)) {
    if (!/^p[1-4]_\d{1,3}$/.test(key) || typeof value !== 'string' || value.length > 10000) {
      throw new Error('Invalid edit');
    }
    legalEdits[key] = value;
  }
  if (!Array.isArray(rawClauses) || rawClauses.length > 40) throw new Error('Invalid clauses');
  const addedClauses = rawClauses.map((item) => {
    const clause = obj(item);
    if (typeof clause.id !== 'string' || !/^add_[\w-]{5,48}$/.test(clause.id) ||
        !Number.isInteger(clause.page) || Number(clause.page) < 1 || Number(clause.page) > 4 ||
        typeof clause.content !== 'string' || clause.content.length > 2000) {
      throw new Error('Invalid clause');
    }
    return { id: clause.id, page: Number(clause.page), content: clause.content };
  });
  const snapshotHtml = validateDraftSnapshot(body.snapshotHtml, type);
  const title = String(body.title || `${type} contract`).trim().slice(0, 150);
  return { personId, type, title: title || `${type} contract`, values, legalEdits, addedClauses, snapshotHtml };
}