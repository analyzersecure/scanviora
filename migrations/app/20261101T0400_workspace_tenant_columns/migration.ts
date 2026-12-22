#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/f13718f796fa43acd2767f1413ef4da44f1bf649e9feb626e9c2ab95ef18392c/contract';
import endContract from '../../snapshots/f13718f796fa43acd2767f1413ef4da44f1bf649e9feb626e9c2ab95ef18392c/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/f665d8bdcbd0e57049ca8f238ce8abbbb8829ad896bb0e720f19b05cfe167d2b/contract';
import startContract from '../../snapshots/f665d8bdcbd0e57049ca8f238ce8abbbb8829ad896bb0e720f19b05cfe167d2b/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

const tenantDdl = String.raw`
ALTER TABLE public.person ADD COLUMN IF NOT EXISTS "workspaceId" text;
ALTER TABLE public."personDocument" ADD COLUMN IF NOT EXISTS "workspaceId" text;
ALTER TABLE public.scan ADD COLUMN IF NOT EXISTS "workspaceId" text;
ALTER TABLE public.contract ADD COLUMN IF NOT EXISTS "workspaceId" text;

DO $tenant_backfill$
DECLARE
  fallback_workspace text;
  workspace_count integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.person WHERE "workspaceId" IS NULL)
     OR EXISTS (SELECT 1 FROM public."personDocument" WHERE "workspaceId" IS NULL)
     OR EXISTS (SELECT 1 FROM public.scan WHERE "workspaceId" IS NULL)
     OR EXISTS (SELECT 1 FROM public.contract WHERE "workspaceId" IS NULL) THEN
    IF to_regclass('auth.workspace') IS NULL THEN
      RAISE EXCEPTION 'Cannot backfill workspaceId: auth.workspace is unavailable.';
    END IF;
    EXECUTE 'SELECT count(*)::int FROM auth.workspace' INTO workspace_count;
    IF workspace_count <> 1 THEN
      RAISE EXCEPTION 'Cannot backfill workspaceId automatically: % workspaces exist. Backfill tenant IDs before applying this migration.', workspace_count;
    END IF;
    EXECUTE 'SELECT id::text FROM auth.workspace LIMIT 1' INTO fallback_workspace;
    UPDATE public.person SET "workspaceId"=fallback_workspace WHERE "workspaceId" IS NULL;
    UPDATE public."personDocument" d SET "workspaceId"=p."workspaceId" FROM public.person p WHERE d."personId"=p.id AND d."workspaceId" IS NULL;
    UPDATE public.scan s SET "workspaceId"=p."workspaceId" FROM public.person p WHERE s."personId"=p.id AND s."workspaceId" IS NULL;
    UPDATE public.contract c SET "workspaceId"=p."workspaceId" FROM public.person p WHERE c."personId"=p.id AND c."workspaceId" IS NULL;
  END IF;
END
$tenant_backfill$;

ALTER TABLE public.person ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE public."personDocument" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE public.scan ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE public.contract ALTER COLUMN "workspaceId" SET NOT NULL;

ALTER TABLE public."personDocument" DROP CONSTRAINT IF EXISTS personDocument_documentType_documentNumber_issuingCountry_key;

CREATE UNIQUE INDEX IF NOT EXISTS scanviora_person_id_workspace_uq ON public.person (id, "workspaceId");
CREATE INDEX IF NOT EXISTS scanviora_person_workspace_idx ON public.person ("workspaceId");
CREATE INDEX IF NOT EXISTS scanviora_persondocument_workspace_idx ON public."personDocument" ("workspaceId");
CREATE INDEX IF NOT EXISTS scanviora_scan_workspace_idx ON public.scan ("workspaceId");
CREATE INDEX IF NOT EXISTS scanviora_contract_workspace_idx ON public.contract ("workspaceId");

DO $tenant_unique$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname='scanviora_document_tenant_number_uq'
       AND conrelid='public."personDocument"'::regclass
  ) THEN
    ALTER TABLE public."personDocument"
      ADD CONSTRAINT scanviora_document_tenant_number_uq
      UNIQUE ("workspaceId", "documentType", "documentNumber", "issuingCountry");
  END IF;
END
$tenant_unique$;

DO $tenant_foreign_keys$
BEGIN
  IF to_regclass('auth.workspace') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='person_workspaceId_fkey' AND conrelid='public.person'::regclass) THEN
      ALTER TABLE public.person ADD CONSTRAINT person_workspaceId_fkey FOREIGN KEY ("workspaceId") REFERENCES auth.workspace(id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='personDocument_workspaceId_fkey' AND conrelid='public."personDocument"'::regclass) THEN
      ALTER TABLE public."personDocument" ADD CONSTRAINT personDocument_workspaceId_fkey FOREIGN KEY ("workspaceId") REFERENCES auth.workspace(id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='scan_workspaceId_fkey' AND conrelid='public.scan'::regclass) THEN
      ALTER TABLE public.scan ADD CONSTRAINT scan_workspaceId_fkey FOREIGN KEY ("workspaceId") REFERENCES auth.workspace(id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='contract_workspaceId_fkey' AND conrelid='public.contract'::regclass) THEN
      ALTER TABLE public.contract ADD CONSTRAINT contract_workspaceId_fkey FOREIGN KEY ("workspaceId") REFERENCES auth.workspace(id) ON DELETE RESTRICT;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='scanviora_document_person_tenant_fk' AND conrelid='public."personDocument"'::regclass) THEN
    ALTER TABLE public."personDocument" ADD CONSTRAINT scanviora_document_person_tenant_fk FOREIGN KEY ("personId", "workspaceId") REFERENCES public.person(id, "workspaceId") ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='scanviora_scan_person_tenant_fk' AND conrelid='public.scan'::regclass) THEN
    ALTER TABLE public.scan ADD CONSTRAINT scanviora_scan_person_tenant_fk FOREIGN KEY ("personId", "workspaceId") REFERENCES public.person(id, "workspaceId") ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='scanviora_contract_person_tenant_fk' AND conrelid='public.contract'::regclass) THEN
    ALTER TABLE public.contract ADD CONSTRAINT scanviora_contract_person_tenant_fk FOREIGN KEY ("personId", "workspaceId") REFERENCES public.person(id, "workspaceId") ON DELETE CASCADE;
  END IF;
END
$tenant_foreign_keys$;`;

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'tenant.workspace_columns',
        label: 'Add and backfill workspace tenant columns',
        summary: 'Adds workspaceId columns, safely backfills legacy rows, and installs tenant integrity constraints.',
        operationClass: 'data',
        target: {
          id: 'postgres',
          details: { schema: 'public', objectType: 'table', name: 'person' },
        },
        precheck: [{ description: 'tenant migration can run', sql: 'SELECT true AS result', params: [] }],
        execute: [{ description: 'add and backfill workspace tenant columns', sql: tenantDdl, params: [] }],
        postcheck: [{
          description: 'verify tenant columns and constraints',
          sql: String.raw`SELECT (
            (SELECT count(*) FROM information_schema.columns
              WHERE table_schema='public'
                AND table_name IN ('person','personDocument','scan','contract')
                AND column_name='workspaceId' AND is_nullable='NO') = 4
            AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname='scanviora_document_tenant_number_uq' AND conrelid='public."personDocument"'::regclass)
            AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname='scanviora_document_person_tenant_fk' AND conrelid='public."personDocument"'::regclass)
            AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname='scanviora_scan_person_tenant_fk' AND conrelid='public.scan'::regclass)
            AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname='scanviora_contract_person_tenant_fk' AND conrelid='public.contract'::regclass)
          ) AS result`,
          params: [],
        }],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
