const idParameter = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};

const jsonBody = (
  properties: Record<string, unknown>,
  required = Object.keys(properties),
  bodyRequired = true,
) => ({
  required: bodyRequired,
  content: {
    'application/json': {
      schema: { type: 'object', properties, required, additionalProperties: false },
    },
  },
});

const requestSchemas = {
  signup: jsonBody({
    nome: { type: 'string', minLength: 2, maxLength: 120 },
    cpf: { type: 'string' },
    email: { type: 'string', format: 'email' },
    senha: { type: 'string', minLength: 8 },
  }),
  login: jsonBody({
    email: { type: 'string', format: 'email' },
    senha: { type: 'string' },
  }),
  simulation: jsonBody({
    modalidadeId: { type: 'string', format: 'uuid' },
    valorCentavos: { type: 'integer', minimum: 1 },
    prazo: { type: 'integer', minimum: 1 },
    rendaMensalCentavos: { type: 'integer', minimum: 1 },
  }, ['modalidadeId', 'valorCentavos', 'prazo']),
  creditRequest: jsonBody({
    modalidadeId: { type: 'string', format: 'uuid' },
    valorSolicitadoCentavos: { type: 'integer', minimum: 1 },
    prazo: { type: 'integer', minimum: 1 },
    finalidade: { type: 'string', minLength: 3, maxLength: 500 },
    rendaMensalCentavos: { type: 'integer', minimum: 1 },
  }),
  comment: jsonBody({
    texto: { type: 'string', minLength: 1, maxLength: 2000 },
    interno: { type: 'boolean', default: false },
  }, ['texto']),
  risk: jsonBody({ nivelRisco: { type: 'string', enum: ['BAIXO', 'MEDIO', 'ALTO'] } }),
  assignee: jsonBody({ responsavelId: { type: 'string', format: 'uuid' } }),
  analysis: jsonBody({ observacao: { type: 'string', maxLength: 2000 } }, [], false),
  pending: jsonBody({
    descricao: { type: 'string', minLength: 1, maxLength: 2000 },
    tiposDocumentos: {
      type: 'array',
      items: { type: 'string', enum: ['DOCUMENTO_IDENTIDADE', 'COMPROVANTE_RENDA', 'COMPLEMENTAR'] },
    },
  }, ['descricao']),
  approval: jsonBody({
    valorAprovadoCentavos: { type: 'integer', minimum: 1 },
    taxaMensalPercentual: { type: 'string', pattern: '^\\d{1,3}(?:\\.\\d{1,4})?$' },
    parcelas: { type: 'integer', minimum: 1 },
    observacao: { type: 'string', maxLength: 2000 },
  }, ['valorAprovadoCentavos', 'taxaMensalPercentual', 'parcelas']),
  rejection: jsonBody({ motivo: { type: 'string', minLength: 1, maxLength: 2000 } }),
  observation: jsonBody({ observacao: { type: 'string', minLength: 1, maxLength: 2000 } }),
};

function operation(
  summary: string,
  successStatus = '200',
  body?: object,
  publicOperation = false,
) {
  return {
    summary,
    ...(body ? { requestBody: body } : {}),
    ...(publicOperation ? { security: [] } : {}),
    responses: {
      [successStatus]: { description: 'Operação realizada com sucesso.' },
      default: {
        description: 'Resposta de erro no formato codigo, mensagem e detalhes.',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ApiError' },
          },
        },
      },
    },
  };
}

const idPath = (methods: Record<string, ReturnType<typeof operation>>) => ({
  parameters: [idParameter],
  ...methods,
});

