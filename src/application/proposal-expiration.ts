export const PROPOSAL_VALIDITY_DAYS = 7;
const dayInMilliseconds = 24 * 60 * 60 * 1000;

export function proposalExpiresAt(approvedAt: Date): Date {
  return new Date(approvedAt.getTime() + PROPOSAL_VALIDITY_DAYS * dayInMilliseconds);
}

export function isProposalExpired(validUntil: Date, now: Date): boolean {
  return now.getTime() > validUntil.getTime();
}
