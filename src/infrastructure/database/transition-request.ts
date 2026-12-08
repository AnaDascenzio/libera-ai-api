import type { EntityManager } from 'typeorm';
import {
  assertTransition,
  InvalidTransitionError,
  type CreditStatus,
} from '../../domain/credit.js';
import { CreditRequestEntity, StatusHistoryEntity } from './entities.js';

export class ConcurrencyConflictError extends Error {
  constructor() {
    super('A solicitação foi alterada por outra operação.');
    this.name = 'ConcurrencyConflictError';
  }
}

export async function transitionRequest(
  manager: EntityManager,
  request: CreditRequestEntity,
  nextStatus: CreditStatus,
  userId: string,
  observation: string | null,
  additionalChanges: Partial<CreditRequestEntity> = {},
): Promise<void> {
  if (![
    'SOLICITADA',
    'EM_ANALISE',
    'PENDENTE_DOCUMENTACAO',
    'APROVADA',
    'REPROVADA',
    'CONTRATADA',
    'CANCELADA',
  ].includes(request.status)) {
    throw new InvalidTransitionError(request.status, nextStatus);
  }
  const currentStatus = request.status;
  const currentVersion = request.versao;
  assertTransition(currentStatus, nextStatus);
  const result = await manager.getRepository(CreditRequestEntity).update(
    { id: request.id, status: currentStatus, versao: currentVersion },
    { ...additionalChanges, status: nextStatus, versao: currentVersion + 1 },
  );
  if (!result.affected) throw new ConcurrencyConflictError();

  await manager.getRepository(StatusHistoryEntity).insert({
    requestId: request.id,
    previousStatus: currentStatus,
    newStatus: nextStatus,
    userId,
    observacao: observation,
  });
  request.status = nextStatus;
  request.versao = currentVersion + 1;
}
