import type { DataSource } from 'typeorm';
import type { Clock } from '../../application/clock.js';
import { expireApprovedProposals } from '../database/proposal-expiration.js';

const expirationIntervalMilliseconds = 5 * 60 * 1000;

export function startProposalExpirationScheduler(
  dataSource: DataSource,
  clock: Clock,
): NodeJS.Timeout {
  const run = async () => {
    try {
      const expiredCount = await expireApprovedProposals(dataSource, clock);
      if (expiredCount > 0) {
        console.log(JSON.stringify({
          level: 'info',
          event: 'proposals_expired',
          count: expiredCount,
        }));
      }
    } catch (error) {
      console.error(JSON.stringify({
        level: 'error',
        event: 'proposal_expiration_failed',
        errorType: error instanceof Error ? error.name : 'UnknownError',
      }));
    }
  };

  void run();
  const timer = setInterval(() => void run(), expirationIntervalMilliseconds);
  timer.unref();
  return timer;
}
