import { Router } from 'express';
import { IsNull } from 'typeorm';
import { z } from 'zod';
import { calculateApprovedProposal } from '../../application/approve-credit.js';
import { SystemClock } from '../../application/clock.js';
import { BusinessRuleError, ProposalExpiredError } from '../../application/errors.js';
import { isProposalExpired, proposalExpiresAt } from '../../application/proposal-expiration.js';
import { assertTransition } from '../../domain/credit.js';
import { AppDataSource } from '../../infrastructure/database/data-source.js';
import {
  AuditEventEntity,
  CommentEntity,
  CreditModalityEntity,
  CreditRequestEntity,
  DocumentEntity,
  PendingEntity,
  ProposalEntity,
  StatusHistoryEntity,
  UserEntity,
} from '../../infrastructure/database/entities.js';
import { expireProposalIfNeeded } from '../../infrastructure/database/proposal-expiration.js';
import { transitionRequest } from '../../infrastructure/database/transition-request.js';
import { updateRequestFields } from '../../infrastructure/database/update-request.js';
import type { AuthenticatedRequest } from './auth.middleware.js';
import { allowRoles, authenticate } from './auth.middleware.js';
import { HttpError } from './errors.js';
import { getAccessibleRequest, requireOpenRequest, requireResponsible } from './request-access.js';

export const workflowRouter = Router();
workflowRouter.use(authenticate);
const clock = new SystemClock();
const expirationObservation = 'Proposta expirada sem aceite em 7 dias';

const requestIdSchema = z.uuid();

workflowRouter.get('/analistas', allowRoles('ANALISTA'), async (_req, res, next) => {
  try {
    const analysts = await AppDataSource.getRepository(UserEntity).find({
      where: { perfil: 'ANALISTA', ativo: true },
      order: { nome: 'ASC' },
      select: { id: true, nome: true, email: true },
    });
    res.json(analysts);
  } catch (error) {
    next(error);
  }
});

workflowRouter.patch(
  '/solicitacoes/:id/risco',
  allowRoles('ANALISTA'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const requestId = requestIdSchema.parse(req.params.id);
      const { nivelRisco } = z.object({
        nivelRisco: z.enum(['BAIXO', 'MEDIO', 'ALTO']),
      }).parse(req.body);

      const request = await AppDataSource.transaction(async (manager) => {
        const current = await getAccessibleRequest(manager, requestId, req.user!, true);
        requireOpenRequest(current);
        const previousValue = current.riskLevel;
        if (previousValue !== nivelRisco) {
          await updateRequestFields(manager, current, { riskLevel: nivelRisco });
          await manager.getRepository(AuditEventEntity).insert({
            requestId: current.id,
            tipo: 'RISCO_ALTERADO',
            previousValue,
            newValue: nivelRisco,
            userId: req.user!.id,
          });
        }
        return current;
      });
      res.json({ id: request.id, nivelRisco: request.riskLevel });
    } catch (error) {
      next(error);
    }
  },
);

workflowRouter.put(
  '/solicitacoes/:id/responsavel',
  allowRoles('ANALISTA'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const requestId = requestIdSchema.parse(req.params.id);
      const { responsavelId } = z.object({ responsavelId: z.uuid() }).parse(req.body);
      const request = await AppDataSource.transaction(async (manager) => {
        const current = await getAccessibleRequest(manager, requestId, req.user!, true);
        requireOpenRequest(current);
        const analyst = await manager.getRepository(UserEntity).findOneBy({
          id: responsavelId,
          perfil: 'ANALISTA',
          ativo: true,
        });
        if (!analyst) {
          throw new BusinessRuleError('RESPONSAVEL_OBRIGATORIO', 'Analista responsável não encontrado ou inativo.');
        }
        const previousValue = current.assigneeId;
        if (previousValue !== analyst.id) {
          await updateRequestFields(manager, current, { assigneeId: analyst.id });
          await manager.getRepository(AuditEventEntity).insert({
            requestId: current.id,
            tipo: 'RESPONSAVEL_ALTERADO',
            previousValue,
            newValue: analyst.id,
            userId: req.user!.id,
          });
        }
        return current;
      });
      res.json({ id: request.id, responsavelId: request.assigneeId });
    } catch (error) {
      next(error);
    }
  },
);

