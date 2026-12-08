import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isProposalExpired, proposalExpiresAt } from './proposal-expiration.js';

test('proposal validity is exactly seven days and expires only after its deadline', () => {
  const approvedAt = new Date('2026-01-01T10:00:00.000Z');
  const expiresAt = proposalExpiresAt(approvedAt);
  assert.equal(expiresAt.toISOString(), '2026-01-08T10:00:00.000Z');
  assert.equal(isProposalExpired(expiresAt, expiresAt), false);
  assert.equal(isProposalExpired(expiresAt, new Date(expiresAt.getTime() + 1)), true);
});
