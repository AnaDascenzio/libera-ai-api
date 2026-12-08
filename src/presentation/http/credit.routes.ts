import { Router } from 'express';
import { z } from 'zod';
import { In } from 'typeorm';
import {
  assertTransition,
  maskCpf,
} from '../../domain/credit.js';
import { CreditLimitError, simulateCredit } from '../../application/simulate-credit.js';
import { AppDataSource } from '../../infrastructure/database/data-source.js';
import {
  CreditModalityEntity,
  CreditRequestEntity,
  AuditEventEntity,
  DocumentEntity,
  PendingEntity,
  ProposalEntity,
  StatusHistoryEntity,
  UserEntity,
} from '../../infrastructure/database/entities.js';
import { SystemClock } from '../../application/clock.js';
import { expireProposalForRequest } from '../../infrastructure/database/proposal-expiration.js';
import { transitionRequest } from '../../infrastructure/database/transition-request.js';
import type { AuthenticatedRequest } from './auth.middleware.js';
import { allowRoles, authenticate } from './auth.middleware.js';
import { HttpError } from './errors.js';

export const creditRouter = Router();
creditRouter.use(authenticate, allowRoles('CLIENTE', 'ANALISTA'));

const simulationSchema = z.object({
  modalidadeId: z.uuid(),
  valorCentavos: z.number().int().positive().safe(),
  prazo: z.number().int().positive(),
  rendaMensalCentavos: z.number().int().positive().safe().optional(),
});

const requestSchema = z.object({
  modalidadeId: z.uuid(),
  valorSolicitadoCentavos: z.number().int().positive().safe(),
  prazo: z.number().int().positive(),
  finalidade: z.string().trim().min(3).max(500),
  rendaMensalCentavos: z.number().int().positive().safe(),
});
const statusSchema = z.enum([
  'SOLICITADA',
  'EM_ANALISE',
  'PENDENTE_DOCUMENTACAO',
  'APROVADA',
  'REPROVADA',
  'CONTRATADA',
  'CANCELADA',
]);
const clock = new SystemClock();

const getActiveModality = async (id: string) => {
  const modality = await AppDataSource.getRepository(CreditModalityEntity).findOneBy({
    id,
    ativa: true,
  });
  if (!modality) throw new HttpError(404, 'NAO_ENCONTRADO', 'Modalidade não encontrada.');
  return modality;
};

function simulateModalityCredit(
  modality: CreditModalityEntity,
  amountCents: number,
  term: number,
  incomeCents?: number,
) {
  try {
    return simulateCredit({
      ratePercent: modality.monthlyRate,
      minimumCents: Number(modality.minimumCents),
      maximumCents: Number(modality.maximumCents),
      minimumTerm: modality.minimumTerm,
      maximumTerm: modality.maximumTerm,
    }, amountCents, term, incomeCents);
  } catch (error) {
    if (error instanceof CreditLimitError) {
      throw new HttpError(422, 'FORA_DOS_LIMITES', error.message);
    }
    throw error;
  }
}

async function findAccessibleRequest(
  requestId: string,
  userId: string,
  isAnalyst: boolean,
  manager = AppDataSource.manager,
) {
  const request = await manager.getRepository(CreditRequestEntity).findOneBy({ id: requestId });
  if (!request || (!isAnalyst && request.clientId !== userId)) {
    throw new HttpError(404, 'NAO_ENCONTRADO', 'Solicitação não encontrada.');
  }
  return request;
}

creditRouter.get('/modalidades', async (_req, res, next) => {
  try {
    const modalities = await AppDataSource.getRepository(CreditModalityEntity).find({
      where: { ativa: true },
      order: { nome: 'ASC' },
    });
    res.json(modalities.map((modality) => ({
      id: modality.id,
      codigo: modality.codigo,
      nome: modality.nome,
      taxaMensalPercentual: modality.monthlyRate,
      valorMinCentavos: Number(modality.minimumCents),
      valorMaxCentavos: Number(modality.maximumCents),
      prazoMin: modality.minimumTerm,
      prazoMax: modality.maximumTerm,
    })));
  } catch (error) {
    next(error);
  }
});