workflowRouter.post(
  '/solicitacoes/:id/analise',
  allowRoles('ANALISTA'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const requestId = requestIdSchema.parse(req.params.id);
      const observacao = z.object({
        observacao: z.string().trim().max(2000).optional(),
      }).parse(req.body ?? {}).observacao ?? null;
      const request = await AppDataSource.transaction(async (manager) => {
        const current = await getAccessibleRequest(manager, requestId, req.user!, true);
        assertTransition(current.status, 'EM_ANALISE');
        if (!current.assigneeId) {
          await updateRequestFields(manager, current, { assigneeId: req.user!.id });
          await manager.getRepository(AuditEventEntity).insert({
            requestId: current.id,
            tipo: 'RESPONSAVEL_ALTERADO',
            previousValue: null,
            newValue: req.user!.id,
            userId: req.user!.id,
          });
        } else {
          const responsible = await manager.getRepository(UserEntity).findOneBy({
            id: current.assigneeId,
            perfil: 'ANALISTA',
            ativo: true,
          });
          if (!responsible) {
            throw new BusinessRuleError(
              'RESPONSAVEL_OBRIGATORIO',
              'A solicitação deve ser atribuída a um analista ativo.',
            );
          }
        }
        await transitionRequest(manager, current, 'EM_ANALISE', req.user!.id, observacao);
        return current;
      });
      res.json({ id: request.id, status: request.status, responsavelId: request.assigneeId });
    } catch (error) {
      next(error);
    }
  },
);

