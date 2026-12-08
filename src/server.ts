import { app } from './app.js';
import { SystemClock } from './application/clock.js';
import { AppDataSource } from './infrastructure/database/data-source.js';
import { startProposalExpirationScheduler } from './infrastructure/scheduler/proposal-expiration-scheduler.js';

const port = Number(process.env.PORT ?? 3000);

try {
  if (!Number.isSafeInteger(port) || port <= 0 || port > 65535) {
    throw new Error('PORT deve ser uma porta TCP válida.');
  }
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL não foi configurada.');
  }
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET deve conter pelo menos 32 caracteres.');
  }
  await AppDataSource.initialize();
  const expirationScheduler = startProposalExpirationScheduler(AppDataSource, new SystemClock());
  const server = app.listen(port, () => {
    console.log(JSON.stringify({ level: 'info', event: 'server_started', port }));
  });

  const shutdown = async () => {
    clearInterval(expirationScheduler);
    server.close(async () => {
      await AppDataSource.destroy();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} catch (error) {
  console.error(JSON.stringify({
    level: 'error',
    event: 'startup_failed',
    message: error instanceof Error ? error.message : 'Unexpected startup error',
  }));
  process.exitCode = 1;
}
