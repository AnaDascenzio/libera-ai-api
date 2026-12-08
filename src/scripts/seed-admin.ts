import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { isValidCpf, normalizeCpf } from '../domain/credit.js';
import { AppDataSource } from '../infrastructure/database/data-source.js';
import { UserEntity } from '../infrastructure/database/entities.js';

const inputSchema = z.object({
  SEED_ANALYST_NAME: z.string().trim().min(2).max(120),
  SEED_ANALYST_CPF: z.string(),
  SEED_ANALYST_EMAIL: z.email().max(254),
  SEED_ANALYST_PASSWORD: z.string().min(8).regex(/[A-Za-z]/).regex(/\d/),
});

const input = inputSchema.parse(process.env);
if (!isValidCpf(input.SEED_ANALYST_CPF)) {
  throw new Error('SEED_ANALYST_CPF inválido.');
}

await AppDataSource.initialize();
try {
  const repository = AppDataSource.getRepository(UserEntity);
  const email = input.SEED_ANALYST_EMAIL.trim().toLowerCase();
  const cpf = normalizeCpf(input.SEED_ANALYST_CPF);
  const existing = await repository.createQueryBuilder('usuario')
    .where('lower(usuario.email) = :email', { email })
    .orWhere('usuario.cpf = :cpf', { cpf })
    .getOne();

  if (existing) {
    throw new Error('Já existe um usuário com o e-mail ou CPF informado.');
  }
  await repository.save(repository.create({
    nome: input.SEED_ANALYST_NAME,
    cpf,
    email,
    passwordHash: await bcrypt.hash(input.SEED_ANALYST_PASSWORD, 12),
    perfil: 'ANALISTA',
    ativo: true,
  }));
  console.log('Analista criado com sucesso.');
} finally {
  await AppDataSource.destroy();
}
