import assert from 'node:assert/strict';
import test from 'node:test';
import {
  batchProgress,
  deriveBatchStatus,
  fieldsFromUnknown,
  specialtyFromUnknown,
} from '../batchTypes';

test('batch status reflects queued, review, completed and failed files', () => {
  assert.equal(deriveBatchStatus('queued', []), 'queued');
  assert.equal(deriveBatchStatus('processing', []), 'queued');
  assert.equal(deriveBatchStatus('processing', [{ status: 'queued' }]), 'processing');
  assert.equal(deriveBatchStatus('processing', [{ status: 'review' }]), 'review');
  assert.equal(deriveBatchStatus('review', [{ status: 'completed' }]), 'completed');
  assert.equal(deriveBatchStatus('processing', [{ status: 'failed' }]), 'failed');
  assert.equal(deriveBatchStatus('completed', [{ status: 'cancelled' }]), 'completed');
  assert.equal(deriveBatchStatus('cancelled', [{ status: 'review' }]), 'cancelled');
});

test('progress is deterministic and never invents OCR confidence', () => {
  assert.equal(batchProgress([
    { status: 'queued' },
    { status: 'processing' },
    { status: 'review' },
    { status: 'failed' },
  ]), 61);
});

test('manual review discards invalid dates and unknown specialty keys', () => {
  const fields = fieldsFromUnknown({
    firstName: '  SYNTHETIC ',
    birthDate: '2026-02-31',
    address: 'Example address',
  });
  assert.equal(fields.firstName, 'SYNTHETIC');
  assert.equal(fields.birthDate, '');
  assert.deepEqual(
    specialtyFromUnknown({ permitType: 'TRVALÝ POBYT', injected: 'not allowed' }),
    { permitType: 'TRVALÝ POBYT' },
  );
});
