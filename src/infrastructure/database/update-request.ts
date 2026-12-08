import type { EntityManager } from 'typeorm';
import { CreditRequestEntity } from './entities.js';
import { ConcurrencyConflictError } from './transition-request.js';

export async function updateRequestFields(
  manager: EntityManager,
  request: CreditRequestEntity,
  changes: Partial<CreditRequestEntity>,
): Promise<void> {
  const result = await manager.getRepository(CreditRequestEntity).update(
    { id: request.id, status: request.status, versao: request.versao },
    { ...changes, versao: request.versao + 1 },
  );
  if (!result.affected) throw new ConcurrencyConflictError();

  Object.assign(request, changes, { versao: request.versao + 1 });
}