creditRouter.post(
  '/simulacoes',
  allowRoles('CLIENTE'),
  async (req, res, next) => {
    try {
      const input = simulationSchema.parse(req.body);
      const modality = await getActiveModality(input.modalidadeId);
      const simulation = simulateModalityCredit(
        modality,
        input.valorCentavos,
        input.prazo,
        input.rendaMensalCentavos,
      );
      const response: Record<string, unknown> = {
        modalidade: modality.codigo,
        valorCentavos: input.valorCentavos,
        prazo: input.prazo,
        taxaMensalPercentual: modality.monthlyRate,
        parcelaCentavos: simulation.installmentCents,
        custoTotalCentavos: simulation.totalCents,
        totalJurosCentavos: simulation.interestCents,
      };

      if (simulation.commitment) {
        response.comprometimentoPercentual = simulation.commitment.percentage;
        response.excedeLimiteComprometimento = simulation.commitment.exceedsLimit;
      }
      res.json(response);
    } catch (error) {
      next(error);
    }
  },
);

creditRouter.post(
  '/solicitacoes',
  allowRoles('CLIENTE'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const input = requestSchema.parse(req.body);
      const modality = await getActiveModality(input.modalidadeId);
      const simulation = simulateModalityCredit(
        modality,
        input.valorSolicitadoCentavos,
        input.prazo,
        input.rendaMensalCentavos,
      );
      const created = await AppDataSource.transaction(async (manager) => {
        const request = await manager.getRepository(CreditRequestEntity).save(
          manager.getRepository(CreditRequestEntity).create({
            clientId: req.user!.id,
            modalityId: modality.id,
            requestedCents: String(input.valorSolicitadoCentavos),
            prazo: input.prazo,
            finalidade: input.finalidade,
            monthlyIncomeCents: String(input.rendaMensalCentavos),
            simulatedRate: modality.monthlyRate,
            simulatedInstallmentCents: String(simulation.installmentCents),
            simulatedTotalCents: String(simulation.totalCents),
            commitmentExceeded: simulation.commitment!.exceedsLimit,
            status: 'SOLICITADA',
            versao: 1,
          }),
        );
        await manager.getRepository(StatusHistoryEntity).insert({
          requestId: request.id,
          previousStatus: null,
          newStatus: 'SOLICITADA',
          userId: req.user!.id,
          observacao: null,
        });
        return request;
      });

      res.status(201).json({
        id: created.id,
        status: created.status,
        modalidadeId: created.modalityId,
        valorSolicitadoCentavos: Number(created.requestedCents),
        prazo: created.prazo,
        taxaMensalPercentual: created.simulatedRate,
        parcelaSimuladaCentavos: Number(created.simulatedInstallmentCents),
        custoTotalSimuladoCentavos: Number(created.simulatedTotalCents),
        comprometimentoExcedido: created.commitmentExceeded,
        criadoEm: created.createdAt,
      });
    } catch (error) {
      next(error);
    }
  },
);

