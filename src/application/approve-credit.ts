import { calculateCommitment, calculatePriceInstallment } from '../domain/credit.js';
import { BusinessRuleError } from './errors.js';

export interface ApprovalInput {
  requestedCents: number;
  approvedCents: number;
  minimumCents: number;
  maximumCents: number;
  monthlyIncomeCents: number;
  monthlyRatePercent: string;
  installments: number;
  maximumTerm: number;
  observation?: string;
}

export function calculateApprovedProposal(input: ApprovalInput) {
  if (!Number.isSafeInteger(input.approvedCents)
    || input.approvedCents < input.minimumCents
    || input.approvedCents > input.maximumCents
    || input.approvedCents > input.requestedCents) {
    throw new BusinessRuleError('FORA_DOS_LIMITES', 'Valor aprovado fora dos limites da modalidade.');
  }
  if (!Number.isSafeInteger(input.installments) || input.installments <= 0
    || input.installments > input.maximumTerm) {
    throw new BusinessRuleError('FORA_DOS_LIMITES', 'Quantidade de parcelas fora dos limites da modalidade.');
  }
  const installmentCents = calculatePriceInstallment(
    input.approvedCents,
    input.monthlyRatePercent,
    input.installments,
  );
  const totalCents = installmentCents * input.installments;
  if (!Number.isSafeInteger(totalCents)) {
    throw new BusinessRuleError('FORA_DOS_LIMITES', 'O custo total excede o intervalo seguro.');
  }

  const commitment = calculateCommitment(installmentCents, input.monthlyIncomeCents);
  if (commitment.exceedsLimit && !input.observation?.trim()) {
    throw new BusinessRuleError(
      'OBSERVACAO_OBRIGATORIA',
      'Justificativa obrigatória para comprometimento acima de 30%.',
    );
  }
  return {
    installmentCents,
    totalCents,
    interestCents: totalCents - input.approvedCents,
    commitmentExceeded: commitment.exceedsLimit,
  };
}
