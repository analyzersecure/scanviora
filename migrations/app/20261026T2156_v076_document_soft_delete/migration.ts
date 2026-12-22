#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/b8d3dc26edc4b6df43012713c53899958bd872c95daf94e11b971ab13ae994e4/contract';
import startContract from '../../snapshots/b8d3dc26edc4b6df43012713c53899958bd872c95daf94e11b971ab13ae994e4/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/f665d8bdcbd0e57049ca8f238ce8abbbb8829ad896bb0e720f19b05cfe167d2b/contract';
import endContract from '../../snapshots/f665d8bdcbd0e57049ca8f238ce8abbbb8829ad896bb0e720f19b05cfe167d2b/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'personDocument',
        column: col('deletedAt', 'timestamptz', {
          codecRef: { codecId: 'pg/timestamptz-string@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'scan',
        column: col('deletedAt', 'timestamptz', {
          codecRef: { codecId: 'pg/timestamptz-string@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
