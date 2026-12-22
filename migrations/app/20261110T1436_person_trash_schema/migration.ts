#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5d577c9fb6aa99ad6bf161f233d86f5769e0ab433d68a5a9e06cf2c283f9c27c/contract';
import endContract from '../../snapshots/5d577c9fb6aa99ad6bf161f233d86f5769e0ab433d68a5a9e06cf2c283f9c27c/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/841739a6f5f5f11b83352a7ca9a0bdfdb5837fc5e9367c3416d4a45168276781/contract';
import startContract from '../../snapshots/841739a6f5f5f11b83352a7ca9a0bdfdb5837fc5e9367c3416d4a45168276781/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

const personTrashDdl = String.raw`
CREATE TABLE IF NOT EXISTS public.scanviora_person_trash (
  "personId" text NOT NULL,
  "workspaceId" text NOT NULL,
  "deletedAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("personId", "workspaceId")
);
CREATE INDEX IF NOT EXISTS scanviora_person_trash_workspace_idx
  ON public.scanviora_person_trash ("workspaceId", "deletedAt" DESC);
`;

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'person.trash_schema',
        label: 'Ensure person trash schema exists',
        summary: 'Creates the idempotent workspace person-trash table required by clean deployments.',
        operationClass: 'additive',
        target: {
          id: 'postgres',
          details: { schema: 'public', objectType: 'table', name: 'scanviora_person_trash' },
        },
        precheck: [{
          description: 'workspace schema exists',
          sql: `SELECT to_regclass('auth.workspace') IS NOT NULL AS result`,
          params: [],
        }],
        execute: [{
          description: 'create person trash table and index',
          sql: personTrashDdl,
          params: [],
        }],
        postcheck: [{
          description: 'verify person trash schema',
          sql: `SELECT (
            to_regclass('public.scanviora_person_trash') IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM pg_indexes
               WHERE schemaname = 'public'
                 AND tablename = 'scanviora_person_trash'
                 AND indexname = 'scanviora_person_trash_workspace_idx'
            )
          ) AS result`,
          params: [],
        }],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
