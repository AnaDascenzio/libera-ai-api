import { createHash, randomUUID } from 'node:crypto';
import { Router } from 'express';
import { fileTypeFromBuffer } from 'file-type';
import multer from 'multer';
import { z } from 'zod';
import { AppDataSource } from '../../infrastructure/database/data-source.js';
import { DocumentEntity } from '../../infrastructure/database/entities.js';
import { fileStorage } from '../../infrastructure/storage/storage.js';
import type { AuthenticatedRequest } from './auth.middleware.js';
import { allowRoles, authenticate } from './auth.middleware.js';
import { getAccessibleRequest } from './request-access.js';
import { HttpError } from './errors.js';

export const documentRouter = Router();
documentRouter.use(authenticate, allowRoles('CLIENTE', 'ANALISTA'));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});
const acceptedMimeTypes = new Map([
  ['application/pdf', 'pdf'],
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
]);

documentRouter.post(
  '/solicitacoes/:id/documentos',
  allowRoles('CLIENTE'),
  upload.single('arquivo'),
  async (req: AuthenticatedRequest, res, next) => {
    let storageKey: string | undefined;
    try {
      const requestId = z.uuid().parse(req.params.id);
      const tipo = z.enum([
        'DOCUMENTO_IDENTIDADE',
        'COMPROVANTE_RENDA',
        'COMPLEMENTAR',
      ]).parse(req.body.tipo);
      if (!req.file) throw new HttpError(400, 'VALIDACAO', 'O arquivo é obrigatório.');

      const detectedType = await fileTypeFromBuffer(req.file.buffer);
      const extension = detectedType ? acceptedMimeTypes.get(detectedType.mime) : undefined;
      if (!detectedType || !extension) {
        throw new HttpError(415, 'TIPO_ARQUIVO_INVALIDO', 'Formato permitido: PDF, JPG ou PNG.');
      }

      const request = await AppDataSource.transaction(async (manager) => {
        const creditRequest = await getAccessibleRequest(manager, requestId, req.user!, true);
        if (!['SOLICITADA', 'EM_ANALISE', 'PENDENTE_DOCUMENTACAO'].includes(creditRequest.status)) {
          throw new HttpError(409, 'TRANSICAO_INVALIDA', 'Não é permitido anexar documento neste status.');
        }

        const generatedKey = `${randomUUID()}.${extension}`;
        storageKey = generatedKey;
        const originalName = req.file!.originalname
          .split(/[\\/]/)
          .pop()!
          .replace(/[\u0000-\u001f\u007f]/g, '')
          .slice(0, 255);
        if (!originalName) throw new HttpError(400, 'VALIDACAO', 'Nome de arquivo inválido.');
        await fileStorage.put(generatedKey, req.file!.buffer, detectedType.mime);

        const saved = await manager.getRepository(DocumentEntity).save({
          requestId: creditRequest.id,
          tipo,
          originalName,
          mimeType: detectedType.mime,
          sizeBytes: req.file!.size,
          sha256: createHash('sha256').update(req.file!.buffer).digest('hex'),
          storageKey: generatedKey,
          uploadedBy: req.user!.id,
        });
        return saved;
      });

      storageKey = undefined;
      res.status(201).json({
        id: request.id,
        solicitacaoId: request.requestId,
        tipo: request.tipo,
        nomeOriginal: request.originalName,
        mimeType: request.mimeType,
        tamanhoBytes: request.sizeBytes,
        sha256: request.sha256,
        enviadoEm: request.createdAt,
      });
    } catch (error) {
      if (storageKey) {
        try {
          await fileStorage.delete(storageKey);
        } catch (cleanupError) {
          console.error(JSON.stringify({
            level: 'error',
            event: 'orphan_document_cleanup_failed',
            requestId: res.locals.requestId,
            errorType: cleanupError instanceof Error ? cleanupError.name : 'UnknownError',
          }));
        }
      }
      next(error);
    }
  },
);

documentRouter.get('/solicitacoes/:id/documentos', async (req: AuthenticatedRequest, res, next) => {
  try {
    const requestId = z.uuid().parse(req.params.id);
    const request = await getAccessibleRequest(AppDataSource.manager, requestId, req.user!);
    const documents = await AppDataSource.getRepository(DocumentEntity).find({
      where: { requestId: request.id },
      order: { createdAt: 'ASC' },
    });
    res.json(documents.map((document) => ({
      id: document.id,
      tipo: document.tipo,
      nomeOriginal: document.originalName,
      mimeType: document.mimeType,
      tamanhoBytes: document.sizeBytes,
      sha256: document.sha256,
      enviadoPor: document.uploadedBy,
      criadoEm: document.createdAt,
    })));
  } catch (error) {
    next(error);
  }
});

documentRouter.get('/documentos/:id/download', async (req: AuthenticatedRequest, res, next) => {
  try {
    const documentId = z.uuid().parse(req.params.id);
    const document = await AppDataSource.getRepository(DocumentEntity).findOneBy({ id: documentId });
    if (!document) throw new HttpError(404, 'NAO_ENCONTRADO', 'Documento não encontrado.');
    await getAccessibleRequest(AppDataSource.manager, document.requestId, req.user!);

    const content = await fileStorage.get(document.storageKey);
    res.attachment(document.originalName);
    res.setHeader('Content-Type', document.mimeType);
    res.setHeader('Content-Length', content.byteLength);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(content);
  } catch (error) {
    next(error);
  }
});
