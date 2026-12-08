import { Router } from 'express';
import { Decimal } from 'decimal.js';
import { z } from 'zod';
import { AppDataSource } from '../../infrastructure/database/data-source.js';
import { authenticate, allowRoles } from './auth.middleware.js';

export const dashboardRouter = Router();
dashboardRouter.use(authenticate, allowRoles('ANALISTA'));

function toSafeInteger(value: string | number): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new RangeError('O total agregado excede o intervalo seguro de inteiros.');
  }
  return parsed;
}

dashboardRouter.get('/dashboard/indicadores', async (req, res, next) => {
  try {
    const period = z.object({
      de: z.iso.datetime().optional(),
      ate: z.iso.datetime().optional(),
    }).parse(req.query);
    if (period.de && period.ate && new Date(period.de) > new Date(period.ate)) {
      res.status(400).json({
        codigo: 'VALIDACAO',
        mensagem: 'O início do período deve ser anterior ao fim.',
        detalhes: [],
      });
      return;
    }

    const values: string[] = [];
    const filters = ['1 = 1'];
    if (period.de) {
      values.push(period.de);
      filters.push(`s.criado_em >= $${values.length}::timestamptz`);
    }
    if (period.ate) {
      values.push(period.ate);
      filters.push(`s.criado_em <= $${values.length}::timestamptz`);
    }
    const where = filters.join(' AND ');

    const [
      requestedResult,
      approvedResult,
      rateResult,
      analysisResult,
      byModality,
      byStatus,
      commitmentResult,
    ] = await Promise.all([
      AppDataSource.query(
        `SELECT COALESCE(SUM(s.valor_solicitado_centavos), 0)::text AS total
         FROM solicitacoes s WHERE ${where}`,
        values,
      ) as Promise<Array<{ total: string }>>,
      AppDataSource.query(
        `SELECT COALESCE(SUM(p.valor_aprovado_centavos), 0)::text AS total
         FROM solicitacoes s
         JOIN propostas p ON p.solicitacao_id = s.id
         WHERE ${where}
           AND EXISTS (
             SELECT 1 FROM historico_status h
             WHERE h.solicitacao_id = s.id AND h.status_novo = 'APROVADA'
           )`,
        values,
      ) as Promise<Array<{ total: string }>>,
      AppDataSource.query(
        `SELECT
           COUNT(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM historico_status h
             WHERE h.solicitacao_id = s.id AND h.status_novo = 'APROVADA'
           ))::text AS approved,
           COUNT(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM historico_status h
             WHERE h.solicitacao_id = s.id AND h.status_novo = 'REPROVADA'
           ))::text AS rejected
         FROM solicitacoes s
         WHERE ${where}
           AND (
             EXISTS (SELECT 1 FROM historico_status h WHERE h.solicitacao_id = s.id AND h.status_novo = 'APROVADA')
             OR EXISTS (SELECT 1 FROM historico_status h WHERE h.solicitacao_id = s.id AND h.status_novo = 'REPROVADA')
           )`,
        values,
      ) as Promise<Array<{ approved: string; rejected: string }>>,
      AppDataSource.query(
        `WITH first_decision AS (
           SELECT h.solicitacao_id,
                  MIN(h.criado_em) FILTER (WHERE h.status_novo IN ('APROVADA', 'REPROVADA')) AS decided_at
           FROM historico_status h
           GROUP BY h.solicitacao_id
         )
         SELECT COALESCE(
           AVG(EXTRACT(EPOCH FROM (d.decided_at - s.criado_em)) / 3600),
           0
         )::text AS hours
         FROM solicitacoes s
         JOIN first_decision d ON d.solicitacao_id = s.id
         WHERE ${where} AND d.decided_at IS NOT NULL`,
        values,
      ) as Promise<Array<{ hours: string }>>,
      AppDataSource.query(
        `SELECT m.codigo AS modalidade, COUNT(*)::text AS quantidade
         FROM solicitacoes s
         JOIN modalidades m ON m.id = s.modalidade_id
         WHERE ${where}
         GROUP BY m.codigo
         ORDER BY m.codigo`,
        values,
      ) as Promise<Array<{ modalidade: string; quantidade: string }>>,
      AppDataSource.query(
        `SELECT s.status, COUNT(*)::text AS quantidade
         FROM solicitacoes s
         WHERE ${where}
         GROUP BY s.status
         ORDER BY s.status`,
        values,
      ) as Promise<Array<{ status: string; quantidade: string }>>,
      AppDataSource.query(
        `SELECT COUNT(*)::text AS quantidade
         FROM solicitacoes s
         WHERE ${where} AND s.comprometimento_excedido = true`,
        values,
      ) as Promise<Array<{ quantidade: string }>>,
    ]);

    const approvedCount = Number(rateResult[0]?.approved ?? 0);
    const rejectedCount = Number(rateResult[0]?.rejected ?? 0);
    const decidedCount = approvedCount + rejectedCount;
    const approvalRate = decidedCount === 0
      ? '0.00'
      : new Decimal(approvedCount).mul(100).div(decidedCount).toDecimalPlaces(2).toFixed(2);
    const meanHours = Number(analysisResult[0]?.hours ?? 0);

    res.json({
      periodo: { de: period.de ?? null, ate: period.ate ?? null },
      volumeSolicitadoCentavos: toSafeInteger(requestedResult[0]?.total ?? 0),
      volumeAprovadoCentavos: toSafeInteger(approvedResult[0]?.total ?? 0),
      taxaAprovacaoPercentual: approvalRate,
      tempoMedioAnaliseHoras: Number(meanHours.toFixed(2)),
      solicitacoesPorModalidade: byModality.map((row) => ({
        modalidade: row.modalidade,
        quantidade: toSafeInteger(row.quantidade),
      })),
      solicitacoesPorStatus: byStatus.map((row) => ({
        status: row.status,
        quantidade: toSafeInteger(row.quantidade),
      })),
      solicitacoesComComprometimentoExcedido: toSafeInteger(
        commitmentResult[0]?.quantidade ?? 0,
      ),
    });
  } catch (error) {
    next(error);
  }
});
