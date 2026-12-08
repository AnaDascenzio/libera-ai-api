import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { authRouter } from './presentation/http/auth.routes.js';
import { creditRouter } from './presentation/http/credit.routes.js';
import { errorHandler } from './presentation/http/error-handler.js';
import { openApiDocument } from './presentation/openapi.js';
import { documentRouter } from './presentation/http/document.routes.js';
import { commentRouter } from './presentation/http/comment.routes.js';
import { workflowRouter } from './presentation/http/workflow.routes.js';
import { HttpError } from './presentation/http/errors.js';
import { dashboardRouter } from './presentation/http/dashboard.routes.js';

export const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use((req, res, next) => {
  const requestId = randomUUID();
  res.setHeader('X-Request-Id', requestId);
  res.locals.requestId = requestId;
  res.on('finish', () => {
    console.log(JSON.stringify({
      level: 'info',
      event: 'request_completed',
      requestId,
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
    }));
  });
  next();
});
app.use(cors({
  origin: process.env.CORS_ORIGINS?.split(',').map((origin) => origin.trim()) ?? [],
}));
app.use(express.json({ limit: '1mb' }));

app.get('/health', async (_req, res, next) => {
  try {
    const { AppDataSource } = await import('./infrastructure/database/data-source.js');
    await AppDataSource.query('SELECT 1');
    res.status(200).json({ status: 'ok' });
  } catch (error) {
    next(error);
  }
});

app.get('/docs', (_req, res) => res.json(openApiDocument));
app.use('/api/v1/auth', authRouter);
app.use('/api/v1', creditRouter);
app.use('/api/v1', workflowRouter);
app.use('/api/v1', documentRouter);
app.use('/api/v1', commentRouter);
app.use('/api/v1', dashboardRouter);
app.use((_req, _res, next) => {
  next(new HttpError(404, 'NAO_ENCONTRADO', 'Rota não encontrada.'));
});
app.use(errorHandler);
