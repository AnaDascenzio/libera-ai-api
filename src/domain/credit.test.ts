import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertTransition,
  calculateCommitment,
  calculatePriceInstallment,
  InvalidTransitionError,
  isValidCpf,
  maskCpf,
} from './credit.js';

test('calculates the PRD Price example using half-up cent rounding', () => {
  const installment = calculatePriceInstallment(1_000_000, '2.0000', 12);
  assert.equal(installment, 94_560);
  assert.equal(installment * 12, 1_134_720);
});

test('handles zero interest and exact 30 percent commitment', () => {
  assert.equal(calculatePriceInstallment(1_000, '0', 3), 333);
  assert.equal(calculateCommitment(2_999, 10_000).exceedsLimit, false);
  assert.equal(calculateCommitment(3_000, 10_000).exceedsLimit, false);
  assert.equal(calculateCommitment(3_001, 10_000).exceedsLimit, true);
  assert.equal(calculateCommitment(94_560, 315_200).percentage, '30.00');
});

test('validates, normalizes for masking, and rejects repeated CPFs', () => {
  assert.equal(isValidCpf('529.982.247-25'), true);
  assert.equal(isValidCpf('111.111.111-11'), false);
  assert.equal(isValidCpf('abc52998224725'), false);
  assert.equal(maskCpf('52998224725'), '***.982.247-**');
});

test('rejects invalid status transitions', () => {
  assertTransition('SOLICITADA', 'EM_ANALISE');
  assert.throws(() => assertTransition('REPROVADA', 'EM_ANALISE'), InvalidTransitionError);
});
