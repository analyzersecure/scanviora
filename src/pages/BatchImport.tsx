import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FileText,
  Files,
  LoaderCircle,
  RefreshCcw,
  ScanLine,
  ShieldAlert,
  UploadCloud,
  UserRound,
  X,
} from 'lucide-react';
import { useLanguage } from '../i18n/language';
import {
  chooseBatchToRestore,
  readActiveBatchId,
  rememberActiveBatchId,
} from './batchImportPersistence';
import './BatchImport.css';

const API = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

type DocType =
  | 'passport'
  | 'visa'
  | 'national_id'
  | 'residence_permit'
  | 'registration'
  | 'insurance'
  | 'contract_document'
  | 'bank_document'
  | 'other';
type Status = 'queued' | 'processing' | 'review' | 'completed' | 'failed' | 'cancelled';
type Fields = {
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
type Candidate = {
  personId: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  score: number;
  suggested: boolean;
  evidence: string[];
  reason: string;
};
type Match = {
  kind: 'none' | 'candidate' | 'ambiguous';
  reason: string;
  candidates: Candidate[];
};
type Item = {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  status: Status;
  progress: number;
  attempts: number;
  documentType: DocType;
  fields: Fields;
  specialtyData: Record<string, string>;
  warnings: string[];
  error?: { code: string; message: string };
  selectedPersonId: string | null;
  groupId: string | null;
  match: Match;
  recognition?: {
    quality?: { missingFields?: string[]; checks?: string[] };
    model?: string;
    pages?: number | null;
  } | null;
  personId?: string;
  scanId?: string;
  createdAt: string;
  updatedAt: string;
};
type Group = {
  id: string;
  kind: 'existing' | 'new';
  personId: string | null;
  firstName: string;
  lastName: string;
  birthDate: string;
  confirmed: boolean;
};
type Batch = {
  id: string;
  status: Status;
  progress: number;
  totalFiles: number;
  items: Item[];
  groups: Group[];
  createdAt: string;
  updatedAt: string;
};
type Person = { id: string; firstName: string; lastName: string; birthDate: string };
type BatchListEntry = { id: string; status: Status; progress: number; items: number };

const OPTIONS: Array<{ value: DocType; label: string }> = [
  { value: 'passport', label: 'Passport' },
  { value: 'visa', label: 'Visa' },
  { value: 'national_id', label: 'Identity card' },
  { value: 'residence_permit', label: 'Residence permit' },
  { value: 'registration', label: 'Registration / address' },
  { value: 'insurance', label: 'Insurance / policy' },
  { value: 'contract_document', label: 'Contract / annex' },
  { value: 'bank_document', label: 'Bank document' },
  { value: 'other', label: 'Other document' },
];
const LABELS: Record<Status, string> = {
  queued: 'Queued',
  processing: 'Recognizing',
  review: 'Review',
  completed: 'Saved',
  failed: 'Error',
  cancelled: 'Cancelled',
};
const FIELDS: Array<{ key: keyof Fields; label: string; type?: string; full?: boolean }> = [
  { key: 'firstName', label: 'First name' },
  { key: 'lastName', label: 'Last name' },
  { key: 'birthDate', label: 'Date of birth', type: 'date' },
  { key: 'documentNumber', label: 'Document number' },
  { key: 'issuingCountry', label: 'Issuing country' },
  { key: 'issueDate', label: 'Issue date', type: 'date' },
  { key: 'validUntil', label: 'Valid until', type: 'date' },
  { key: 'nationality', label: 'Nationality' },
  { key: 'sex', label: 'Sex' },
  { key: 'placeOfBirth', label: 'Place of birth' },
  { key: 'issuingAuthority', label: 'Issuing authority' },
  { key: 'address', label: 'Address' },
  { key: 'mrz', label: 'MRZ', full: true },
];
const SPECIALTY: Partial<Record<DocType, Array<{ key: string; label: string }>>> = {
  insurance: [
    { key: 'insuranceKind', label: 'Insurance type' },
    { key: 'insurer', label: 'Insurance company' },
    { key: 'insuredNumber', label: 'Insured person number' },
    { key: 'cardNumber', label: 'Card number' },
    { key: 'policyNumber', label: 'Policy number' },
    { key: 'insurerCode', label: 'Insurer code' },
    { key: 'validFrom', label: 'Valid from' },
    { key: 'validUntil', label: 'Valid until' },
  ],
  visa: [
    { key: 'visaType', label: 'Visa type' },
    { key: 'numberOfEntries', label: 'Number of entries' },
    { key: 'durationOfStayDays', label: 'Stay duration (days)' },
    { key: 'validFrom', label: 'Valid from' },
    { key: 'validUntil', label: 'Valid until' },
    { key: 'placeOfIssue', label: 'Place of issue' },
  ],
  residence_permit: [
    { key: 'permitType', label: 'Permit type' },
    { key: 'personalNumber', label: 'Personal number' },
    { key: 'cardNumber', label: 'Card number' },
    { key: 'remarks', label: 'Notes' },
  ],
};
const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'pdf']);

