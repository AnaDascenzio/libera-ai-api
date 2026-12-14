import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const databaseUrl = new URL(
  process.env.TEST_DATABASE_URL
    ?? 'postgresql://libera:libera_dev@localhost:5432/libera_ai_test',
);
const databaseName = databaseUrl.pathname.slice(1);
if (!/^\w+_test$/.test(databaseName)) {
  throw new Error('O banco de testes precisa ter o nome terminado em "_test".');
}

async function createDatabaseIfMissing(): Promise<void> {
  const adminUrl = new URL(databaseUrl);
  adminUrl.pathname = '/postgres';
  const client = new pg.Client({ connectionString: adminUrl.href });
  await client.connect();
  try {
    const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
    if (!found.rowCount) await client.query(`CREATE DATABASE "${databaseName}"`);
  } finally {
    await client.end();
  }
}

test('credit request flow: from simulation request to contract', async (t) => {
  await createDatabaseIfMissing();

  const storagePath = await mkdtemp(join(tmpdir(), 'libera-integration-'));
  process.env.DATABASE_URL = databaseUrl.href;
  process.env.JWT_SECRET = 'segredo-usado-somente-nos-testes-de-integracao';
  process.env.STORAGE_DRIVER = 'disk';
  process.env.STORAGE_PATH = storagePath;

  const { app } = await import('../app.js');
  const { AppDataSource } = await import('../infrastructure/database/data-source.js');
  const { UserEntity } = await import('../infrastructure/database/entities.js');

  const cleaner = new pg.Client({ connectionString: databaseUrl.href });
  await cleaner.connect();
  await cleaner.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await cleaner.end();
  await AppDataSource.initialize();

  const server = app.listen(0);
  t.after(async () => {
    server.close();
    await AppDataSource.destroy();
    await rm(storagePath, { recursive: true, force: true });
  });
  const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;

  async function call(method: string, path: string, token?: string, body?: unknown) {
    const isForm = body instanceof FormData;
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
      },
      body: isForm ? body : body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json() as any };
  }

  async function signUp(nome: string, cpf: string, email: string): Promise<string> {
    const created = await call('POST', '/auth/cadastro', undefined, {
      nome, cpf, email, senha: 'Cliente123',
    });
    assert.equal(created.status, 201);
    assert.match(created.body.cpf, /^\*{3}\.\d{3}\.\d{3}-\*{2}$/);
    return logIn(email, 'Cliente123');
  }

  async function logIn(email: string, senha: string): Promise<string> {
    const response = await call('POST', '/auth/login', undefined, { email, senha });
    assert.equal(response.status, 200);
    return response.body.accessToken;
  }

  await AppDataSource.getRepository(UserEntity).save({
    nome: 'Ana Analista',
    cpf: '52998224725',
    email: 'analista@exemplo.com',
    passwordHash: await bcrypt.hash('Analista123', 4),
    perfil: 'ANALISTA',
    ativo: true,
  });
  const analyst = await logIn('analista@exemplo.com', 'Analista123');
  const client = await signUp('Cliente Teste', '11144477735', 'cliente@exemplo.com');
  const otherClient = await signUp('Outro Cliente', '39053344705', 'outro@exemplo.com');

  const modalities = await call('GET', '/modalidades', client);
  const personal = modalities.body.find((item: { codigo: string }) => item.codigo === 'PESSOAL');

  const created = await call('POST', '/solicitacoes', client, {
    modalidadeId: personal.id,
    valorSolicitadoCentavos: 1_000_000,
    prazo: 12,
    finalidade: 'Teste de integração',
    rendaMensalCentavos: 500_000,
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.status, 'SOLICITADA');
  assert.equal(created.body.parcelaSimuladaCentavos, 94_560);
  const path = `/solicitacoes/${created.body.id}`;

  await t.test('a client cannot see the request of another client', async () => {
    assert.equal((await call('GET', path, otherClient)).status, 404);
    assert.equal((await call('GET', `${path}/historico`, otherClient)).status, 404);
  });

  await t.test('only analysts can classify risk', async () => {
    const response = await call('PATCH', `${path}/risco`, client, { nivelRisco: 'BAIXO' });
    assert.equal(response.status, 403);
  });

  await t.test('a request cannot be contracted before approval', async () => {
    const response = await call('POST', `${path}/proposta/aceite`, client);
    assert.equal(response.status, 409);
    assert.equal(response.body.codigo, 'TRANSICAO_INVALIDA');
  });

  await t.test('analysis, approval and acceptance', async () => {
    for (const tipo of ['DOCUMENTO_IDENTIDADE', 'COMPROVANTE_RENDA']) {
      const form = new FormData();
      form.set('tipo', tipo);
      form.set('arquivo', new Blob(['%PDF-1.4\n%%EOF\n']), 'teste.pdf');
      assert.equal((await call('POST', `${path}/documentos`, client, form)).status, 201);
    }

    const analysis = await call('POST', `${path}/analise`, analyst, {});
    assert.equal(analysis.body.status, 'EM_ANALISE');
    assert.equal((await call('PATCH', `${path}/risco`, analyst, { nivelRisco: 'BAIXO' })).status, 200);

    const approval = await call('POST', `${path}/aprovacao`, analyst, {
      valorAprovadoCentavos: 1_000_000,
      taxaMensalPercentual: '2.0000',
      parcelas: 12,
    });
    assert.equal(approval.body.status, 'APROVADA');
    assert.equal(approval.body.proposta.parcelaCentavos, 94_560);

    const acceptance = await call('POST', `${path}/proposta/aceite`, client);
    assert.equal(acceptance.body.status, 'CONTRATADA');
  });

  await t.test('history records every change and cannot be edited', async () => {
    const history = await call('GET', `${path}/historico`, client);
    assert.deepEqual(
      history.body.map((entry: { statusNovo: string }) => entry.statusNovo),
      ['SOLICITADA', 'EM_ANALISE', 'APROVADA', 'CONTRATADA'],
    );
    await assert.rejects(AppDataSource.query("UPDATE historico_status SET observacao = 'alterado'"));
    await assert.rejects(AppDataSource.query('DELETE FROM historico_status'));
  });
});