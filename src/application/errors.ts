export class BusinessRuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode = 422,
  ) {
    super(message);
    this.name = 'BusinessRuleError';
  }
}

export class ProposalExpiredError extends BusinessRuleError {
  constructor() {
    super('PROPOSTA_EXPIRADA', 'A validade da proposta expirou.', 409);
    this.name = 'ProposalExpiredError';
  }
}