creditRouter.get('/solicitacoes', async (req: AuthenticatedRequest, res, next) => {
  try {
    const page = z.coerce.number().int().min(1).default(1).parse(req.query.page);
    const limit = z.coerce.number().int().min(1).max(100).default(20).parse(req.query.limit);
    const sort = z.enum(['criadoEm', '-criadoEm']).default('-criadoEm').parse(req.query.sort);
    const repository = AppDataSource.getRepository(CreditRequestEntity);
    const query = repository.createQueryBuilder('request')
      .innerJoin(CreditModalityEntity, 'modality', 'modality.id = request.modalityId')
      .orderBy('request.createdAt', sort === 'criadoEm' ? 'ASC' : 'DESC')
      .skip((page - 1) * limit)
      .take(limit);
    if (req.user!.role === 'CLIENTE') query.where('request.clientId = :clientId', { clientId: req.user!.id });
    if (req.user!.role === 'ANALISTA') {
      const status = req.query.status ? statusSchema.parse(req.query.status) : undefined;
      if (status) query.andWhere('request.status = :status', { status });
      if (req.query.modalidade) {
        const modality = z.string().trim().min(1).max(30).parse(req.query.modalidade);
        query.andWhere('modality.codigo = :modality', { modality });
      }
      if (req.query.nivelRisco) {
        const risk = z.enum(['BAIXO', 'MEDIO', 'ALTO']).parse(req.query.nivelRisco);
        query.andWhere('request.riskLevel = :risk', { risk });
      }
      if (req.query.valorMin !== undefined) {
        const minimum = z.coerce.number().int().min(0).safe().parse(req.query.valorMin);
        query.andWhere('request.requestedCents >= :minimum', { minimum });
      }
      if (req.query.valorMax !== undefined) {
        const maximum = z.coerce.number().int().min(0).safe().parse(req.query.valorMax);
        query.andWhere('request.requestedCents <= :maximum', { maximum });
      }
      if (req.query.responsavelId !== undefined) {
        const assigneeId = z.uuid().parse(req.query.responsavelId);
        query.andWhere('request.assigneeId = :assigneeId', { assigneeId });
      }
      if (req.query.comprometimentoExcedido !== undefined) {
        const exceeded = z.enum(['true', 'false']).parse(req.query.comprometimentoExcedido) === 'true';
        query.andWhere('request.commitmentExceeded = :exceeded', { exceeded });
      }
    }

    let [requests, total] = await query.getManyAndCount();
    let listChanged = false;
    for (const request of requests) {
      if (request.status === 'APROVADA') {
        listChanged = (await expireProposalForRequest(AppDataSource, request.id, clock)) || listChanged;
      }
    }
    if (listChanged) {
      [requests, total] = await query.getManyAndCount();
    }
    const clientIds = [...new Set(requests.map((request) => request.clientId))];
    const clients = clientIds.length
    ? await AppDataSource.getRepository(UserEntity).find({ where: { id: In(clientIds) } })
      : [];
    const clientsById = new Map(clients.map((client) => [client.id, client]));
    res.json({
      dados: requests.map((request) => ({
        id: request.id,
        cliente: clientsById.has(request.clientId)
          ? {
            nome: clientsById.get(request.clientId)!.nome,
            cpf: maskCpf(clientsById.get(request.clientId)!.cpf),
          }
          : undefined,
        modalidadeId: request.modalityId,
        valorSolicitadoCentavos: Number(request.requestedCents),
        prazo: request.prazo,
        status: request.status,
        nivelRisco: request.riskLevel,
        responsavelId: request.assigneeId,
        comprometimentoExcedido: request.commitmentExceeded,
        criadoEm: request.createdAt,
      })),
      paginacao: { page, limit, total },
    });
  } catch (error) {
    next(error);
  }
});

