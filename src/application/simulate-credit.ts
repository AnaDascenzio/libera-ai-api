import {
  calculateCommitment,
  calculatePriceInstallment,
} from '../domain/credit.js';

export interface CreditTerms {
  ratePercent: string;
  minimumCents: number;
  maximumCents: number;
  minimumTerm: number;
  maximumTerm: number;
}

export class CreditLimitError extends Error {
  constructor() {
    super('Valor ou prazo fora dos limites da modalidade.');
    this.name = 'CreditLimitError';
  }
}

export function simulateCredit(
  terms: CreditTerms,
  amountCents: number,
  installments: number,
  monthlyIncomeCents?: number,
) {
  if (amountCents < terms.minimumCents || amountCents > terms.maximumCents
    || installments < terms.minimumTerm || installments > terms.maximumTerm) {
    throw new CreditLimitError();
  }

  const installmentCents = calculatePriceInstallment(
    amountCents,
    terms.ratePercent,
    installments,
  );
  const totalCents = installmentCents * installments;
  const commitment = monthlyIncomeCents === undefined
    ? undefined
    : calculateCommitment(installmentCents, monthlyIncomeCents);

  return {
    installmentCents,
    totalCents,
    interestCents: totalCents - amountCents,
    commitment,
  };
}
