import { Decimal } from 'decimal.js';

Decimal.set({ rounding: Decimal.ROUND_HALF_UP });

export type CreditStatus =
  | 'SOLICITADA'
  | 'EM_ANALISE'
  | 'PENDENTE_DOCUMENTACAO'
  | 'APROVADA'
  | 'REPROVADA'
  | 'CONTRATADA'
  | 'CANCELADA';

const transitions: Record<CreditStatus, CreditStatus[]> = {
  SOLICITADA: ['EM_ANALISE', 'CANCELADA'],
  EM_ANALISE: ['PENDENTE_DOCUMENTACAO', 'APROVADA', 'REPROVADA', 'CANCELADA'],
  PENDENTE_DOCUMENTACAO: ['EM_ANALISE', 'CANCELADA'],
  APROVADA: ['CONTRATADA', 'CANCELADA'],
  REPROVADA: [],
  CONTRATADA: [],
  CANCELADA: [],
};

export function calculatePriceInstallment(
  principalCents: number,
  monthlyRatePercent: string,
  installments: number,
): number {
  if (!Number.isSafeInteger(principalCents) || principalCents <= 0) {
    throw new RangeError('O valor deve ser um inteiro positivo em centavos.');
  }
  if (!Number.isSafeInteger(installments) || installments <= 0) {
    throw new RangeError('O prazo deve ser um inteiro positivo.');
  }

  const rate = new Decimal(monthlyRatePercent);
  if (!rate.isFinite() || rate.isNegative()) {
    throw new RangeError('A taxa mensal deve ser um número não negativo.');
  }
  const periodicRate = rate.div(100);
  const installment = periodicRate.isZero()
    ? new Decimal(principalCents).div(installments)
    : new Decimal(principalCents)
      .mul(periodicRate)
      .div(new Decimal(1).minus(new Decimal(1).plus(periodicRate).pow(-installments)));

  const rounded = installment.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  if (!Number.isSafeInteger(rounded)) {
    throw new RangeError('O cálculo excede o intervalo seguro de centavos.');
  }
  return rounded;
}

export function calculateCommitment(installmentCents: number, monthlyIncomeCents: number) {
  if (!Number.isSafeInteger(installmentCents) || installmentCents < 0
    || !Number.isSafeInteger(monthlyIncomeCents) || monthlyIncomeCents <= 0) {
    throw new RangeError('Parcela e renda devem ser valores inteiros válidos em centavos.');
  }

  return {
    percentage: new Decimal(installmentCents)
      .mul(100)
      .div(monthlyIncomeCents)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toFixed(2),
    exceedsLimit: BigInt(installmentCents) * 100n > BigInt(monthlyIncomeCents) * 30n,
  };
}

export function isValidCpf(input: string): boolean {
  if (!/^[\d.\-\s]+$/.test(input)) return false;
  const cpf = input.replace(/\D/g, '');
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;

  const checkDigit = (length: number) => {
    let sum = 0;
    for (let index = 0; index < length; index += 1) {
      sum += Number(cpf[index]) * (length + 1 - index);
    }
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };

  return checkDigit(9) === Number(cpf[9]) && checkDigit(10) === Number(cpf[10]);
}

export function normalizeCpf(input: string): string {
  const cpf = input.replace(/\D/g, '');
  if (!isValidCpf(cpf)) throw new RangeError('CPF inválido.');
  return cpf;
}

export function maskCpf(cpf: string): string {
  const digits = cpf.replace(/\D/g, '');
  if (digits.length !== 11) throw new RangeError('CPF inválido.');
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

export function assertTransition(current: CreditStatus, next: CreditStatus): void {
  if (!transitions[current].includes(next)) {
    throw new InvalidTransitionError(current, next);
  }
}

export class InvalidTransitionError extends Error {
  constructor(readonly current: CreditStatus, readonly next: CreditStatus) {
    super(`Não é possível ir de ${current} para ${next}.`);
    this.name = 'InvalidTransitionError';
  }
}
