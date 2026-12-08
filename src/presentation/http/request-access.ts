import type { EntityManager } from 'typeorm';
import { CreditRequestEntity } from '../../infrastructure/database/entities.js';
import type { AuthenticatedRequest } from './auth.middleware.js';
import { HttpError } from './errors.js';

export async function getAccessibleRequest(
  manager: EntityManager,
  requestId: string,
  user: NonNullable<AuthenticatedRequest['user']>,
  lock = false,
) {
  const request = await manager.getRepository(CreditRequestEntity).findOne({
    where: user.role === 'ANALISTA'
      ? { id: requestId }
      : { id: requestId, clientId: user.id },
    ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
  });
  if (!request) throw new HttpError(404, 'NAO_ENCONTRADO', 'Solicitação não encontrada.');
  return request;
}

export function requireResponsible(request: CreditRequestEntity, analystId: string): void {
  if (!request.assigneeId || request.assigneeId !== analystId) {
    throw new HttpError(422, 'NAO_E_RESPONSAVEL', 'Ação permitida somente ao analista responsável.');
  }
}

export function requireOpenRequest(request: CreditRequestEntity): void {
  if (['REPROVADA', 'CONTRATADA', 'CANCELADA'].includes(request.status)) {
    throw new HttpError(409, 'TRANSICAO_INVALIDA', 'A solicitação está em estado final.');
  }
}
