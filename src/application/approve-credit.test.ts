import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateApprovedProposal } from './approve-credit.js';
import { BusinessRuleError } from './errors.js';

const request = {
  requestedCents: 1_000_000,
  approvedCents: 1_000_000,
  minimumCents: 50_000,
  maximumCents: 5_000_000,
  monthlyIncomeCents: 300_000,
  monthlyRatePercent: '2.0000',
  installments: 12,
  maximumTerm: 48,
};

test('requires a justification when proposal commitment exceeds 30 percent', () => {
  assert.throws(
    () => calculateApprovedProposal(request),
    (error: unknown) => error instanceof BusinessRuleError
      && error.code === 'OBSERVACAO_OBRIGATORIA',
  );
  const proposal = calculateApprovedProposal({
    ...request,
    observation: 'Condição excepcional aprovada pelo comitê.',
  });
  assert.equal(proposal.installmentCents, 94_560);
  assert.equal(proposal.commitmentExceeded, true);
});

test('proposal amount cannot exceed the request or modality maximum', () => {
  assert.throws(
    () => calculateApprovedProposal({ ...request, approvedCents: 1_000_001, observation: 'x' }),
    (error: unknown) => error instanceof BusinessRuleError && error.code === 'FORA_DOS_LIMITES',
  );
});