workflowRouter.post(
  '/solicitacoes/:id/pendencias',
  allowRoles('ANALISTA'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const requestId = requestIdSchema.parse(req.params.id);
      const input = z.object({
        descricao: z.string().trim().min(1).max(2000),
        tiposDocumentos: z.array(z.enum([
          'DOCUMENTO_IDENTIDADE',
          'COMPROVANTE_RENDA',
          'COMPLEMENTAR',
        ])).default([]),
      }).parse(req.body);
      const result = await AppDataSource.transaction(async (manager) => {
        const request = await getAccessibleRequest(manager, requestId, req.user!, true);
        if (request.status !== 'EM_ANALISE') {
          assertTransition(request.status, 'PENDENTE_DOCUMENTACAO');
        }
        requireResponsible(request, req.user!.id);
        const pending = await manager.getRepository(PendingEntity).save({
          requestId: request.id,
          descricao: input.descricao,
          documentTypes: input.tiposDocumentos,
          createdBy: req.user!.id,
          answeredAt: null,
        });
        await transitionRequest(
          manager,
          request,
          'PENDENTE_DOCUMENTACAO',
          req.user!.id,
          input.descricao,
        );
        return { request, pending };
      });
      res.json({
        id: result.request.id,
        status: result.request.status,
        pendencia: {
          id: result.pending.id,
          descricao: result.pending.descricao,
          tiposDocumentos: result.pending.documentTypes,
          criadaEm: result.pending.createdAt,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

workflowRouter.post(
  '/solicitacoes/:id/pendencias/resposta',
  allowRoles('CLIENTE'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const requestId = requestIdSchema.parse(req.params.id);
      const result = await AppDataSource.transaction(async (manager) => {
        const request = await getAccessibleRequest(manager, requestId, req.user!, true);
        if (request.status !== 'PENDENTE_DOCUMENTACAO') {
          throw new HttpError(409, 'TRANSICAO_INVALIDA', 'A solicitação não possui pendência aberta.');
        }
        const pending = await manager.getRepository(PendingEntity).findOne({
          where: { requestId: request.id, answeredAt: IsNull() },
          order: { createdAt: 'DESC' },
        });
        if (!pending) {
          throw new HttpError(409, 'TRANSICAO_INVALIDA', 'Não há pendência aguardando resposta.');
        }
        const [document, comment] = await Promise.all([
          manager.getRepository(DocumentEntity).findOne({
            where: { requestId: request.id, uploadedBy: req.user!.id },
            order: { createdAt: 'DESC' },
          }),
          manager.getRepository(CommentEntity).findOne({
            where: { requestId: request.id, authorId: req.user!.id, interno: false },
            order: { createdAt: 'DESC' },
          }),
        ]);
        if ((!document || document.createdAt <= pending.createdAt)
          && (!comment || comment.createdAt <= pending.createdAt)) {
          throw new BusinessRuleError(
            'RESPOSTA_PENDENCIA_OBRIGATORIA',
            'Envie um documento ou comentário público antes de responder à pendência.',
          );
        }
        pending.answeredAt = clock.now();
        await manager.getRepository(PendingEntity).update({ id: pending.id }, {
          answeredAt: pending.answeredAt,
        });
        await transitionRequest(manager, request, 'EM_ANALISE', req.user!.id, null);
        return request;
      });
      res.json({ id: result.id, status: result.status });
    } catch (error) {
      next(error);
    }
  },
);

workflowRouter.post(
  '/solicitacoes/:id/aprovacao',
  allowRoles('ANALISTA'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const requestId = requestIdSchema.parse(req.params.id);
      const input = z.object({
        valorAprovadoCentavos: z.number().int().positive().safe(),
        taxaMensalPercentual: z.string().regex(/^\d{1,3}(?:\.\d{1,4})?$/),
        parcelas: z.number().int().positive(),
        observacao: z.string().trim().max(2000).optional(),
      }).parse(req.body);

      const result = await AppDataSource.transaction(async (manager) => {
        const request = await getAccessibleRequest(manager, requestId, req.user!, true);
        if (request.status !== 'EM_ANALISE') assertTransition(request.status, 'APROVADA');
        requireResponsible(request, req.user!.id);
        if (!request.riskLevel) {
          throw new BusinessRuleError('RISCO_NAO_CLASSIFICADO', 'Classifique o risco antes de aprovar.');
        }

        const [modality, documents] = await Promise.all([
          manager.getRepository(CreditModalityEntity).findOneBy({ id: request.modalityId }),
          manager.getRepository(DocumentEntity).find({
            where: { requestId: request.id },
            select: { tipo: true },
          }),
        ]);
        if (!modality) throw new HttpError(404, 'NAO_ENCONTRADO', 'Modalidade não encontrada.');
        const types = new Set(documents.map((document) => document.tipo));
        if (!types.has('DOCUMENTO_IDENTIDADE') || !types.has('COMPROVANTE_RENDA')) {
          throw new BusinessRuleError(
            'DOCUMENTOS_OBRIGATORIOS_AUSENTES',
            'Anexe documento de identidade e comprovante de renda antes da aprovação.',
          );
        }

        const approved = calculateApprovedProposal({
          requestedCents: Number(request.requestedCents),
          approvedCents: input.valorAprovadoCentavos,
          minimumCents: Number(modality.minimumCents),
          maximumCents: Number(modality.maximumCents),
          monthlyIncomeCents: Number(request.monthlyIncomeCents),
          monthlyRatePercent: input.taxaMensalPercentual,
          installments: input.parcelas,
          maximumTerm: modality.maximumTerm,
          observation: input.observacao,
        });
        const approvedAt = clock.now();
        const proposal = await manager.getRepository(ProposalEntity).save({
          requestId: request.id,
          approvedCents: String(input.valorAprovadoCentavos),
          monthlyRate: input.taxaMensalPercentual,
          installments: input.parcelas,
          installmentCents: String(approved.installmentCents),
          totalCents: String(approved.totalCents),
          commitmentExceeded: approved.commitmentExceeded,
          validUntil: proposalExpiresAt(approvedAt),
          createdBy: req.user!.id,
        });
        await transitionRequest(manager, request, 'APROVADA', req.user!.id, input.observacao ?? null);
        return { request, proposal };
      });
      res.json({
        id: result.request.id,
        status: result.request.status,
        proposta: {
          id: result.proposal.id,
          valorAprovadoCentavos: Number(result.proposal.approvedCents),
          taxaMensalPercentual: result.proposal.monthlyRate,
          parcelas: result.proposal.installments,
          parcelaCentavos: Number(result.proposal.installmentCents),
          custoTotalCentavos: Number(result.proposal.totalCents),
          comprometimentoExcedido: result.proposal.commitmentExceeded,
          validaAte: result.proposal.validUntil,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

workflowRouter.post(
  '/solicitacoes/:id/reprovacao',
  allowRoles('ANALISTA'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const requestId = requestIdSchema.parse(req.params.id);
      const { motivo } = z.object({
        motivo: z.string().trim().min(1).max(2000),
      }).parse(req.body);
      const request = await AppDataSource.transaction(async (manager) => {
        const current = await getAccessibleRequest(manager, requestId, req.user!, true);
        if (current.status !== 'EM_ANALISE') assertTransition(current.status, 'REPROVADA');
        requireResponsible(current, req.user!.id);
        if (!current.riskLevel) {
          throw new BusinessRuleError('RISCO_NAO_CLASSIFICADO', 'Classifique o risco antes de reprovar.');
        }
        await transitionRequest(
          manager,
          current,
          'REPROVADA',
          req.user!.id,
          motivo,
          { rejectionReason: motivo },
        );
        return current;
      });
      res.json({ id: request.id, status: request.status });
    } catch (error) {
      next(error);
    }
  },
);

workflowRouter.post(
  '/solicitacoes/:id/proposta/aceite',
  allowRoles('CLIENTE'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const requestId = requestIdSchema.parse(req.params.id);
      const result = await AppDataSource.transaction(async (manager) => {
        const request = await getAccessibleRequest(manager, requestId, req.user!, true);
        if (request.status === 'CANCELADA') {
          const expiredProposal = await manager.getRepository(ProposalEntity).findOneBy({
            requestId: request.id,
          });
          if (expiredProposal && isProposalExpired(expiredProposal.validUntil, clock.now())) {
            const systemExpiration = await manager.getRepository(StatusHistoryEntity).findOneBy({
              requestId: request.id,
              newStatus: 'CANCELADA',
              observacao: expirationObservation,
            });
            if (systemExpiration) {
              const actor = await manager.getRepository(UserEntity).findOneBy({
                id: systemExpiration.userId,
                perfil: 'SISTEMA',
              });
              if (actor) return { request, expired: true };
            }
          }
          assertTransition(request.status, 'CONTRATADA');
        }
        if (request.status !== 'APROVADA') assertTransition(request.status, 'CONTRATADA');
        const proposal = await manager.getRepository(ProposalEntity).findOneBy({
          requestId: request.id,
        });
        if (!proposal) throw new HttpError(404, 'NAO_ENCONTRADO', 'Proposta não encontrada.');
        if (await expireProposalIfNeeded(manager, request, clock)) {
          return { request, expired: true };
        }
        await transitionRequest(manager, request, 'CONTRATADA', req.user!.id, null);
        return { request, expired: false };
      });
      if (result.expired) throw new ProposalExpiredError();
      res.json({ id: result.request.id, status: result.request.status });
    } catch (error) {
      next(error);
    }
  },
);

workflowRouter.post(
  '/solicitacoes/:id/proposta/recusa',
  allowRoles('CLIENTE'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const requestId = requestIdSchema.parse(req.params.id);
      const { observacao } = z.object({
        observacao: z.string().trim().min(1).max(2000),
      }).parse(req.body);
      const request = await AppDataSource.transaction(async (manager) => {
        const current = await getAccessibleRequest(manager, requestId, req.user!, true);
        if (current.status !== 'APROVADA') {
          throw new HttpError(409, 'TRANSICAO_INVALIDA', 'A recusa exige uma proposta em status APROVADA.');
        }
        const proposal = await manager.getRepository(ProposalEntity).findOneBy({
          requestId: current.id,
        });
        if (!proposal) throw new HttpError(404, 'NAO_ENCONTRADO', 'Proposta não encontrada.');
        await transitionRequest(manager, current, 'CANCELADA', req.user!.id, observacao);
        return current;
      });
      res.json({ id: request.id, status: request.status });
    } catch (error) {
      next(error);
    }
  },
);