class ApiRequestError extends Error {
  readonly code: string;
  readonly batchId: string | null;
  readonly itemId: string | null;
  readonly duplicate: boolean;

  constructor(
    message: string,
    code: string,
    batchId: string | null,
    itemId: string | null,
    duplicate: boolean,
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.batchId = batchId;
    this.itemId = itemId;
    this.duplicate = duplicate;
  }
}

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${url}`, {
    ...options,
    credentials: 'include',
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({
    success: false,
    error: `HTTP ${response.status}`,
  })) as T & {
    success?: boolean;
    error?: string;
    code?: string;
    batchId?: string;
    itemId?: string;
    duplicate?: boolean;
  };
  if (!response.ok || payload.success === false) {
    throw new ApiRequestError(
      payload.error || payload.code || `HTTP ${response.status}`,
      payload.code || `HTTP_${response.status}`,
      payload.batchId ?? null,
      payload.itemId ?? null,
      payload.duplicate === true || payload.code === 'DUPLICATE_BATCH_FILE',
    );
  }
  return payload as T;
}

function fileExtension(file: File): string {
  return file.name.split('.').pop()?.toLowerCase() ?? '';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function emptyFields(): Fields {
  return {
    firstName: '', lastName: '', birthDate: '', sex: '', nationality: '',
    documentNumber: '', issueDate: '', validUntil: '', issuingCountry: '',
    placeOfBirth: '', issuingAuthority: '', insuranceNumber: '', address: '', mrz: '',
  };
}

export default function BatchImport() {
  const { t } = useLanguage();
  const batchCopy = useCallback(
    (key: string, values: Record<string, string | number> = {}) =>
      Object.entries(values).reduce(
        (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
        t(key),
      ),
    [t],
  );
  const uploadRef = useRef<HTMLInputElement>(null);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [batches, setBatches] = useState<BatchListEntry[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [editor, setEditor] = useState<{
    documentType: DocType;
    fields: Fields;
    specialtyData: Record<string, string>;
  } | null>(null);
  const [editorVersion, setEditorVersion] = useState('');
  const [existingPersonId, setExistingPersonId] = useState('');
  const [newPerson, setNewPerson] = useState({ firstName: '', lastName: '', birthDate: '' });
  const [bulkGroup, setBulkGroup] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [commitDialogOpen, setCommitDialogOpen] = useState(false);
  const autoAssignAttempted = useRef(new Set<string>());
  const commitDialogRef = useRef<HTMLDivElement>(null);

  const current = useMemo(
    () => batch?.items.find(item => item.id === selectedId) ?? null,
    [batch, selectedId],
  );
  const currentGroup = batch?.groups.find(group => group.id === current?.groupId) ?? null;
  const reviewable = batch?.items.filter(item => item.status === 'review') ?? [];
  const allAssigned = Boolean(batch?.items.length)
    && batch!.items.every(item => item.status === 'completed' || (item.status === 'review' && item.groupId));
  const saveableCount = batch?.items.filter(item =>
    item.status === 'completed' || (item.status === 'review' && Boolean(item.groupId))).length ?? 0;
  const remainingCount = Math.max(0, (batch?.items.length ?? 0) - saveableCount);
  const needPolling = Boolean(batch?.items.some(item =>
    item.status === 'queued' || item.status === 'processing'));

  const loadBatch = useCallback(async (id: string) => {
    const response = await api<{ batch: Batch }>(`/api/batch-imports/${encodeURIComponent(id)}`);
    setBatch(response.batch);
    try {
      rememberActiveBatchId(window.sessionStorage, response.batch.id);
    } catch {
      // Session storage may be disabled; the batch remains available in Recent imports.
    }
    setSelectedId(previous =>
      previous && response.batch.items.some(item => item.id === previous)
        ? previous
        : response.batch.items[0]?.id ?? null);
    return response.batch;
  }, []);

  const loadBatchList = useCallback(async () => {
    const response = await api<{ batches: BatchListEntry[] }>('/api/batch-imports');
    setBatches(response.batches);
    return response.batches;
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [batchResult, peopleResult] = await Promise.allSettled([
        loadBatchList(),
        api<{ people: Person[] }>('/api/batch-imports/people'),
      ]);
      if (!active) return;
      if (peopleResult.status === 'fulfilled') setPeople(peopleResult.value.people);
      if (batchResult.status !== 'fulfilled') {
      setError(batchResult.reason instanceof Error ? batchResult.reason.message : t('Не удалось загрузить партии'));
        return;
      }
      let rememberedId: string | null = null;
      try {
        rememberedId = readActiveBatchId(window.sessionStorage);
      } catch {
        // Fall back to the newest server-side batch.
      }
      const batchId = chooseBatchToRestore(batchResult.value, rememberedId);
      if (!batchId) return;
      try {
        await loadBatch(batchId);
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : t('Не удалось восстановить партию'));
      }
    })();
    return () => { active = false; };
  }, [loadBatch, loadBatchList, t]);

  useEffect(() => {
    if (!batch?.id || !needPolling) return;
    const timer = window.setInterval(() => {
      void loadBatch(batch.id).catch(() => undefined);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [batch?.id, needPolling, loadBatch]);

  useEffect(() => {
    if (!batch || busy || uploading || batch.status !== 'review') return;
    if (batch.items.some(item => item.status === 'queued' || item.status === 'processing')) return;
    if (batch.items.length > 0 && batch.items.every(item => item.groupId)) return;
    if (autoAssignAttempted.current.has(batch.id)) return;
    autoAssignAttempted.current.add(batch.id);
    let active = true;
    void (async () => {
      try {
        const result = await api<{ assigned: number; unresolved: number; groups: number }>(
          `/api/batch-imports/${encodeURIComponent(batch.id)}/auto-assign`,
          { method: 'POST' },
        );
        if (!active) return;
        await Promise.all([loadBatch(batch.id), loadBatchList()]);
        if (result.assigned > 0) {
          setMessage(batchCopy("Automatically linked documents: {assigned}. Awaiting owner: {unresolved}.", result));
        } else if (result.unresolved > 0) {
          setMessage(batchCopy("Automatic owner matching failed for {count} files. Choose a card manually.", { count: result.unresolved }));
        }
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : t("Could not link documents automatically."));
      }
    })();
    return () => { active = false; };
  }, [batch, batchCopy, busy, loadBatch, loadBatchList, t, uploading]);

  useEffect(() => {
    if (!current) {
      setEditor(null);
      setEditorVersion('');
      return;
    }
    const version = `${current.id}:${current.updatedAt}:${current.status}`;
    if (version === editorVersion) return;
    setEditorVersion(version);
    setEditor({
      documentType: current.documentType,
      fields: { ...emptyFields(), ...current.fields },
      specialtyData: { ...current.specialtyData },
    });
  }, [current, editorVersion]);

  useEffect(() => {
    if (!commitDialogOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) setCommitDialogOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    requestAnimationFrame(() => commitDialogRef.current?.focus());
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus();
    };
  }, [busy, commitDialogOpen]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("Operation was not completed."));
    } finally {
      setBusy(false);
    }
  }

  async function upload(files: FileList | File[]) {
    const chosen = Array.from(files);
    if (!chosen.length) return;
    if (chosen.length > 100) {
      setError(t('За один раз можно выбрать не более 100 файлов'));
      return;
    }
    const invalid = chosen.find(file => {
      const extension = fileExtension(file);
      const max = extension === 'pdf' ? 12 * 1024 * 1024 : 15 * 1024 * 1024;
      return !ALLOWED_EXTENSIONS.has(extension) || file.size < 1 || file.size > max;
    });
    if (invalid) {
      setError(batchCopy("Unsupported format or size: {name}", { name: invalid.name }));
      return;
    }
    setError('');
    setMessage('');
    setUploading(true);
    setUploadProgress({ done: 0, total: chosen.length });
    try {
      let activeBatch = batch;
      if (!activeBatch || activeBatch.status === 'completed' || activeBatch.status === 'cancelled') {
        const created = await api<{ batch: Batch }>('/api/batch-imports', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': crypto.randomUUID(),
          },
          body: JSON.stringify({}),
        });
        activeBatch = created.batch;
        setBatch(activeBatch);
        try {
          rememberActiveBatchId(window.sessionStorage, activeBatch.id);
        } catch {
          // The new batch is still active in local state.
        }
        setSelectedId(null);
      }
      if (activeBatch.items.length + chosen.length > 100) {
        throw new Error(batchCopy("The batch already contains {count} files; the limit is 100.", { count: activeBatch.items.length }));
      }
      let cursor = 0;
      let uploaded = 0;
      let duplicates = 0;
      let failures = 0;
      const duplicateBatchIds = new Set<string>();
      const failureMessages: string[] = [];
      const batchId = activeBatch.id;
      await Promise.all(Array.from({ length: Math.min(2, chosen.length) }, async () => {
        while (cursor < chosen.length) {
          const index = cursor++;
          const file = chosen[index];
          const form = new FormData();
          form.append('file', file, file.name);
          try {
            const result = await api<{
              duplicate?: boolean;
              batchId?: string;
              itemId?: string;
            }>(
              `/api/batch-imports/${encodeURIComponent(batchId)}/items`,
              {
                method: 'POST',
                body: form,
              },
            );
            if (result.duplicate) {
              duplicates += 1;
              if (result.batchId && result.batchId !== batchId) {
                duplicateBatchIds.add(result.batchId);
              }
            } else {
              uploaded += 1;
            }
          } catch (caught) {
            if (caught instanceof ApiRequestError && caught.duplicate && caught.batchId) {
              duplicates += 1;
              if (caught.batchId !== batchId) duplicateBatchIds.add(caught.batchId);
            } else {
              failures += 1;
              failureMessages.push(caught instanceof Error
                ? `${file.name}: ${caught.message}`
                : batchCopy("Upload failed: {name}", { name: file.name }));
            }
          }
          setUploadProgress(progress => ({ ...progress, done: progress.done + 1 }));
        }
      }));
      if (uploaded > 0 || activeBatch.items.length > 0) {
        await api(`/api/batch-imports/${encodeURIComponent(batchId)}/auto-start`, {
          method: 'POST',
        });
      }
      const duplicateBatchId = [...duplicateBatchIds][0] ?? null;
      if (duplicateBatchId) {
        await Promise.all([loadBatch(duplicateBatchId), loadBatchList()]);
      } else {
        await Promise.all([loadBatch(batchId), loadBatchList()]);
      }
      if (failures) setError(failureMessages.join('\n'));
      setMessage(batchCopy(
        "Uploaded: {uploaded}. Existing-batch duplicates: {duplicates}. Upload failures: {failures}.",
        { uploaded, duplicates, failures },
      ));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("Could not upload files."));
    } finally {
      setUploading(false);
      if (uploadRef.current) uploadRef.current.value = '';
    }
  }

  async function saveReview() {
    if (!batch || !current || !editor) return;
    await run(async () => {
      await api(`/api/batch-imports/${encodeURIComponent(batch.id)}/items/${encodeURIComponent(current.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editor),
      });
      await loadBatch(batch.id);
      setMessage(t("Reviewed fields were saved. The client card has not been changed yet."));
    });
  }

  async function createAndAssign(kind: 'existing' | 'new', personId?: string) {
    if (!batch || !current || !editor) return;
    await run(async () => {
      const identity = kind === 'existing'
        ? { kind, personId: personId || existingPersonId }
        : {
            kind,
            firstName: editor.fields.firstName || newPerson.firstName,
            lastName: editor.fields.lastName || newPerson.lastName,
            birthDate: editor.fields.birthDate || newPerson.birthDate,
          };
      if (kind === 'existing' && !identity.personId) throw new Error(t("Choose an existing card."));
      if (kind === 'new' && (!identity.firstName || !identity.lastName || !identity.birthDate)) {
        throw new Error(t("A first name, last name and date of birth are required for a new card."));
      }
      const response = await api<{ group: Group }>(
        `/api/batch-imports/${encodeURIComponent(batch.id)}/groups`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(identity),
        },
      );
      await api(`/api/batch-imports/${encodeURIComponent(batch.id)}/groups/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId: response.group.id, itemIds: [current.id] }),
      });
      await loadBatch(batch.id);
      setMessage(t("Owner confirmed. The document can be saved only after the batch review is complete."));
    });
  }

  async function assignSelected(groupId: string) {
    if (!batch || !groupId || !selectedItems.length) return;
    const count = selectedItems.length;
    await run(async () => {
      await api(`/api/batch-imports/${encodeURIComponent(batch.id)}/groups/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupId, itemIds: selectedItems }),
      });
      await loadBatch(batch.id);
      setSelectedItems([]);
      setBulkGroup('');
      setMessage(batchCopy("Files assigned: {count}.", { count }));
    });
  }

  async function rejectCandidate(personId: string) {
    if (!batch || !current) return;
    await run(async () => {
      await api(
        `/api/batch-imports/${encodeURIComponent(batch.id)}/items/${encodeURIComponent(current.id)}/reject-match`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ personId }),
        },
      );
      await loadBatch(batch.id);
      setMessage(t("The match was rejected and will not be used automatically."));
    });
  }

  async function retryItem(itemId: string) {
    if (!batch) return;
    await run(async () => {
      await api(
        `/api/batch-imports/${encodeURIComponent(batch.id)}/items/${encodeURIComponent(itemId)}/retry`,
        { method: 'POST' },
      );
      await loadBatch(batch.id);
    });
  }

  async function cancelBatch() {
    if (!batch || !window.confirm(t("Cancel the entire batch? Cards already saved will not change."))) return;
    await run(async () => {
      await api(`/api/batch-imports/${encodeURIComponent(batch.id)}/cancel`, { method: 'POST' });
      await loadBatch(batch.id);
      setMessage(t("The batch was cancelled. Original temporary files remain until the next decision."));
    });
  }

  async function commitBatch() {
    if (!batch || saveableCount === 0) return;
    const remaining = Math.max(0, batch.items.length - saveableCount);
    await run(async () => {
      await api(`/api/batch-imports/${encodeURIComponent(batch.id)}/commit`, { method: 'POST' });
      const [saved] = await Promise.all([loadBatch(batch.id), loadBatchList()]);
      setMessage(saved.status === 'completed'
        ? t("Batch saved. All documents are linked to cards and available in History.")
        : batchCopy("Saved and linked to cards: {count}. Awaiting owner: {remaining}.", {
            count: saveableCount,
            remaining,
          }));
    });
  }

  async function startNewBatch() {
    if (batch?.items.length === 0) {
      setMessage(t("A new empty batch is already open. Add files to start processing."));
      return;
    }
    await run(async () => {
      const created = await api<{ batch: Batch }>('/api/batch-imports', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({}),
      });
      setBatch(created.batch);
      setSelectedId(null);
      setSelectedItems([]);
      setEditor(null);
      setEditorVersion('');
      setBulkGroup('');
      setExistingPersonId('');
      setNewPerson({ firstName: '', lastName: '', birthDate: '' });
      try {
        rememberActiveBatchId(window.sessionStorage, created.batch.id);
      } catch {
        // The new batch remains active in current state if storage is disabled.
      }
      await loadBatchList();
      setMessage(t("A new batch was created. The previous batch remains in the recent import list."));
    });
  }

  async function reconnectOwners() {
    if (!batch) return;
    autoAssignAttempted.current.delete(batch.id);
    await run(async () => {
      const result = await api<{ assigned: number; unresolved: number; groups: number }>(
        `/api/batch-imports/${encodeURIComponent(batch.id)}/auto-assign`,
        { method: 'POST' },
      );
      await Promise.all([loadBatch(batch.id), loadBatchList()]);
      setMessage(result.assigned > 0
        ? batchCopy("Documents linked: {assigned}. Awaiting owner: {unresolved}.", result)
        : batchCopy("No automatic matches were found. Manual selection is required for {count} files.", {
            count: result.unresolved,
          }));
    });
  }

  const counts = batch?.items.reduce<Record<string, number>>((result, item) => {
    result[item.status] = (result[item.status] ?? 0) + 1;
    return result;
  }, {}) ?? {};
  const checkedAll = reviewable.length > 0
    && reviewable.every(item => selectedItems.includes(item.id));

  return <main className="batch-page">
    <div className="batch-breadcrumb">
      <Link to="/new">{t('Новый документ')}</Link><span>›</span><strong>{t("Batch Import 2.0")}</strong>
    </div>
    <header className="batch-heading">
      <div>
        <p className="batch-kicker">{t("Scanviora AI / Gemini document pipeline")}</p>
        <h1>{t('Массовый импорт документов')}</h1>
      </div>
      <div className="batch-heading-actions">
        {batch?.status === 'completed' && <>
          <Link className="batch-outline" to="/persons">{t('People')}</Link>
          <Link className="batch-outline" to="/history">{t('History')}</Link>
        </>}
        {batch && batch.status !== 'completed' && <button
          type="button"
          className="batch-primary"
          disabled={saveableCount === 0 || busy || uploading}
          title={saveableCount === 0 ? t("Assign an owner to at least one document first") : undefined}
          onClick={() => setCommitDialogOpen(true)}
        ><Check size={16}/>{batchCopy("Save to cards ({count})", { count: saveableCount })}</button>}
        <button type="button" className="batch-outline" disabled={busy || uploading} onClick={() => void startNewBatch()}>
          {t('Новая партия')}
        </button>
      </div>
    </header>

    <div className="batch-grid-summary">
      {[
        ['Файлы', batch?.items.length ?? 0],
        ['Проверить', counts.review ?? 0],
        ['Сохранено', counts.completed ?? 0],
        ['Ошибки', (counts.failed ?? 0) + (counts.cancelled ?? 0)],
      ].map(([label, value]) => <div className="batch-stat" key={String(label)}>
        <span>{t(String(label))}</span><strong>{value}</strong>
      </div>)}
    </div>

    <section
      className="batch-drop"
      onDragOver={event => event.preventDefault()}
      onDrop={event => {
        event.preventDefault();
        if (!uploading) void upload(event.dataTransfer.files);
      }}
    >
      <div className="batch-drop-icon"><UploadCloud size={27}/></div>
      <h2>{t('Добавить документы в обработку')}</h2>
      <p>{t("JPG, JPEG, PNG, WEBP up to 15 MB; PDF up to 12 MB and 20 pages.")}</p>
      <div className="batch-drop-foot">
        <ShieldAlert size={14}/>
        {t("MIME type, actual file signature, size and PDF page count are validated.")}
      </div>
      <input
        ref={uploadRef}
        type="file"
        hidden
        multiple
        accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
        onChange={event => event.target.files && void upload(event.target.files)}
      />
      <button
        type="button"
        className="batch-primary"
        disabled={uploading}
        onClick={() => uploadRef.current?.click()}
      >
        {uploading ? <LoaderCircle className="batch-spin" size={16}/> : <Files size={16}/>}
        {uploading
        ? batchCopy("Uploading {done}/{total}", uploadProgress)
        : t('Выбрать файлы')}
      </button>
        {batch && <p className="batch-progress">{t("Overall batch progress")}: {batch.progress}%</p>}
      {batch && <div className="batch-progress-track">
        <div className="batch-progress-fill" style={{ width: `${batch.progress}%` }}/>
      </div>}
    </section>

    {message && <div className="batch-notice">
      <CheckCircle2 size={16}/><span>{message}</span>
      <button type="button" onClick={() => setMessage('')}><X size={14}/></button>
    </div>}
    {error && <div className="batch-notice batch-error" role="alert">
      <AlertTriangle size={16}/><span>{error}</span>
      <button type="button" onClick={() => setError('')}><X size={14}/></button>
    </div>}

    {batch && <section className="batch-grouping batch-auto-panel">
      <div className="batch-grouping-head">
        <div>
          <span className="batch-kicker">{t("POSTGRESQL QUEUE")}</span>
          <h2>{t("Batch and queue")}</h2>
          <p>
          {t("Status")}: <b>{t(LABELS[batch.status])}</b>. {t("Files are restored after a backend restart.")}
          {" "}{t("Ambiguous matches are not merged automatically.")}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button className="batch-outline" type="button" disabled={busy || uploading} onClick={() => void reconnectOwners()}>
          <UserRound size={15}/>{t("Link to cards")}
          </button>
          <button className="batch-outline" type="button" disabled={busy || uploading} onClick={() => {
            void run(async () => {
              await api(`/api/batch-imports/${encodeURIComponent(batch.id)}/resume`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ retryFailed: false }),
              });
              await loadBatch(batch.id);
            });
        }}><ScanLine size={15}/>{t("Start queue")}</button>
          <button className="batch-outline" type="button" disabled={busy || !needPolling} onClick={() => void cancelBatch()}>
        <X size={15}/>{t("Cancel batch")}
          </button>
          <button className="batch-icon-btn" type="button" disabled={busy} onClick={() => void loadBatch(batch.id)}>
            <RefreshCcw size={16}/>
          </button>
        </div>
      </div>
      <div className="batch-auto-counters">
        <div><b>{batch.progress}%</b><span>{t("Overall progress")}</span></div>
        <div><b>{counts.processing ?? 0}</b><span>{t("Gemini processing")}</span></div>
        <div><b>{counts.review ?? 0}</b><span>{t("Awaiting review")}</span></div>
        <div><b>{counts.failed ?? 0}</b><span>{t("Require retry")}</span></div>
      </div>
      {batches.length > 1 && <details className="batch-exceptions">
        <summary>{t("Recent imports")}</summary>
        <div className="batch-owner-chips">
          {batches.slice(0, 8).map(entry => <button
            key={entry.id}
            type="button"
            className="batch-owner-chip"
            onClick={() => void loadBatch(entry.id)}
          >
            <FileText size={16}/>
          <div><strong>{entry.items} {t("files")} · {entry.progress}%</strong><span>{t(LABELS[entry.status])}</span></div>
          </button>)}
        </div>
      </details>}
    </section>}

    {batch && <div className="batch-workspace">
      <section className="batch-list-panel">
        <div className="batch-list-top">
          <div><h2>{t("Document queue")}</h2><p>{t("Batch ID")}: {batch.id}</p></div>
        </div>
        <div className="batch-select-all">
          <label>
            <input type="checkbox" checked={checkedAll} onChange={event => {
              setSelectedItems(event.target.checked ? reviewable.map(item => item.id) : []);
            }}/>
            {t("Select all ready for review")} ({reviewable.length})
          </label>
        </div>
        <div className="batch-items">
          {batch.items.map(item => {
            const group = batch.groups.find(owner => owner.id === item.groupId);
            return <div key={item.id} className={`batch-item ${selectedId === item.id ? 'selected' : ''}`}>
              <input
                className="batch-item-check"
                type="checkbox"
                disabled={item.status !== 'review'}
                checked={selectedItems.includes(item.id)}
                onChange={event => setSelectedItems(values =>
                  event.target.checked ? [...values, item.id] : values.filter(id => id !== item.id))}
              />
              <button type="button" className="batch-item-open" onClick={() => setSelectedId(item.id)}>
                <span className="batch-item-title">{item.fileName}</span>
                <span className="batch-item-sub">
                  {t(OPTIONS.find(option => option.value === item.documentType)?.label ?? 'Документ')}
                  {' · '}{formatBytes(item.size)}
                  {' · '}{group ? `${group.lastName} ${group.firstName}` : t('владелец не выбран')}
                </span>
                <span className={`batch-status batch-status-${item.status}`}>
                  {(item.status === 'processing' || item.status === 'queued') && <LoaderCircle size={12} className="batch-spin"/>}
                  {t(LABELS[item.status])}
                </span>
                <span className="batch-progress-track batch-item-progress">
                  <span className="batch-progress-fill" style={{ width: `${item.progress}%` }}/>
                </span>
              </button>
            </div>;
          })}
          {!batch.items.length && <div className="batch-empty"><Files size={30}/><h2>{t("Queue is empty")}</h2><p>{t("Add images or PDF files.")}</p></div>}
        </div>
        <div className="batch-bulk-assign">
          <span>{t("Selected files")}: {selectedItems.length}</span>
          <select value={bulkGroup} onChange={event => setBulkGroup(event.target.value)}>
            <option value="">{t("Choose owner")}</option>
            {batch.groups.map(group => <option key={group.id} value={group.id}>
              {group.lastName} {group.firstName}
            </option>)}
          </select>
          <button type="button" disabled={!bulkGroup || !selectedItems.length || busy} onClick={() => void assignSelected(bulkGroup)}>
            {t("Link to card")}
          </button>
        </div>
        <footer className="batch-commit-bar">
          <div>{allAssigned
            ? t("All documents have a confirmed owner")
            : batchCopy("Documents linked: {count}. The rest will remain in the batch.", { count: saveableCount })}</div>
          <button className="batch-primary" disabled={saveableCount === 0 || busy} onClick={() => setCommitDialogOpen(true)}>
            <Check size={17}/>{busy ? t("Saving…") : batchCopy("Save linked files ({count})", { count: saveableCount })}
          </button>
        </footer>
      </section>

      <section className="batch-inspector">
        {!current ? <div className="batch-empty">
          <ScanLine size={32}/><h2>{t("Select a document")}</h2>
          <p>{t("Review the fields and owner candidates before saving the batch.")}</p>
        </div> : <>
          <div className="batch-inspector-head">
            <div><span className="batch-kicker">{t("Manual review")}</span><h2>{current.fileName}</h2></div>
            <span className={`batch-status batch-status-${current.status}`}>{t(LABELS[current.status])}</span>
          </div>
          <div className="batch-image-wrap">
            {current.mimeType === 'application/pdf'
              ? <object
                  className="batch-preview-pdf"
                  data={`${API}/api/batch-imports/${batch.id}/items/${current.id}/image`}
                  type="application/pdf"
                ><p>{t("The PDF could not be displayed in the embedded viewer.")}</p></object>
              : <img
                  src={`${API}/api/batch-imports/${batch.id}/items/${current.id}/image`}
                  alt={t("Original uploaded document")}
                />}
          </div>

          {current.error && <div className="batch-alert">
            <strong>{current.error.code}: {t(current.error.message)}</strong>
            {(current.status === 'failed' || current.status === 'cancelled') && <button
              type="button"
              disabled={busy}
              onClick={() => void retryItem(current.id)}
            >{t("Retry recognition")}</button>}
          </div>}

          {current.match.candidates.length > 0 && <div className={`batch-match ${current.match.kind === 'ambiguous' ? 'batch-uncertain' : ''}`}>
            <UserRound size={18}/>
            <div style={{ flex: 1 }}>
              <strong>{current.match.kind === 'ambiguous' ? t("Ambiguous matches") : t("Possible existing card")}</strong>
              <p>{t(current.match.reason)}</p>
              <div className="batch-candidates">
                {current.match.candidates.map(candidate => <article className="batch-candidate" key={candidate.personId}>
                  <div>
                    <b>{candidate.lastName} {candidate.firstName}</b>
                    <span>{candidate.birthDate || t("Date of birth is not specified")}</span>
                    <small>{candidate.evidence.map(item => t(item)).join(' · ')}</small>
                    <small>{t(candidate.reason)}</small>
                  </div>
                  <div className="batch-candidate-actions">
                    <button type="button" disabled={busy} onClick={() => void createAndAssign('existing', candidate.personId)}>
                      {t("Choose card")}
                    </button>
                    <button type="button" className="batch-link-button" disabled={busy} onClick={() => void rejectCandidate(candidate.personId)}>
                      {t("Not this person")}
                    </button>
                  </div>
                </article>)}
              </div>
            </div>
          </div>}

          {current.status === 'review' && editor && <div className="batch-editor">
            <h3>{t("Recognized fields")}</h3>
            <label className="batch-field">
              <span>{t("Document type")}</span>
              <select value={editor.documentType} onChange={event => setEditor({
                ...editor,
                documentType: event.target.value as DocType,
              })}>
                {OPTIONS.map(option => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
              </select>
            </label>

            {SPECIALTY[editor.documentType] && <section className="batch-specialty-form">
              <h3>{t("Document details")}</h3>
              <div className="batch-fields">
                {SPECIALTY[editor.documentType]!.map(field => <label className="batch-field" key={field.key}>
                  <span>{t(field.label)}</span>
                  <input
                    maxLength={180}
                    value={editor.specialtyData[field.key] ?? ''}
                    onChange={event => setEditor({
                      ...editor,
                      specialtyData: {
                        ...editor.specialtyData,
                        [field.key]: event.target.value,
                      },
                    })}
                  />
                </label>)}
              </div>
            </section>}

            <div className="batch-fields">
              {FIELDS.map(field => <label className={`batch-field ${field.full ? 'batch-full' : ''}`} key={field.key}>
                <span>{t(field.label)}</span>
                {field.key === 'mrz'
                  ? <textarea
                      rows={2}
                      value={editor.fields[field.key]}
                      onChange={event => setEditor({
                        ...editor,
                        fields: { ...editor.fields, [field.key]: event.target.value },
                      })}
                    />
                  : <input
                      type={field.type ?? 'text'}
                      value={editor.fields[field.key]}
                      onChange={event => setEditor({
                        ...editor,
                        fields: { ...editor.fields, [field.key]: event.target.value },
                      })}
                    />}
              </label>)}
            </div>

            {current.warnings.length > 0 && <div className="batch-warnings">
              <strong>{t("Gemini warnings")}</strong>
              {current.warnings.map(warning => <span key={warning}>{warning}</span>)}
              {current.recognition?.quality?.missingFields?.length ? <span>
                {t("Not recognized")}: {current.recognition.quality.missingFields.join(', ')}
              </span> : null}
            </div>}

            <button className="batch-primary" type="button" disabled={busy} onClick={() => void saveReview()}>
              <Check size={17}/>{t("Save reviewed fields")}
            </button>
          </div>}

          {current.status !== 'completed' && <section className="batch-grouping">
            <div className="batch-grouping-head">
              <div>
                <span className="batch-kicker">{t("DOCUMENT OWNER")}</span>
                <h2>{currentGroup ? `${currentGroup.lastName} ${currentGroup.firstName}` : t("Owner not confirmed")}</h2>
                <p>{t("Automatic matches are suggestions only. You make the final choice.")}</p>
              </div>
            </div>
            <div className="batch-group-creator">
              <div>
                <h3>{t("Existing card")}</h3>
                <select value={existingPersonId} onChange={event => setExistingPersonId(event.target.value)}>
                  <option value="">{t("Choose client card")}</option>
                  {people.map(person => <option value={person.id} key={person.id}>
                  {person.lastName} {person.firstName} · {person.birthDate || t("without date")}
                  </option>)}
                </select>
                <button type="button" disabled={busy || !existingPersonId} onClick={() => void createAndAssign('existing')}>
                  {t("Confirm existing")}
                </button>
              </div>
              <div>
                <h3>{t("New card")}</h3>
                <div className="batch-group-fields">
                  <input
                    value={newPerson.firstName || editor?.fields.firstName || ''}
                    onChange={event => setNewPerson({ ...newPerson, firstName: event.target.value })}
                placeholder={t("Имя")}
                  />
                  <input
                    value={newPerson.lastName || editor?.fields.lastName || ''}
                    onChange={event => setNewPerson({ ...newPerson, lastName: event.target.value })}
                placeholder={t("Фамилия")}
                  />
                  <input
                    type="date"
                    value={newPerson.birthDate || editor?.fields.birthDate || ''}
                    onChange={event => setNewPerson({ ...newPerson, birthDate: event.target.value })}
                  />
                </div>
                <button type="button" disabled={busy} onClick={() => void createAndAssign('new')}>
                {t("Create new card")}
                </button>
              </div>
            </div>
          </section>}

          {current.status === 'completed' && current.personId && <Link
            className="batch-person-link"
            to={`/persons/${encodeURIComponent(current.personId)}`}
          ><UserRound size={16}/>{t("Open saved card")}</Link>}

          <details className="batch-ocr">
            <summary><FileText size={15}/>{t("Recognition technical details")}</summary>
            <pre>{JSON.stringify({
              provider: 'gemini',
              model: current.recognition?.model ?? null,
              pages: current.recognition?.pages ?? null,
              checks: current.recognition?.quality?.checks ?? [],
              confidence: null,
              note: t('Gemini does not return calibrated confidence; percentages are not invented.'),
            }, null, 2)}</pre>
          </details>
        </>
        }
      </section>
    </div>}

    <div className="batch-disclaimer">
              {t("Documents are sent only to the explicitly configured Gemini API. Full OCR text, images and personal data are not written to diagnostic logs. Original temporary files are removed only after a successful transactional card commit.")}
    </div>
    {commitDialogOpen && batch && createPortal(
      <div
        className="batch-commit-backdrop"
        onMouseDown={event => {
          if (event.target === event.currentTarget && !busy) setCommitDialogOpen(false);
        }}
      >
        <div
          ref={commitDialogRef}
          className="batch-commit-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="batch-commit-title"
          aria-describedby="batch-commit-description"
          tabIndex={-1}
          data-batch-commit-dialog
        >
          <button
            type="button"
            className="batch-commit-close"
            aria-label={t("Закрыть")}
            disabled={busy}
            onClick={() => setCommitDialogOpen(false)}
          ><X size={18}/></button>
          <div className="batch-commit-icon"><CheckCircle2 size={28}/></div>
          <p className="batch-kicker">CARD & DATABASE COMMIT</p>
          <h2 id="batch-commit-title">{t("Save to cards and database?")}</h2>
          <p id="batch-commit-description">
            {t("Linked documents will be written to client cards and appear in History.")}
            {" "}{t("Saving is performed in one transaction.")}
          </p>
          <div className="batch-commit-stats">
            <div><span>{t("Will be saved")}</span><strong>{saveableCount}</strong><small>{t("linked files")}</small></div>
            <div><span>{t("Will remain in batch")}</span><strong>{remainingCount}</strong><small>{t("without owner")}</small></div>
            <div><span>{t("Total in batch")}</span><strong>{batch.items.length}</strong><small>{t("files")}</small></div>
          </div>
          {remainingCount > 0 && <div className="batch-commit-warning">
            <AlertTriangle size={18}/>
            <span>{t("Files without a confirmed owner will not be saved and will remain in mass import.")}</span>
          </div>}
          <div className="batch-commit-actions">
            <button type="button" className="batch-outline" disabled={busy} onClick={() => setCommitDialogOpen(false)}>{t("Отмена")}</button>
            <button
              type="button"
              className="batch-primary"
              disabled={busy}
              onClick={() => {
                setCommitDialogOpen(false);
                void commitBatch();
              }}
            ><Check size={17}/>{t("Save to cards")}</button>
          </div>
        </div>
      </div>,
      document.body,
    )}
  </main>;
}
