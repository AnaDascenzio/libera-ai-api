import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { AppDataSource } from '../../infrastructure/database/data-source.js';
import { UserEntity } from '../../infrastructure/database/entities.js';
import { isValidCpf, maskCpf, normalizeCpf } from '../../domain/credit.js';
import { authenticate, type AuthenticatedRequest } from './auth.middleware.js';
import { HttpError } from './errors.js';

export const authRouter = Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({
    codigo: 'MUITAS_REQUISICOES',
    mensagem: 'Muitas tentativas. Tente novamente mais tarde.',
    detalhes: [],
  }),
});
const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({
    codigo: 'MUITAS_REQUISICOES',
    mensagem: 'Muitas tentativas. Tente novamente mais tarde.',
    detalhes: [],
  }),
});

const signupSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  cpf: z.string(),
  email: z.email().max(254),
  senha: z.string().min(8).regex(/[A-Za-z]/).regex(/\d/),
});

authRouter.post('/cadastro', signupLimiter, async (req, res, next) => {
  try {
    const input = signupSchema.parse(req.body);
    if (!isValidCpf(input.cpf)) {
      throw new HttpError(422, 'CPF_INVALIDO', 'CPF inválido.');
    }
    const users = AppDataSource.getRepository(UserEntity);
    const user = users.create({
      nome: input.nome,
      cpf: normalizeCpf(input.cpf),
      email: input.email.trim().toLowerCase(),
      passwordHash: await bcrypt.hash(input.senha, 12),
      perfil: 'CLIENTE',
    });
    const saved = await users.save(user);
    res.status(201).json({
      id: saved.id,
      nome: saved.nome,
      cpf: maskCpf(saved.cpf),
      email: saved.email,
      perfil: saved.perfil,
      criadoEm: saved.createdAt,
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const input = z.object({
      email: z.email().max(254),
      senha: z.string().min(1),
    }).parse(req.body);
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET não foi configurado.');
    const expiresIn = Number(process.env.JWT_EXPIRES_IN ?? 1800);
    if (!Number.isSafeInteger(expiresIn) || expiresIn < 60 || expiresIn > 3600) {
      throw new Error('JWT_EXPIRES_IN deve ficar entre 60 e 3600 segundos.');
    }
    const user = await AppDataSource.getRepository(UserEntity)
      .createQueryBuilder('usuario')
      .addSelect('usuario.passwordHash')
      .where('lower(usuario.email) = lower(:email)', { email: input.email.trim() })
      .andWhere('usuario.ativo = true')
      .getOne();

    if (!user || !(await bcrypt.compare(input.senha, user.passwordHash))) {
      next(new HttpError(401, 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.'));
      return;
    }

    const token = jwt.sign({ perfil: user.perfil }, secret, {
      subject: user.id,
      expiresIn,
      issuer: 'libera-ai-api',
      audience: 'libera-ai-client',
    });
    res.json({
      accessToken: token,
      tokenType: 'Bearer',
      expiresIn,
    });
  } catch (error) {
    next(error);
  }
});

authRouter.get('/me', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await AppDataSource.getRepository(UserEntity).findOneBy({
      id: req.user!.id,
      ativo: true,
    });
    if (!user) throw new HttpError(404, 'NAO_ENCONTRADO', 'Usuário não encontrado.');
    res.json({
      id: user.id,
      nome: user.nome,
      cpf: user.cpf,
      email: user.email,
      perfil: user.perfil,
      criadoEm: user.createdAt,
    });
  } catch (error) {
    next(error);
  }
});
