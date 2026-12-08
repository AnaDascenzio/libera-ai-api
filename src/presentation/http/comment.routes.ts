import { Router } from 'express';
import { z } from 'zod';
import { AppDataSource } from '../../infrastructure/database/data-source.js';
import { CommentEntity } from '../../infrastructure/database/entities.js';
import type { AuthenticatedRequest } from './auth.middleware.js';
import { allowRoles, authenticate } from './auth.middleware.js';
import { HttpError } from './errors.js';
import { getAccessibleRequest, requireOpenRequest } from './request-access.js';

export const commentRouter = Router();
commentRouter.use(authenticate, allowRoles('CLIENTE', 'ANALISTA'));

commentRouter.post('/solicitacoes/:id/comentarios', async (req: AuthenticatedRequest, res, next) => {
  try {
    const requestId = z.uuid().parse(req.params.id);
    const input = z.object({
      texto: z.string().trim().min(1).max(2000),
      interno: z.boolean().default(false),
    }).parse(req.body);
    if (input.interno && req.user!.role !== 'ANALISTA') {
      throw new HttpError(403, 'ACESSO_NEGADO', 'Somente analistas podem criar comentários internos.');
    }

    const comment = await AppDataSource.transaction(async (manager) => {
      const request = await getAccessibleRequest(manager, requestId, req.user!, true);
      requireOpenRequest(request);
      return manager.getRepository(CommentEntity).save({
        requestId: request.id,
        authorId: req.user!.id,
        texto: input.texto,
        interno: input.interno,
      });
    });
    res.status(201).json({
      id: comment.id,
      solicitacaoId: comment.requestId,
      autorId: comment.authorId,
      texto: comment.texto,
      interno: comment.interno,
      criadoEm: comment.createdAt,
    });
  } catch (error) {
    next(error);
  }
});

commentRouter.get('/solicitacoes/:id/comentarios', async (req: AuthenticatedRequest, res, next) => {
  try {
    const requestId = z.uuid().parse(req.params.id);
    const request = await getAccessibleRequest(AppDataSource.manager, requestId, req.user!);
    const comments = await AppDataSource.getRepository(CommentEntity).find({
      where: {
        requestId: request.id,
        ...(req.user!.role === 'ANALISTA' ? {} : { interno: false }),
      },
      order: { createdAt: 'ASC' },
    });
    res.json(comments.map((comment) => ({
      id: comment.id,
      autorId: comment.authorId,
      texto: comment.texto,
      interno: comment.interno,
      criadoEm: comment.createdAt,
    })));
  } catch (error) {
    next(error);
  }
});
