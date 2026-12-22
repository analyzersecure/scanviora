#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/841739a6f5f5f11b83352a7ca9a0bdfdb5837fc5e9367c3416d4a45168276781/contract';
import endContract from '../../snapshots/841739a6f5f5f11b83352a7ca9a0bdfdb5837fc5e9367c3416d4a45168276781/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/f13718f796fa43acd2767f1413ef4da44f1bf649e9feb626e9c2ab95ef18392c/contract';
import startContract from '../../snapshots/f13718f796fa43acd2767f1413ef4da44f1bf649e9feb626e9c2ab95ef18392c/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

const batchV2Ddl = String.raw`
CREATE TABLE IF NOT EXISTS public.scanviora_batch (
  id uuid PRIMARY KEY,
  "workspaceId" text NOT NULL REFERENCES auth.workspace(id) ON DELETE CASCADE,
  "createdBy" text NOT NULL,
  "idempotencyKey" text NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','processing','review','completed','failed','cancelled')),
  "totalFiles" integer NOT NULL DEFAULT 0 CHECK ("totalFiles" >= 0 AND "totalFiles" <= 100),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "cancelledAt" timestamptz,
  UNIQUE ("workspaceId", "idempotencyKey")
);

CREATE TABLE IF NOT EXISTS public.scanviora_batch_item (
  id uuid PRIMARY KEY,
  "batchId" uuid NOT NULL REFERENCES public.scanviora_batch(id) ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES auth.workspace(id) ON DELETE CASCADE,
  "originalName" text NOT NULL,
  "mimeType" text NOT NULL
    CHECK ("mimeType" IN ('image/jpeg','image/png','image/webp','application/pdf')),
  "sizeBytes" bigint NOT NULL CHECK ("sizeBytes" > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','processing','review','completed','failed','cancelled')),
  progress integer NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  "maxAttempts" integer NOT NULL DEFAULT 3 CHECK ("maxAttempts" BETWEEN 1 AND 6),
  "nextAttemptAt" timestamptz NOT NULL DEFAULT now(),
  "startedAt" timestamptz,
  "finishedAt" timestamptz,
  "lockToken" uuid,
  "documentType" text,
  recognition json,
  review json,
  "matchCandidates" json NOT NULL DEFAULT '[]'::json,
  "selectedPersonId" text,
  "groupId" uuid,
  "duplicateOfItemId" uuid,
  "errorCode" text,
  "errorMessage" text,
  "personId" text,
  "personDocumentId" text,
  "scanId" text,
  "sourceDeletedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("batchId", sha256)
);

CREATE TABLE IF NOT EXISTS public.scanviora_batch_group (
  id uuid PRIMARY KEY,
  "batchId" uuid NOT NULL REFERENCES public.scanviora_batch(id) ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES auth.workspace(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('existing','new')),
  "personId" text,
  "firstName" text NOT NULL,
  "lastName" text NOT NULL,
  "birthDate" date,
  confirmed boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("batchId", id)
);

DO $add_group_fk$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'scanviora_batch_item_group_fk'
      AND conrelid = 'public.scanviora_batch_item'::regclass
  ) THEN
    ALTER TABLE public.scanviora_batch_item
      ADD CONSTRAINT scanviora_batch_item_group_fk
      FOREIGN KEY ("groupId", "batchId")
      REFERENCES public.scanviora_batch_group(id, "batchId")
      ON DELETE SET NULL ("groupId");
  END IF;
END
$add_group_fk$;

CREATE TABLE IF NOT EXISTS public.scanviora_ocr_cache (
  "workspaceId" text NOT NULL REFERENCES auth.workspace(id) ON DELETE CASCADE,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  "mimeType" text NOT NULL,
  "documentType" text NOT NULL,
  recognition json NOT NULL,
  provider text NOT NULL DEFAULT 'gemini',
  model text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "expiresAt" timestamptz NOT NULL,
  PRIMARY KEY ("workspaceId", sha256)
);

CREATE TABLE IF NOT EXISTS public.scanviora_imported_file (
  "workspaceId" text NOT NULL REFERENCES auth.workspace(id) ON DELETE CASCADE,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  "scanId" text NOT NULL,
  "personId" text NOT NULL,
  "batchId" uuid REFERENCES public.scanviora_batch(id) ON DELETE SET NULL,
  "completedAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("workspaceId", sha256)
);

CREATE TABLE IF NOT EXISTS public.scanviora_gemini_daily_usage (
  "day" date NOT NULL,
  "workspaceId" text NOT NULL REFERENCES auth.workspace(id) ON DELETE CASCADE,
  requests integer NOT NULL DEFAULT 0 CHECK (requests >= 0),
  "inputTokens" bigint NOT NULL DEFAULT 0 CHECK ("inputTokens" >= 0),
  "outputTokens" bigint NOT NULL DEFAULT 0 CHECK ("outputTokens" >= 0),
  "totalTokens" bigint NOT NULL DEFAULT 0 CHECK ("totalTokens" >= 0),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("day", "workspaceId")
);

CREATE TABLE IF NOT EXISTS public.scanviora_batch_event (
  id bigserial PRIMARY KEY,
  "workspaceId" text NOT NULL REFERENCES auth.workspace(id) ON DELETE CASCADE,
  "batchId" uuid NOT NULL REFERENCES public.scanviora_batch(id) ON DELETE CASCADE,
  "itemId" uuid,
  event text NOT NULL,
  "errorCode" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.scanviora_batch_item
  ALTER COLUMN recognition TYPE json USING recognition::json,
  ALTER COLUMN review TYPE json USING review::json,
  ALTER COLUMN "matchCandidates" TYPE json USING "matchCandidates"::json;
ALTER TABLE public.scanviora_ocr_cache
  ALTER COLUMN recognition TYPE json USING recognition::json;

CREATE INDEX IF NOT EXISTS scanviora_batch_workspace_created_idx
  ON public.scanviora_batch ("workspaceId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS scanviora_batch_item_workspace_status_idx
  ON public.scanviora_batch_item ("workspaceId", status, "nextAttemptAt");
CREATE INDEX IF NOT EXISTS scanviora_batch_item_batch_idx
  ON public.scanviora_batch_item ("batchId", "createdAt");
CREATE INDEX IF NOT EXISTS scanviora_batch_group_workspace_idx
  ON public.scanviora_batch_group ("workspaceId", "batchId");
CREATE INDEX IF NOT EXISTS scanviora_batch_event_workspace_idx
  ON public.scanviora_batch_event ("workspaceId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS scanviora_ocr_cache_expiry_idx
  ON public.scanviora_ocr_cache ("expiresAt");
CREATE UNIQUE INDEX IF NOT EXISTS scanviora_scan_id_workspace_uq
  ON public.scan (id, "workspaceId");
CREATE UNIQUE INDEX IF NOT EXISTS scanviora_persondocument_id_workspace_uq
  ON public."personDocument" (id, "workspaceId");
`;

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'batch.v2.postgres_queue',
        label: 'Create PostgreSQL-backed batch import v2',
        summary: 'Adds workspace-scoped batch queue, review, OCR cache, deduplication and Gemini spend tables.',
        operationClass: 'data',
        target: {
          id: 'postgres',
          details: { schema: 'public', objectType: 'table', name: 'scanviora_batch' },
        },
        precheck: [{
          description: 'required tenant and auth schemas exist',
          sql: String.raw`SELECT (
            to_regclass('auth.workspace') IS NOT NULL
            AND to_regclass('public.person') IS NOT NULL
            AND to_regclass('public."personDocument"') IS NOT NULL
            AND to_regclass('public.scan') IS NOT NULL
            AND to_regclass('prisma_contract.ledger') IS NOT NULL
          ) AS result`,
          params: [],
        }],
        execute: [{
          description: 'create batch v2 tables and indexes',
          sql: batchV2Ddl,
          params: [],
        }],
        postcheck: [{
          description: 'verify batch v2 tables and prior migration ledger remain present',
          sql: String.raw`SELECT (
            to_regclass('public.scanviora_batch') IS NOT NULL
            AND to_regclass('public.scanviora_batch_item') IS NOT NULL
            AND to_regclass('public.scanviora_batch_group') IS NOT NULL
            AND to_regclass('public.scanviora_ocr_cache') IS NOT NULL
            AND to_regclass('public.scanviora_imported_file') IS NOT NULL
            AND to_regclass('public.scanviora_gemini_daily_usage') IS NOT NULL
            AND to_regclass('prisma_contract.ledger') IS NOT NULL
            AND (SELECT count(*) FROM prisma_contract.ledger) >= 4
          ) AS result`,
          params: [],
        }],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
