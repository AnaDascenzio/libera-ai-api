import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CreditLimitError, simulateCredit } from './simulate-credit.js';

const terms = {
  ratePercent: '2.0000',
  minimumCents: 50_000,
  maximumCents: 5_000_000,
  minimumTerm: 6,
  maximumTerm: 48,
};

test('returns the canonical simulation and income signal', () => {
  const result = simulateCredit(terms, 1_000_000, 12, 500_000);
  assert.equal(result.installmentCents, 94_560);
  assert.equal(result.totalCents, 1_134_720);
  assert.equal(result.interestCents, 134_720);
  assert.deepEqual(result.commitment, { percentage: '18.91', exceedsLimit: false });
});

test('rejects amounts or terms outside the modality boundaries', () => {
  assert.throws(() => simulateCredit(terms, 49_999, 12), CreditLimitError);
  assert.throws(() => simulateCredit(terms, 50_000, 5), CreditLimitError);
});
