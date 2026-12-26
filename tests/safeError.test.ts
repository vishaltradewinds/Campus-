import test from 'node:test';
import assert from 'node:assert/strict';
import { safeErrorCode } from '../src/lib/safeError';

test('safeErrorCode allows only known machine-readable codes', () => {
  assert.equal(safeErrorCode({ code: 'permission-denied', message: 'secret@example.com token=abc' }), 'permission-denied');
  assert.equal(safeErrorCode({ code: 'auth/id-token-expired' }), 'auth/id-token-expired');
  assert.equal(safeErrorCode({ code: 'secret@example.com' }), 'unknown');
  assert.equal(safeErrorCode(new Error('raw sensitive details')), 'unknown');
  assert.equal(safeErrorCode(null), 'unknown');
});