export const openApiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'Libera Aí API',
    version: '1.0.0',
    description: 'API de solicitação e análise de crédito.',
  },
  servers: [{ url: '/api/v1' }],
  security: [{ bearerAuth: [] }],
  paths: {
    '/auth/cadastro': {
      post: operation('Cadastrar cliente', '201', requestSchemas.signup, true),
    },
    '/auth/login': {
      post: operation('Autenticar usuário', '200', requestSchemas.login, true),
    },
    '/auth/me': { get: operation('Consultar usuário autenticado') },
    '/modalidades': { get: operation('Listar modalidades ativas') },
    '/simulacoes': {
      post: operation('Simular crédito pela Tabela Price', '200', requestSchemas.simulation),
    },
    '/solicitacoes': {
      get: {
        ...operation('Listar solicitações com filtros e paginação'),
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['criadoEm', '-criadoEm'], default: '-criadoEm' } },
          { name: 'modalidade', in: 'query', schema: { type: 'string' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['SOLICITADA', 'EM_ANALISE', 'PENDENTE_DOCUMENTACAO', 'APROVADA', 'REPROVADA', 'CONTRATADA', 'CANCELADA'] } },
          { name: 'nivelRisco', in: 'query', schema: { type: 'string', enum: ['BAIXO', 'MEDIO', 'ALTO'] } },
          { name: 'valorMin', in: 'query', schema: { type: 'integer', minimum: 0 } },
          { name: 'valorMax', in: 'query', schema: { type: 'integer', minimum: 0 } },
          { name: 'responsavelId', in: 'query', schema: { type: 'string', format: 'uuid' } },
          { name: 'comprometimentoExcedido', in: 'query', schema: { type: 'boolean' } },
        ],
      },
      post: operation('Criar solicitação de crédito', '201', requestSchemas.creditRequest),
    },
    '/solicitacoes/{id}': idPath({
      get: operation('Consultar solicitação, proposta, documentos e pendência atual'),
    }),
    '/solicitacoes/{id}/historico': idPath({
      get: operation('Consultar histórico imutável'),
    }),
    '/solicitacoes/{id}/documentos': idPath({
      get: operation('Listar metadados dos documentos'),
      post: operation('Enviar documento privado', '201', {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              required: ['arquivo', 'tipo'],
              properties: {
                arquivo: { type: 'string', format: 'binary' },
                tipo: { type: 'string', enum: ['DOCUMENTO_IDENTIDADE', 'COMPROVANTE_RENDA', 'COMPLEMENTAR'] },
              },
            },
          },
        },
      }),
    }),
    '/documentos/{id}/download': idPath({
      get: operation('Baixar documento autorizado'),
    }),
    '/solicitacoes/{id}/comentarios': idPath({
      get: operation('Listar comentários visíveis ao perfil'),
      post: operation('Adicionar comentário público ou interno', '201', requestSchemas.comment),
    }),
    '/solicitacoes/{id}/risco': idPath({
      patch: operation('Classificar nível de risco', '200', requestSchemas.risk),
    }),
    '/solicitacoes/{id}/responsavel': idPath({
      put: operation('Atribuir analista responsável', '200', requestSchemas.assignee),
    }),
    '/analistas': { get: operation('Listar analistas ativos') },
    '/solicitacoes/{id}/analise': idPath({
      post: operation('Iniciar análise', '200', requestSchemas.analysis),
    }),
    '/solicitacoes/{id}/pendencias': idPath({
      post: operation('Solicitar documentação adicional', '200', requestSchemas.pending),
    }),
    '/solicitacoes/{id}/pendencias/resposta': idPath({
      post: operation('Responder pendência'),
    }),
    '/solicitacoes/{id}/aprovacao': idPath({
      post: operation('Aprovar com proposta', '200', requestSchemas.approval),
    }),
    '/solicitacoes/{id}/reprovacao': idPath({
      post: operation('Reprovar solicitação', '200', requestSchemas.rejection),
    }),
    '/solicitacoes/{id}/proposta/aceite': idPath({
      post: operation('Aceitar proposta'),
    }),
    '/solicitacoes/{id}/proposta/recusa': idPath({
      post: operation('Recusar proposta', '200', requestSchemas.observation),
    }),
    '/solicitacoes/{id}/cancelamento': idPath({
      post: operation('Cancelar solicitação', '200', requestSchemas.observation),
    }),
    '/dashboard/indicadores': {
      get: {
        ...operation('Consultar indicadores do analista'),
        parameters: [
          { name: 'de', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'ate', in: 'query', schema: { type: 'string', format: 'date-time' } },
        ],
      },
    },
    '/health': {
      get: {
        ...operation('Verificar API e banco', '200', undefined, true),
        servers: [{ url: '/' }],
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      ApiError: {
        type: 'object',
        required: ['codigo', 'mensagem', 'detalhes'],
        properties: {
          codigo: { type: 'string' },
          mensagem: { type: 'string' },
          detalhes: { type: 'array', items: { type: 'object' } },
        },
      },
    },
  },
};
