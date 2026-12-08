import type { DataSource, EntityManager } from 'typeorm';
import type { Clock } from '../../application/clock.js';
import { isProposalExpired } from '../../application/proposal-expiration.js';
import { CreditRequestEntity, ProposalEntity, UserEntity } from './entities.js';
import { transitionRequest } from './transition-request.js';

const expirationObservation = 'Proposta expirada sem aceite em 7 dias';

export async function expireProposalIfNeeded(
  manager: EntityManager,
  request: CreditRequestEntity,
  clock: Clock,
): Promise<boolean> {
  if (request.status !== 'APROVADA') return false;
  const proposal = await manager.getRepository(ProposalEntity).findOneBy({
    requestId: request.id,
  });
  if (!proposal || !isProposalExpired(proposal.validUntil, clock.now())) return false;

  const systemUser = await manager.getRepository(UserEntity).findOneBy({ perfil: 'SISTEMA' });
  if (!systemUser) throw new Error('SISTEMA user is missing from database seeds.');
  await transitionRequest(
    manager,
    request,
    'CANCELADA',
    systemUser.id,
    expirationObservation,
  );
  return true;
}

export async function expireApprovedProposals(
  dataSource: DataSource,
  clock: Clock,
  batchSize = 100,
): Promise<number> {
  let totalExpired = 0;
  while (true) {
    const expiredCount = await dataSource.transaction(async (manager) => {
      const expiredRequests = await manager.query(
        `SELECT s.id AS "requestId"
         FROM solicitacoes s
         JOIN propostas p ON p.solicitacao_id = s.id
         WHERE s.status = 'APROVADA' AND p.valida_ate < $1
         ORDER BY p.valida_ate ASC
         LIMIT $2
         FOR UPDATE OF s SKIP LOCKED`,
        [clock.now(), batchSize],
      ) as Array<{ requestId: string }>;

      if (expiredRequests.length === 0) return 0;
      const systemUser = await manager.getRepository(UserEntity).findOneBy({ perfil: 'SISTEMA' });
      if (!systemUser) throw new Error('SISTEMA user is missing from database seeds.');

      for (const { requestId } of expiredRequests) {
        const request = await manager.getRepository(CreditRequestEntity).findOneBy({ id: requestId });
        if (request) {
          await transitionRequest(
            manager,
            request,
            'CANCELADA',
            systemUser.id,
            expirationObservation,
          );
        }
      }
      return expiredRequests.length;
    });
    totalExpired += expiredCount;
    if (expiredCount < batchSize) return totalExpired;
  }
}

export async function expireProposalForRequest(
  dataSource: DataSource,
  requestId: string,
  clock: Clock,
): Promise<boolean> {
  return dataSource.transaction(async (manager) => {
    const request = await manager.getRepository(CreditRequestEntity).findOne({
      where: { id: requestId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!request) return false;
    return expireProposalIfNeeded(manager, request, clock);
  });
}
