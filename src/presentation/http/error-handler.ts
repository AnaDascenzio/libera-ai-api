import type { ErrorRequestHandler } from 'express';
import { MulterError } from 'multer';
import { BusinessRuleError } from '../../application/errors.js';
import { InvalidTransitionError } from '../../domain/credit.js';
import { ConcurrencyConflictError } from '../../infrastructure/database/transition-request.js';
import { HttpError } from './errors.js';

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof HttpError) {
    res.status(error.statusCode).json({
      codigo: error.code,
      mensagem: error.message,
      detalhes: [],
    });
    return;
  }

  if (error instanceof BusinessRuleError) {
    res.status(error.statusCode).json({
      codigo: error.code,
      mensagem: error.message,
      detalhes: [],
    });
    return;
  }

  if (error instanceof InvalidTransitionError) {
    res.status(409).json({
      codigo: 'TRANSICAO_INVALIDA',
      mensagem: error.message,
      detalhes: [],
    });
    return;
  }

  if (error instanceof ConcurrencyConflictError) {
    res.status(409).json({
      codigo: 'CONFLITO_CONCORRENCIA',
      mensagem: error.message,
      detalhes: [],
    });
    return;
  }

  if (error instanceof MulterError) {
    const tooLarge = error.code === 'LIMIT_FILE_SIZE';
    res.status(tooLarge ? 413 : 400).json({
      codigo: tooLarge ? 'ARQUIVO_MUITO_GRANDE' : 'VALIDACAO',
      mensagem: tooLarge ? 'O arquivo excede o limite de 5 MB.' : 'Upload inválido.',
      detalhes: [],
    });
    return;
  }

  if (error?.name === 'ZodError') {
    res.status(400).json({
      codigo: 'VALIDACAO',
      mensagem: 'Os dados enviados são inválidos.',
      detalhes: error.issues?.map((issue: { path: PropertyKey[]; message: string }) => ({
        campo: issue.path.join('.'),
        mensagem: issue.message,
      })) ?? [],
    });
    return;
  }

  if (error instanceof SyntaxError && 'body' in error) {
    res.status(400).json({
      codigo: 'VALIDACAO',
      mensagem: 'O corpo JSON está malformado.',
      detalhes: [],
    });
    return;
  }

  if (error?.type === 'entity.too.large') {
    res.status(413).json({
      codigo: 'VALIDACAO',
      mensagem: 'O corpo da requisição excede o limite permitido.',
      detalhes: [],
    });
    return;
  }

  const databaseError = error as {
    code?: string;
    constraint?: string;
    driverError?: { code?: string; constraint?: string };
  };
  if (databaseError?.code === '23505' || databaseError?.driverError?.code === '23505') {
    const field = String(databaseError.constraint ?? databaseError.driverError?.constraint ?? '');
    const code = field.includes('cpf')
      ? 'CPF_DUPLICADO'
      : field.includes('email')
        ? 'EMAIL_DUPLICADO'
        : 'CONFLITO_CONCORRENCIA';
    const message = code === 'CPF_DUPLICADO'
      ? 'CPF já cadastrado.'
      : code === 'EMAIL_DUPLICADO'
        ? 'E-mail já cadastrado.'
        : 'O recurso foi alterado por uma operação concorrente.';
    res.status(409).json({ codigo: code, mensagem: message, detalhes: [] });
    return;
  }

  console.error(JSON.stringify({
    level: 'error',
    event: 'request_failed',
    requestId: res.locals.requestId,
    errorType: error instanceof Error ? error.name : 'UnknownError',
  }));
  res.status(500).json({
    codigo: 'ERRO_INTERNO',
    mensagem: 'Ocorreu um erro interno.',
    detalhes: [],
  });
};
