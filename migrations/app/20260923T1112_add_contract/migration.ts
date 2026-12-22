#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/0d9fbf9498e179da087d2e99b562b7d627e73107100c415b15525b41f5701559/contract';
import startContract from '../../snapshots/0d9fbf9498e179da087d2e99b562b7d627e73107100c415b15525b41f5701559/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/b8d3dc26edc4b6df43012713c53899958bd872c95daf94e11b971ab13ae994e4/contract';
import endContract from '../../snapshots/b8d3dc26edc4b6df43012713c53899958bd872c95daf94e11b971ab13ae994e4/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, lit, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'contract',
        columns: [
          col('contractType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz-temporal@1' },
          }),
          col('data', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('outputFilePath', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('personId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('scanId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('draft'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('templateCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('templateVersion', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-temporal@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'contract',
        index: 'contract_contractType_idx_7af72bd3',
        columns: ['contractType'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'contract',
        index: 'contract_createdAt_idx_9575dbd7',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'contract',
        index: 'contract_personId_idx_e5e06b80',
        columns: ['personId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'contract',
        index: 'contract_scanId_idx_7c201901',
        columns: ['scanId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'contract',
        foreignKey: {
          name: 'contract_personId_fkey',
          columns: ['personId'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'contract',
        foreignKey: {
          name: 'contract_scanId_fkey',
          columns: ['scanId'],
          references: { schema: 'public', table: 'scan', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
