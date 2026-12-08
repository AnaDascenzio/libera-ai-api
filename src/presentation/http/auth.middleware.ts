import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { HttpError } from './errors.js';
import type { UserRole } from '../../infrastructure/database/entities.js';

export interface AuthenticatedRequest extends Request {
  user?: { id: string; role: UserRole };
}

export function authenticate(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  const token = req.header('authorization')?.replace(/^Bearer\s+/i, '');
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) {
    next(new HttpError(401, 'NAO_AUTENTICADO', 'Autenticação necessária.'));
    return;
  }

  try {
    const claims = jwt.verify(token, secret, {
      issuer: 'libera-ai-api',
      audience: 'libera-ai-client',
    });
    if (typeof claims === 'string' || typeof claims.sub !== 'string'
      || !['CLIENTE', 'ANALISTA', 'SISTEMA'].includes(String(claims.perfil))) {
      throw new Error('Invalid claims');
    }
    req.user = { id: claims.sub, role: claims.perfil as UserRole };
    next();
  } catch {
    next(new HttpError(401, 'NAO_AUTENTICADO', 'Token inválido ou expirado.'));
  }
}

export function allowRoles(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      next(new HttpError(403, 'ACESSO_NEGADO', 'Perfil sem permissão para esta ação.'));
      return;
    }
    next();
  };
}
