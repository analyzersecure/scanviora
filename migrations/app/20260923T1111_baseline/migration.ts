#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/0d9fbf9498e179da087d2e99b562b7d627e73107100c415b15525b41f5701559/contract';
import endContract from '../../snapshots/0d9fbf9498e179da087d2e99b562b7d627e73107100c415b15525b41f5701559/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'person',
        columns: [
          col('birthDate', 'date', { codecRef: { codecId: 'pg/date-temporal@1' } }),
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz-temporal@1' },
          }),
          col('firstName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lastName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('nationality', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('sex', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-temporal@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'personDocument',
        columns: [
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz-temporal@1' },
          }),
          col('documentNumber', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('documentType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('issueDate', 'date', { codecRef: { codecId: 'pg/date-temporal@1' } }),
          col('issuingCountry', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('mrz', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('personId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-temporal@1' },
          }),
          col('validUntil', 'date', { codecRef: { codecId: 'pg/date-temporal@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'scan',
        columns: [
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz-temporal@1' },
          }),
          col('extractedData', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('filePath', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('mimeType', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('ocrConfidence', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('ocrProvider', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('originalFileName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('personDocumentId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('personId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('rawOcrText', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'personDocument',
        constraint: 'personDocument_documentType_documentNumber_issuingCountry_key',
        columns: ['documentType', 'documentNumber', 'issuingCountry'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person',
        index: 'person_birthDate_idx_45b256f9',
        columns: ['birthDate'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'person',
        index: 'person_lastName_firstName_idx_3659da4b',
        columns: ['lastName', 'firstName'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'personDocument',
        index: 'personDocument_documentNumber_idx_91de015f',
        columns: ['documentNumber'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'personDocument',
        index: 'personDocument_personId_idx_e5e06b80',
        columns: ['personId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'scan',
        index: 'scan_createdAt_idx_9575dbd7',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'scan',
        index: 'scan_personDocumentId_idx_4efa53d0',
        columns: ['personDocumentId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'scan',
        index: 'scan_personId_idx_e5e06b80',
        columns: ['personId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'personDocument',
        foreignKey: {
          name: 'personDocument_personId_fkey',
          columns: ['personId'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'scan',
        foreignKey: {
          name: 'scan_personId_fkey',
          columns: ['personId'],
          references: { schema: 'public', table: 'person', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'scan',
        foreignKey: {
          name: 'scan_personDocumentId_fkey',
          columns: ['personDocumentId'],
          references: { schema: 'public', table: 'personDocument', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