creditRouter.get('/solicitacoes/:id', async (req: AuthenticatedRequest, res, next) => {
  try {
    const requestId = z.uuid().parse(req.params.id);
    let request = await findAccessibleRequest(
      requestId,
      req.user!.id,
      req.user!.role === 'ANALISTA',
    );
    if (request.status === 'APROVADA') {
      await expireProposalForRequest(AppDataSource, request.id, clock);
      request = await findAccessibleRequest(requestId, req.user!.id, req.user!.role === 'ANALISTA');
    }
    const [client, modality, proposal, documents, pending, auditEvents] = await Promise.all([
      AppDataSource.getRepository(UserEntity).findOneBy({ id: request.clientId }),
      AppDataSource.getRepository(CreditModalityEntity).findOneBy({ id: request.modalityId }),
      AppDataSource.getRepository(ProposalEntity).findOneBy({ requestId: request.id }),
      AppDataSource.getRepository(DocumentEntity).find({
        where: { requestId: request.id },
        order: { createdAt: 'ASC' },
      }),
      AppDataSource.getRepository(PendingEntity).find({
        where: { requestId: request.id },
        order: { createdAt: 'DESC' },
        take: 1,
      }),
      req.user!.role === 'ANALISTA'
        ? AppDataSource.getRepository(AuditEventEntity).find({
          where: { requestId: request.id },
          order: { createdAt: 'ASC' },
        })
        : Promise.resolve([]),
    ]);
    res.json({
      id: request.id,
      cliente: client ? { nome: client.nome, cpf: maskCpf(client.cpf) } : null,
      modalidade: modality?.codigo,
      valorSolicitadoCentavos: Number(request.requestedCents),
      prazo: request.prazo,
      finalidade: request.finalidade,
      rendaMensalCentavos: Number(request.monthlyIncomeCents),
      taxaMensalSimulada: request.simulatedRate,
      parcelaSimuladaCentavos: Number(request.simulatedInstallmentCents),
      custoTotalSimuladoCentavos: Number(request.simulatedTotalCents),
      comprometimentoExcedido: request.commitmentExceeded,
      status: request.status,
      nivelRisco: request.riskLevel,
      responsavelId: request.assigneeId,
      motivoReprovacao: request.rejectionReason,
      proposta: proposal ? {
        id: proposal.id,
        valorAprovadoCentavos: Number(proposal.approvedCents),
        taxaMensalPercentual: proposal.monthlyRate,
        parcelas: proposal.installments,
        parcelaCentavos: Number(proposal.installmentCents),
        custoTotalCentavos: Number(proposal.totalCents),
        comprometimentoExcedido: proposal.commitmentExceeded,
        validaAte: proposal.validUntil,
      } : null,
      documentos: documents.map((document) => ({
        id: document.id,
        tipo: document.tipo,
        nomeOriginal: document.originalName,
        mimeType: document.mimeType,
        tamanhoBytes: document.sizeBytes,
        enviadoEm: document.createdAt,
      })),
      pendenciaAtual: pending[0] ? {
        id: pending[0].id,
        descricao: pending[0].descricao,
        tiposDocumentos: pending[0].documentTypes,
        criadaEm: pending[0].createdAt,
        respondidaEm: pending[0].answeredAt,
      } : null,
      eventosAuditoria: auditEvents.map((event) => ({
        tipo: event.tipo,
        valorAnterior: event.previousValue,
        valorNovo: event.newValue,
        usuarioId: event.userId,
        criadoEm: event.createdAt,
      })),
      versao: request.versao,
      criadoEm: request.createdAt,
      atualizadoEm: request.updatedAt,
    });
  } catch (error) {
    next(error);
  }
});

creditRouter.get('/solicitacoes/:id/historico', async (req: AuthenticatedRequest, res, next) => {
  try {
    const requestId = z.uuid().parse(req.params.id);
    let request = await findAccessibleRequest(
      requestId,
      req.user!.id,
      req.user!.role === 'ANALISTA',
    );
    if (request.status === 'APROVADA') {
      await expireProposalForRequest(AppDataSource, request.id, clock);
      request = await findAccessibleRequest(requestId, req.user!.id, req.user!.role === 'ANALISTA');
    }
    const history = await AppDataSource.getRepository(StatusHistoryEntity).find({
      where: { requestId: request.id },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    res.json(history.map((entry) => ({
      statusAnterior: entry.previousStatus,
      statusNovo: entry.newStatus,
      usuarioId: entry.userId,
      observacao: entry.observacao,
      criadoEm: entry.createdAt,
    })));
  } catch (error) {
    next(error);
  }
});

creditRouter.post(
  '/solicitacoes/:id/cancelamento',
  allowRoles('CLIENTE'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { observacao } = z.object({
        observacao: z.string().trim().min(1).max(2000),
      }).parse(req.body);
      const requestId = z.uuid().parse(req.params.id);
      await AppDataSource.transaction(async (manager) => {
        const request = await manager.getRepository(CreditRequestEntity).findOne({
          where: { id: requestId, clientId: req.user!.id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!request) throw new HttpError(404, 'NAO_ENCONTRADO', 'Solicitação não encontrada.');
        try {
          assertTransition(request.status, 'CANCELADA');
        } catch {
          throw new HttpError(409, 'TRANSICAO_INVALIDA', `Não é possível cancelar uma solicitação ${request.status}.`);
        }
        await transitionRequest(manager, request, 'CANCELADA', req.user!.id, observacao);
      });
      res.json({ id: requestId, status: 'CANCELADA' });
    } catch (error) {
      next(error);
    }
  },
);
